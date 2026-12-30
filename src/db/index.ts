import { neon } from "@neondatabase/serverless";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import * as schema from "./schema";

export {
  closeRlsPool,
  countOpportunityProposalsRls,
  countOpportunitySubmissionsRls,
  getCounterpartyPayoutProfileRls,
  getInvoiceCreatorTelegramChatIdRls,
  isClosedNativeOpportunityRls,
  isSameWalletAsOpportunityCreatorRls,
  listOpportunityProposalsRls,
  listOpportunitySubmissionsRls,
  queryHirerReputationRls,
  withRlsContext,
  type CounterpartyPayoutProfile,
  type HirerReputationRow,
  type OpportunityProposalDetailRow,
  type OpportunitySubmissionShowcaseRow,
  type RlsAccessMode,
  type RlsContext,
  type RlsDb,
} from "./rls";

let cachedDb: NeonHttpDatabase<typeof schema> | undefined;

/**
 * Privileged database client running as the connection owner (BYPASSRLS).
 *
 * Restricted strictly to trusted system infrastructure that runs before or outside
 * user RLS sessions: Privy auth bootstrap, Agent API key hash verification,
 * inbound Telegram webhooks, and external opportunity scrapers.
 *
 * All application API route handlers MUST use `withRlsContext(...)` instead.
 */
export function getAdminDb(): NeonHttpDatabase<typeof schema> {
  if (cachedDb) return cachedDb;
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is not configured");
  }
  const client = neon(databaseUrl);
  cachedDb = drizzle(client, { schema });
  return cachedDb;
}

/**
 * @deprecated Prefer `withRlsContext(...)` for all API routes and `getAdminDb()`
 * for explicitly audited system/bootstrap paths.
 */
export const getDb = getAdminDb;
