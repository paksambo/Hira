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
      WHERE schemaname = 'public'
      GROUP BY tablename
      ORDER BY tablename
    `);

    const policyMap = new Map(policies.map((p) => [p.tablename, Number(p.policy_count)]));

    console.log("RLS applied successfully:\n");
    for (const t of tables) {
      const count = policyMap.get(t.relname) ?? 0;
      console.log(
        `  - ${t.relname.padEnd(18)} rls=${t.relrowsecurity} force=${t.relforcerowsecurity} policies=${count}`
      );
      if (!t.relrowsecurity || !t.relforcerowsecurity || count === 0) {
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
