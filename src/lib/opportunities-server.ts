import { desc, eq, sql } from "drizzle-orm";
import { getAdminDb, withRlsContext } from "@/db";
import {
  opportunities,
  type OpportunityCategory,
  type OpportunityJobType,
  type OpportunityOrigin,
  type OpportunityStatus,
} from "@/db/schema";
import {
  EMPTY_REPUTATION,
  getReputationMap,
  resolveStoredBudgetDecimals,
} from "@/app/api/opportunities/_lib";
import { buildActiveOpportunityCondition } from "@/lib/opportunity-lifecycle";

export interface SerializedOpportunity {
  id: string;
  origin: OpportunityOrigin;
  creatorId: string | null;
  sourceName: string;
  externalId: string | null;
  sourceUrl: string | null;
  title: string;
  companyName: string;
  description: string;
  category: OpportunityCategory;
  jobType: OpportunityJobType;
  tags: string[];
  compensationText: string | null;
  budgetUnits: string | null;
  budgetChainId: number | null;
  budgetTokenSymbol: string | null;
  budgetDecimals: number | null;
  fundsVerified: boolean;
  fundsVerifiedAt: string | null;
  deadlineAt: string | null;
  publishedAt: string | null;
  scrapedAt: string;
  updatedAt: string;
  status: OpportunityStatus;
  reputation: {
    paidCount: number;
    totalBounties: number;
  };
}

export interface InitialOpportunitiesFeed {
  readonly opportunities: SerializedOpportunity[];
  readonly hasMore: boolean;
  readonly lastSyncedAt: string | null;
}

function serializeOpportunityRow(
  row: typeof opportunities.$inferSelect,
  reputation: { paidCount: number; totalBounties: number }
): SerializedOpportunity {
  const scrapedIso = row.scrapedAt.toISOString();
  return {
    id: row.id,
    origin: row.origin,
    creatorId: row.creatorId,
    sourceName: row.sourceName,
    externalId: row.externalId,
    sourceUrl: row.sourceUrl,
    title: row.title,
    companyName: row.companyName,
    description: row.description,
    category: row.category,
    jobType: row.jobType,
    tags: row.tags,
    compensationText: row.compensationText,
    budgetUnits: row.budgetUnits,
    budgetChainId: row.budgetChainId,
    budgetTokenSymbol: row.budgetTokenSymbol,
    budgetDecimals: resolveStoredBudgetDecimals(row),
    fundsVerified: row.fundsVerified,
    fundsVerifiedAt: row.fundsVerifiedAt ? row.fundsVerifiedAt.toISOString() : null,
    deadlineAt: row.deadlineAt ? row.deadlineAt.toISOString() : null,
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    scrapedAt: scrapedIso,
    updatedAt: scrapedIso,
    status: row.status,
    reputation,
  };
}

/**
 * Fetches initial active, non-expired opportunities for SSR rendering of `/opportunities`.
 * Gracefully returns an empty feed if DATABASE_URL is unavailable (e.g., static build).
 */
export async function getInitialOpportunitiesFeed(
  limit = 24
): Promise<InitialOpportunitiesFeed> {
  if (!process.env.DATABASE_URL) {
    return { opportunities: [], hasMore: false, lastSyncedAt: null };
  }

  try {
    const now = new Date();
    const { pageRows, hasMore, repMap } = await withRlsContext({}, async (tx) => {
      const rows = await tx
        .select()
        .from(opportunities)
        .where(buildActiveOpportunityCondition(now))
        .orderBy(
          desc(sql`COALESCE(${opportunities.publishedAt}, ${opportunities.scrapedAt})`)
        )
        .limit(limit + 1);

      const more = rows.length > limit;
      const page = more ? rows.slice(0, limit) : rows;
      const reps = await getReputationMap(
        tx,
        page.filter((r) => r.origin === "NATIVE").map((r) => r.creatorId)
      );
      return { pageRows: page, hasMore: more, repMap: reps };
    });

    let lastSyncedMs = 0;
    const serialized = pageRows.map((row) => {
      const ms = (row.scrapedAt ?? row.publishedAt)?.getTime() ?? 0;
      if (ms > lastSyncedMs) lastSyncedMs = ms;
      const rep =
        row.creatorId && row.origin === "NATIVE"
          ? (repMap.get(row.creatorId) ?? EMPTY_REPUTATION)
          : EMPTY_REPUTATION;
      return serializeOpportunityRow(row, rep);
    });

    return {
      opportunities: serialized,
      hasMore,
      lastSyncedAt: lastSyncedMs > 0 ? new Date(lastSyncedMs).toISOString() : null,
    };
  } catch (error) {
    console.warn("[opportunities-server] Failed to preload feed:", error);
    return { opportunities: [], hasMore: false, lastSyncedAt: null };
  }
}

