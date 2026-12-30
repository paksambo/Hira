import { Pool } from "@neondatabase/serverless";
import { sql } from "drizzle-orm";
import {
  drizzle,
  type NeonDatabase,
} from "drizzle-orm/neon-serverless";
import * as schema from "./schema";
import type { InternalRole } from "./schema";

export type RlsAccessMode =
  | "standard"
  | "checkout_settlement"
  | "escrow_sync"
  | "escrow_arbiter"
  | "internal_monitoring";

export interface RlsContext {
  readonly userId?: string | null;
  readonly walletAddress?: string | null;
  readonly email?: string | null;
  readonly invoiceSlug?: string | null;
  readonly escrowId?: string | null;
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
  const pool = new Pool({
    connectionString: databaseUrl,
    max: 10,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 10_000,
  });
  pool.on("error", (err: Error) => {
    console.error("[db:rls] Idle pool client error:", err);
  });
  cachedPool = pool;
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
  const escrowId = context.escrowId?.trim() ?? "";
  const accessMode: RlsAccessMode =
    context.accessMode === "checkout_settlement" ||
    context.accessMode === "escrow_sync" ||
    context.accessMode === "escrow_arbiter" ||
    context.accessMode === "internal_monitoring"
      ? context.accessMode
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
        set_config('app.escrow_id', ${escrowId}, true),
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

function extractRows<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  if (
    result &&
    typeof result === "object" &&
    "rows" in result &&
    Array.isArray((result as { rows?: unknown }).rows)
  ) {
    return (result as { rows: T[] }).rows;
  }
  return [];
}

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

export interface HirerReputationRow {
  readonly creatorId: string;
  readonly totalBounties: number;
  readonly paidCount: number;
}

export async function queryHirerReputationRls(
  tx: RlsDb,
  creatorIds: readonly string[]
): Promise<HirerReputationRow[]> {
  if (creatorIds.length === 0) return [];
  const arrayExpr = sql`ARRAY[${sql.join(
    creatorIds.map((id) => sql`${id}`),
    sql`, `
  )}]::text[]`;
  const result = await tx.execute(
    sql`SELECT creator_id, total_bounties, paid_count FROM public.hira_get_hirer_reputation(${arrayExpr})`
  );
  return extractRows<{
    creator_id: string;
    total_bounties: number | string;
    paid_count: number | string;
  }>(result).map((row) => ({
    creatorId: row.creator_id,
    totalBounties: Number(row.total_bounties) || 0,
    paidCount: Number(row.paid_count) || 0,
  }));
}

export interface OpportunitySubmissionShowcaseRow {
  readonly id: string;
  readonly opportunityId: string;
  readonly talentId: string;
  readonly talentName: string | null;
  readonly talentWalletAddress: string | null;
  readonly previewUrl: string;
  readonly previewSummary: string | null;
  readonly proofSha256: string;
  readonly status: string;
  readonly invoiceId: string | null;
  readonly invoiceSlug: string | null;
  readonly createdAt: Date;
}

export async function listOpportunitySubmissionsRls(
  tx: RlsDb,
  opportunityId: string
): Promise<OpportunitySubmissionShowcaseRow[]> {
  const result = await tx.execute(
    sql`SELECT
      id,
      opportunity_id,
      talent_id,
      talent_name,
      talent_wallet_address,
      preview_url,
      preview_summary,
      proof_sha256,
      status,
      invoice_id,
      invoice_slug,
      created_at
    FROM public.hira_list_opportunity_submissions(${opportunityId})`
  );
  return extractRows<{
    id: string;
    opportunity_id: string;
    talent_id: string;
    talent_name: string | null;
    talent_wallet_address: string | null;
    preview_url: string;
    preview_summary: string | null;
    proof_sha256: string;
    status: string;
    invoice_id: string | null;
    invoice_slug: string | null;
    created_at: Date | string;
  }>(result).map((row) => ({
    id: row.id,
    opportunityId: row.opportunity_id,
    talentId: row.talent_id,
    talentName: row.talent_name,
    talentWalletAddress: row.talent_wallet_address,
    previewUrl: row.preview_url,
    previewSummary: row.preview_summary,
    proofSha256: row.proof_sha256,
    status: row.status,
    invoiceId: row.invoice_id,
    invoiceSlug: row.invoice_slug,
    createdAt: toDate(row.created_at),
  }));
}

export async function countOpportunitySubmissionsRls(
  tx: RlsDb,
  opportunityId: string
): Promise<number> {
  const result = await tx.execute(
    sql`SELECT public.hira_count_opportunity_submissions(${opportunityId}) AS count`
  );
  const rows = extractRows<{ count: number | string }>(result);
  return Number(rows[0]?.count) || 0;
}

export async function countOpportunityProposalsRls(
  tx: RlsDb,
  opportunityId: string
): Promise<number> {
  const result = await tx.execute(
    sql`SELECT public.hira_count_opportunity_proposals(${opportunityId}) AS count`
  );
  const rows = extractRows<{ count: number | string }>(result);
  return Number(rows[0]?.count) || 0;
}

