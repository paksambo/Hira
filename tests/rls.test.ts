import fs from "node:fs";
import path from "node:path";
import { getTableName, isTable } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as schema from "@/db/schema";

function collectTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectTsFiles(full));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe("PostgreSQL Row-Level Security (RLS) policy & runtime coverage", () => {
  const rlsSqlPath = path.resolve(process.cwd(), "src/db/rls.sql");
  const rlsSql = fs.readFileSync(rlsSqlPath, "utf8");

  const schemaTables = Object.values(schema)
    .filter((exported) => isTable(exported))
    .map((table) => getTableName(table))
    .sort();

  it("enables and forces RLS on every table defined in src/db/schema.ts", () => {
    expect(schemaTables.length).toBeGreaterThanOrEqual(16);

    for (const table of schemaTables) {
      expect(
        rlsSql,
        `Missing ENABLE ROW LEVEL SECURITY for table "${table}"`
      ).toContain(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`);

      expect(
        rlsSql,
        `Missing FORCE ROW LEVEL SECURITY for table "${table}"`
      ).toContain(`ALTER TABLE public.${table} FORCE ROW LEVEL SECURITY;`);

      const grantRegex = new RegExp(
        `GRANT\\s+[A-Z,\\s]+\\s+ON\\s+public\\.${table}\\s+TO\\s+hira_app;`,
        "i"
      );
      expect(
        rlsSql,
        `Missing least-privilege GRANT ... ON public.${table} TO hira_app`
      ).toMatch(grantRegex);
    }
  });

  it("defines at least one explicit hira_app policy on every table", () => {
    for (const table of schemaTables) {
      const policyRegex = new RegExp(
        `CREATE POLICY\\s+[a-z0-9_]+\\s+ON\\s+public\\.${table}\\s+FOR\\s+(SELECT|INSERT|UPDATE|DELETE|ALL)\\s+TO\\s+hira_app`,
        "i"
      );
      expect(
        rlsSql,
        `Missing CREATE POLICY ... TO hira_app for table "${table}"`
      ).toMatch(policyRegex);
    }
  });

  it("creates restricted NOBYPASSRLS role and revokes PUBLIC privileges across schema, tables, sequences, and functions", () => {
    expect(rlsSql).toContain("CREATE ROLE hira_app NOLOGIN NOBYPASSRLS;");
    expect(rlsSql).toContain("REVOKE CREATE ON SCHEMA public FROM PUBLIC;");
    expect(rlsSql).toContain("REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;");
    expect(rlsSql).toContain("REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC;");
    expect(rlsSql).toContain("REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;");
    // Least privilege: hira_app cannot INSERT or DELETE users directly
    expect(rlsSql).toContain("GRANT SELECT, UPDATE ON public.users TO hira_app;");
  });

  it("pins search_path on every RLS helper and trigger function", () => {
    const functionMatches = Array.from(
      rlsSql.matchAll(
        /CREATE OR REPLACE FUNCTION\s+public\.([a-z0-9_]+)\s*\([^)]*\)[\s\S]*?AS \$\$/gi
      )
    );
    expect(functionMatches.length).toBeGreaterThanOrEqual(15);
    for (const match of functionMatches) {
      const fnName = match[1];
      const header = match[0];
      expect(
        header,
        `Function public.${fnName} is missing pinned search_path`
      ).toContain("SET search_path = pg_catalog, public");
    }
  });

  it("enforces immutability triggers, prevents talent self-promotion, and isolates checkout_settlement from escrow tables", () => {
    const expectedTriggers = [
      "trg_users_protect_identity_columns",
      "trg_submissions_protect_immutable_fields",
      "trg_proposals_protect_immutable_fields",
      "trg_agent_api_keys_protect_immutable_fields",
      "trg_invoices_protect_immutable_fields",
      "trg_milestones_protect_immutable_fields",
      "trg_payment_attempts_protect_immutable_fields",
      "trg_internal_members_protect_self_bind",
      "trg_escrow_contracts_protect_immutable_fields",
      "trg_escrow_milestones_protect_immutable_fields",
      "trg_escrow_disputes_protect_immutable_fields",
      "trg_escrow_funding_attempts_protect_immutable_fields",
    ];
    for (const trig of expectedTriggers) {
      expect(rlsSql, `Missing immutability trigger ${trig}`).toContain(
        `CREATE TRIGGER ${trig}`
      );
    }

    // Escrow policies must never grant broad access via invoice checkout_settlement mode
    const escrowPolicyBlocks = Array.from(
      rlsSql.matchAll(/CREATE POLICY\s+escrow_[a-z0-9_]+\s+ON\s+public\.escrow_[\s\S]*?;/gi)
    ).map((m) => m[0]);
    expect(escrowPolicyBlocks.length).toBeGreaterThanOrEqual(12);
    for (const block of escrowPolicyBlocks) {
      expect(block).not.toContain("checkout_settlement");
    }

    // Talent must not be allowed to UPDATE submissions or proposals (prevents self-promotion / self-hiring)
    const subUpdateBlock = rlsSql.match(
      /CREATE POLICY submissions_opp_creator_or_settlement_update[\s\S]*?;/
    )?.[0];
    expect(subUpdateBlock).toBeTruthy();
    expect(subUpdateBlock).not.toContain("talent_id = public.hira_current_user_id()");

    const propUpdateBlock = rlsSql.match(
      /CREATE POLICY proposals_opp_creator_update[\s\S]*?;/
    )?.[0];
    expect(propUpdateBlock).toBeTruthy();
    expect(propUpdateBlock).not.toContain("talent_id = public.hira_current_user_id()");
  });

  it("routes every API handler through withRlsContext with zero BYPASSRLS getDb/getAdminDb calls in src/app/api", () => {
    const apiDir = path.resolve(process.cwd(), "src/app/api");
    const apiFiles = collectTsFiles(apiDir);
    expect(apiFiles.length).toBeGreaterThanOrEqual(20);

    const dbUsingRoutes: string[] = [];

    for (const file of apiFiles) {
      const rel = path.relative(process.cwd(), file).replace(/\\/g, "/");
      const content = fs.readFileSync(file, "utf8");

      expect(
        content,
        `API file ${rel} must never call BYPASSRLS getDb() or getAdminDb()`
      ).not.toMatch(/\b(getDb|getAdminDb)\b/);

      if (content.includes('from "@/db"') && rel.endsWith("/route.ts")) {
        dbUsingRoutes.push(rel);
        expect(
          content,
          `Database-backed API route ${rel} must execute queries inside withRlsContext(...)`
        ).toContain("withRlsContext(");
      }
    }

    expect(dbUsingRoutes.length).toBeGreaterThanOrEqual(20);
  });

  it("restricts BYPASSRLS getDb/getAdminDb usage strictly to audited system infrastructure files", () => {
    const srcDir = path.resolve(process.cwd(), "src");
    const allowedBypassFiles = new Set([
      "src/db/index.ts",
      "src/lib/auth.ts",
      "src/lib/agent-auth.ts",
      "src/lib/telegram.ts",
    ]);

    for (const file of collectTsFiles(srcDir)) {
      const rel = path.relative(process.cwd(), file).replace(/\\/g, "/");
      const content = fs.readFileSync(file, "utf8");
      if (/\b(getDb|getAdminDb)\b/.test(content)) {
        expect(
          allowedBypassFiles.has(rel),
          `Unexpected BYPASSRLS getDb/getAdminDb usage in ${rel}`
        ).toBe(true);
      }
    }
  });
});
