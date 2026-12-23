import fs from "node:fs";
import path from "node:path";
import { getTableName, isTable } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as schema from "@/db/schema";

describe("PostgreSQL Row-Level Security (RLS) policy coverage", () => {
  const rlsSqlPath = path.resolve(process.cwd(), "src/db/rls.sql");
  const rlsSql = fs.readFileSync(rlsSqlPath, "utf8");

  const schemaTables = Object.values(schema)
    .filter((exported) => isTable(exported))
    .map((table) => getTableName(table))
    .sort();

  it("enables and forces RLS on every table defined in src/db/schema.ts", () => {
    expect(schemaTables.length).toBeGreaterThanOrEqual(8);

    for (const table of schemaTables) {
      expect(
        rlsSql,
        `Missing ENABLE ROW LEVEL SECURITY for table "${table}"`
      ).toContain(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`);

      expect(
        rlsSql,
        `Missing FORCE ROW LEVEL SECURITY for table "${table}"`
      ).toContain(`ALTER TABLE public.${table} FORCE ROW LEVEL SECURITY;`);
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

  it("creates restricted NOBYPASSRLS role and revokes default PUBLIC table privileges", () => {
    expect(rlsSql).toContain("CREATE ROLE hira_app NOLOGIN NOBYPASSRLS;");
    expect(rlsSql).toContain("REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;");
  });

  it("pins search_path on all RLS helper functions", () => {
    expect(rlsSql).toContain("SET search_path = pg_catalog, public");
  });
});