export interface OpportunityProposalDetailRow {
  readonly id: string;
  readonly opportunityId: string;
  readonly talentId: string;
  readonly talentName: string | null;
  readonly talentWalletAddress: string;
  readonly talentEmail: string | null;
  readonly talentTelegram: string | null;
  readonly creatorDisplayName: string | null;
  readonly creatorEmail: string | null;
  readonly creatorTelegram: string | null;
  readonly creatorWalletAddress: string | null;
  readonly pitch: string;
  readonly portfolioUrl: string;
  readonly proposedBudgetUnits: string;
  readonly status: string;
  readonly invoiceId: string | null;
  readonly invoiceSlug: string | null;
  readonly createdAt: Date;
}

export async function listOpportunityProposalsRls(
  tx: RlsDb,
  opportunityId: string
): Promise<OpportunityProposalDetailRow[]> {
  const result = await tx.execute(
    sql`SELECT
      id,
      opportunity_id,
      talent_id,
      talent_name,
      talent_wallet_address,
      talent_email,
      talent_telegram,
      creator_display_name,
      creator_email,
      creator_telegram,
      creator_wallet_address,
      pitch,
      portfolio_url,
      proposed_budget_units,
      status,
      invoice_id,
      invoice_slug,
      created_at
    FROM public.hira_list_opportunity_proposals(${opportunityId})`
  );
  return extractRows<{
    id: string;
    opportunity_id: string;
    talent_id: string;
    talent_name: string | null;
    talent_wallet_address: string;
    talent_email: string | null;
    talent_telegram: string | null;
    creator_display_name: string | null;
    creator_email: string | null;
    creator_telegram: string | null;
    creator_wallet_address: string | null;
    pitch: string;
    portfolio_url: string;
    proposed_budget_units: string;
    status: string;
    invoice_id: string | null;
    invoice_slug: string | null;
    created_at: Date | string;
  }>(result).map((row) => ({
    id: row.id,
    opportunityId: row.opportunity_id,
    talentId: row.talent_id,
    talentName: row.talent_name,
    talentWalletAddress: row.talent_wallet_address,
    talentEmail: row.talent_email,
    talentTelegram: row.talent_telegram,
    creatorDisplayName: row.creator_display_name,
    creatorEmail: row.creator_email,
    creatorTelegram: row.creator_telegram,
    creatorWalletAddress: row.creator_wallet_address,
    pitch: row.pitch,
    portfolioUrl: row.portfolio_url,
    proposedBudgetUnits: row.proposed_budget_units,
    status: row.status,
    invoiceId: row.invoice_id,
    invoiceSlug: row.invoice_slug,
    createdAt: toDate(row.created_at),
  }));
}

export interface CounterpartyPayoutProfile {
  readonly id: string;
  readonly displayName: string | null;
  readonly walletAddress: string;
  readonly defaultPayoutChainId: number | null;
  readonly defaultPayoutToken: string | null;
  readonly email: string | null;
  readonly telegramHandle: string | null;
}

export async function getCounterpartyPayoutProfileRls(
  tx: RlsDb,
  opportunityId: string,
  talentId: string
): Promise<CounterpartyPayoutProfile | null> {
  const result = await tx.execute(
    sql`SELECT
      id,
      display_name,
      wallet_address,
      default_payout_chain_id,
      default_payout_token,
      email,
      telegram_handle
    FROM public.hira_get_counterparty_payout_profile(${opportunityId}, ${talentId})`
  );
  const row = extractRows<{
    id: string;
    display_name: string | null;
    wallet_address: string;
    default_payout_chain_id: number | null;
    default_payout_token: string | null;
    email: string | null;
    telegram_handle: string | null;
  }>(result)[0];
  if (!row) return null;
  return {
    id: row.id,
    displayName: row.display_name,
    walletAddress: row.wallet_address,
    defaultPayoutChainId: row.default_payout_chain_id,
    defaultPayoutToken: row.default_payout_token,
    email: row.email,
    telegramHandle: row.telegram_handle,
  };
}

export async function isSameWalletAsOpportunityCreatorRls(
  tx: RlsDb,
  opportunityId: string
): Promise<boolean> {
  const result = await tx.execute(
    sql`SELECT public.hira_is_same_wallet_as_opportunity_creator(${opportunityId}) AS same_wallet`
  );
  const rows = extractRows<{ same_wallet: boolean }>(result);
  return Boolean(rows[0]?.same_wallet);
}

export async function getInvoiceCreatorTelegramChatIdRls(
  tx: RlsDb,
  invoiceId: string
): Promise<string | null> {
  const result = await tx.execute(
    sql`SELECT public.hira_get_invoice_creator_telegram_chat_id(${invoiceId}) AS telegram_chat_id`
  );
  const rows = extractRows<{ telegram_chat_id: string | null }>(result);
  return rows[0]?.telegram_chat_id ?? null;
}

export async function isClosedNativeOpportunityRls(
  tx: RlsDb,
  opportunityId: string
): Promise<boolean> {
  const result = await tx.execute(
    sql`SELECT public.hira_is_closed_native_opportunity(${opportunityId}) AS is_closed_native`
  );
  const rows = extractRows<{ is_closed_native: boolean }>(result);
  return Boolean(rows[0]?.is_closed_native);
}