export interface PublicOpportunityLookup {
  readonly opportunity: SerializedOpportunity | null;
  readonly existsAsClosedNative: boolean;
}

/**
 * Fetches a single public opportunity for SSR rendering and dynamic `generateMetadata`.
 * Distinguishes non-existent / expired external listings (404) from closed native
 * listings that authenticated creators may still inspect on the client (noindex).
 */
export async function getPublicOpportunityLookup(
  id: string
): Promise<PublicOpportunityLookup> {
  if (!id || !process.env.DATABASE_URL) {
    return { opportunity: null, existsAsClosedNative: false };
  }

  try {
    const publicRow = await withRlsContext({}, async (tx) => {
      const [row] = await tx
        .select()
        .from(opportunities)
        .where(eq(opportunities.id, id))
        .limit(1);

      if (!row) return null;

      const repMap =
        row.origin === "NATIVE" && row.creatorId
          ? await getReputationMap(tx, [row.creatorId])
          : new Map();
      const rep =
        (row.creatorId ? repMap.get(row.creatorId) : undefined) ?? EMPTY_REPUTATION;

      return serializeOpportunityRow(row, rep);
    });

    if (publicRow) {
      return { opportunity: publicRow, existsAsClosedNative: false };
    }

    // Audited read-only existence check (origin/status only, zero PII) so SSR
    // can distinguish closed native postings from missing IDs under public RLS.
    const adminDb = getAdminDb();
    const [meta] = await adminDb
      .select({
        origin: opportunities.origin,
        status: opportunities.status,
      })
      .from(opportunities)
      .where(eq(opportunities.id, id))
      .limit(1);

    return {
      opportunity: null,
      existsAsClosedNative: Boolean(meta && meta.origin === "NATIVE"),
    };
  } catch (error) {
    console.warn("[opportunities-server] Failed to preload opportunity:", error);
    return { opportunity: null, existsAsClosedNative: false };
  }
}

export async function getPublicOpportunityById(
  id: string
): Promise<SerializedOpportunity | null> {
  const { opportunity } = await getPublicOpportunityLookup(id);
  return opportunity;
}

/**
 * Fetches active, non-expired opportunity IDs and timestamps for `sitemap.xml`.
 */
export async function getActiveOpportunitySitemapEntries(
  limit = 1000
): Promise<Array<{ id: string; lastModified: Date }>> {
  if (!process.env.DATABASE_URL) {
    return [];
  }

  try {
    const now = new Date();
    const rows = await withRlsContext({}, async (tx) =>
      tx
        .select({
          id: opportunities.id,
          publishedAt: opportunities.publishedAt,
          scrapedAt: opportunities.scrapedAt,
        })
        .from(opportunities)
        .where(buildActiveOpportunityCondition(now))
        .orderBy(
          desc(sql`COALESCE(${opportunities.publishedAt}, ${opportunities.scrapedAt})`)
        )
        .limit(limit)
    );

    return rows.map((row) => ({
      id: row.id,
      lastModified: row.scrapedAt ?? row.publishedAt ?? now,
    }));
  } catch (error) {
    console.warn("[sitemap] Failed to query active opportunities:", error);
    return [];
  }
}
