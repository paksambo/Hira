import fs from "node:fs";
import path from "node:path";
import { config } from "dotenv";
import { Pool } from "@neondatabase/serverless";

config({ path: ".env.local" });
config({ path: ".env" });

async function main() {
  const databaseUrl = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is not configured.");
  }

  const sqlPath = path.resolve(process.cwd(), "src/db/rls.sql");
  const rlsSql = fs.readFileSync(sqlPath, "utf8");

  const pool = new Pool({ connectionString: databaseUrl });
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    await client.query(rlsSql);
    await client.query("COMMIT");

    const { rows: roleRows } = await client.query<{
      rolname: string;
      rolsuper: boolean;
      rolbypassrls: boolean;
      rolcanlogin: boolean;
    }>(`
      SELECT rolname, rolsuper, rolbypassrls, rolcanlogin
      FROM pg_roles
      WHERE rolname = 'hira_app'
    `);

    const appRole = roleRows[0];
    if (!appRole || appRole.rolsuper || appRole.rolbypassrls || appRole.rolcanlogin) {
      throw new Error(
        `Role hira_app failed least-privilege check: ${JSON.stringify(appRole)}`
      );
    }

    const { rows: publicGrants } = await client.query<{
      table_name: string;
      privilege_type: string;
    }>(`
      SELECT table_name, privilege_type
      FROM information_schema.role_table_grants
      WHERE table_schema = 'public' AND grantee = 'PUBLIC'
    `);

    if (publicGrants.length > 0) {
      throw new Error(
        `PUBLIC still holds table privileges: ${JSON.stringify(publicGrants)}`
      );
    }

    const { rows: tables } = await client.query<{
      relname: string;
      relrowsecurity: boolean;
      relforcerowsecurity: boolean;
    }>(`
      SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r'
      ORDER BY c.relname
    `);

    const { rows: policies } = await client.query<{
      tablename: string;
      policy_count: string;
    }>(`
      SELECT tablename, count(*)::text AS policy_count
      FROM pg_policies
      WHERE schemaname = 'public' AND 'hira_app' = ANY(roles)
      GROUP BY tablename
      ORDER BY tablename
    `);

    const { rows: unpinnedFunctions } = await client.query<{ proname: string }>(`
      SELECT p.proname
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND p.proname LIKE 'hira_%'
        AND (
          p.proconfig IS NULL
          OR NOT ('search_path=pg_catalog, public' = ANY(p.proconfig))
        )
    `);

    if (unpinnedFunctions.length > 0) {
      throw new Error(
        `RLS helper functions missing pinned search_path: ${unpinnedFunctions.map((f) => f.proname).join(", ")}`
      );
    }

    const { rows: appGrants } = await client.query<{
      table_name: string;
    }>(`
      SELECT DISTINCT table_name
      FROM information_schema.role_table_grants
      WHERE table_schema = 'public'
        AND grantee = 'hira_app'
        AND privilege_type = 'SELECT'
    `);
    const grantedSet = new Set(appGrants.map((g) => g.table_name));

    const policyMap = new Map(policies.map((p) => [p.tablename, Number(p.policy_count)]));

    console.log("RLS applied and verified successfully:\n");
    for (const t of tables) {
      const count = policyMap.get(t.relname) ?? 0;
      const hasSelectGrant = grantedSet.has(t.relname);
      console.log(
        `  - ${t.relname.padEnd(26)} rls=${t.relrowsecurity} force=${t.relforcerowsecurity} hira_app_select=${hasSelectGrant} hira_app_policies=${count}`
      );
      if (!t.relrowsecurity || !t.relforcerowsecurity || !hasSelectGrant || count === 0) {
        throw new Error(`RLS verification failed for table ${t.relname}`);
      }
    }
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Failed to apply RLS:", err);
  process.exit(1);
});
