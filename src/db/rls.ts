import { Pool } from "@neondatabase/serverless";
import { sql } from "drizzle-orm";
import {
  drizzle,
  type NeonDatabase,
} from "drizzle-orm/neon-serverless";
import * as schema from "./schema";
import type { InternalRole } from "./schema";

export type RlsAccessMode = "standard" | "internal_monitoring";

export interface RlsContext {
  readonly userId?: string | null;
  readonly walletAddress?: string | null;
  readonly email?: string | null;
  readonly invoiceSlug?: string | null;
  readonly accessMode?: RlsAccessMode;
  readonly internalRole?: InternalRole | null;
}

export type RlsDb = NeonDatabase<typeof schema>;

let cachedPool: Pool | undefined;

function getRlsPool(): Pool {
  if (cachedPool) return cachedPool;
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is not configured");
  }
  cachedPool = new Pool({ connectionString: databaseUrl });
  return cachedPool;
}

/**
 * Executes a callback inside a PostgreSQL transaction scoped to the restricted
 * `hira_app` (NOBYPASSRLS) role with transaction-local session variables.
 *
 * All settings (`SET LOCAL ROLE` and `set_config(..., true)`) automatically
 * reset when the transaction commits or rolls back, preventing cross-request
 * credential bleed across pooled connections.
 */
export async function withRlsContext<T>(
  context: RlsContext,
  callback: (tx: RlsDb) => Promise<T>
): Promise<T> {
  const pool = getRlsPool();
  const db = drizzle(pool, { schema });

  const userId = context.userId?.trim() ?? "";
  const wallet = context.walletAddress?.trim().toLowerCase() ?? "";
  const email = context.email?.trim().toLowerCase() ?? "";
  const invoiceSlug = context.invoiceSlug?.trim() ?? "";
  const accessMode: RlsAccessMode =
    context.accessMode === "internal_monitoring"
      ? "internal_monitoring"
      : "standard";
  const internalRole =
    accessMode === "internal_monitoring" && context.internalRole
      ? context.internalRole
      : "";

  return db.transaction(async (tx) => {
    await tx.execute(sql`SET LOCAL ROLE hira_app`);
    await tx.execute(
      sql`SELECT
        set_config('app.current_user_id', ${userId}, true),
        set_config('app.current_wallet', ${wallet}, true),
        set_config('app.current_email', ${email}, true),
        set_config('app.invoice_slug', ${invoiceSlug}, true),
        set_config('app.access_mode', ${accessMode}, true),
        set_config('app.internal_role', ${internalRole}, true)`
    );
    return callback(tx as unknown as RlsDb);
  });
}

export async function closeRlsPool(): Promise<void> {
  if (!cachedPool) return;
  const pool = cachedPool;
  cachedPool = undefined;
  await pool.end();
}
