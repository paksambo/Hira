import "dotenv/config";
import { pathToFileURL } from "node:url";
import { and, eq, inArray, isNotNull, lt, lte, ne, or, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { getDb } from "@/db";
import { opportunities } from "@/db/schema";
import {
  EXTERNAL_EXPIRE_AFTER_DAYS,
  isOpportunityExpired,
  MISSING_FEED_EXPIRE_AFTER_DAYS,
  MS_PER_DAY,
} from "@/lib/opportunity-lifecycle";
import { classifyOpportunity } from "@/lib/scrapers/classifier";
import {
  buildJobFingerprint,
  canonicalizeJobUrl,
  deduplicateScrapedBatch,
  scoreOpportunityQuality,
} from "@/lib/scrapers/dedupe";
import { DEFAULT_SCRAPERS } from "@/lib/scrapers/sources";
import {
  normalizeSafeHttpUrl,
  normalizeTags,
  type ScrapedOpportunity,
  type ScraperAdapter,
} from "@/lib/scrapers/types";

export interface SyncOpportunitiesOptions {
  readonly db?: ReturnType<typeof getDb>;
  readonly scrapers?: readonly ScraperAdapter[];
  readonly now?: Date;
  readonly expireAfterDays?: number;
  /** @deprecated Alias for `expireAfterDays`. */
  readonly archiveAfterDays?: number;
  readonly missingAfterDays?: number;
}

export interface SyncOpportunitiesSummary {
  readonly fetched: number;
  readonly inserted: number;
  readonly updated: number;
  readonly deleted: number;
  readonly deduplicated: number;
  readonly skippedExpired: number;
  readonly closedNative: number;
  readonly syncedAt: string;
  readonly errors: Array<{ sourceName: string; message: string }>;
}

interface ExistingExternalRow {
  id: string;
  sourceName: string;
  externalId: string | null;
  sourceUrl: string | null;
  title: string;
  companyName: string;
  description: string;
  tags: string[];
  compensationText: string | null;
  deadlineAt: Date | null;
  publishedAt: Date | null;
  status: string;
  scrapedAt: Date;
}

function choosePrimaryExistingRow(
  a: ExistingExternalRow,
  b: ExistingExternalRow
): { keep: ExistingExternalRow; drop: ExistingExternalRow } {
  const scoreA = scoreOpportunityQuality(a);
  const scoreB = scoreOpportunityQuality(b);
  if (scoreA !== scoreB) {
    return scoreA > scoreB ? { keep: a, drop: b } : { keep: b, drop: a };
  }
  const timeA = (a.publishedAt ?? a.scrapedAt).getTime();
  const timeB = (b.publishedAt ?? b.scrapedAt).getTime();
  return timeA >= timeB ? { keep: a, drop: b } : { keep: b, drop: a };
}

export async function syncOpportunities(
  options: SyncOpportunitiesOptions = {}
): Promise<SyncOpportunitiesSummary> {
  const db = options.db ?? getDb();
  const scrapers = options.scrapers ?? DEFAULT_SCRAPERS;
  const now = options.now ?? new Date();
  const expireAfterDays =
    options.expireAfterDays ??
    options.archiveAfterDays ??
    EXTERNAL_EXPIRE_AFTER_DAYS;
  const missingAfterDays =
    options.missingAfterDays ?? MISSING_FEED_EXPIRE_AFTER_DAYS;

  const cutoff = new Date(now.getTime() - expireAfterDays * MS_PER_DAY);
  const missingCutoff = new Date(now.getTime() - missingAfterDays * MS_PER_DAY);

  const settled = await Promise.allSettled(scrapers.map((s) => s.fetch()));
  const rawItems: ScrapedOpportunity[] = [];
  const succeededSources = new Set<string>();
  const errors: Array<{ sourceName: string; message: string }> = [];

  settled.forEach((result, index) => {
    const sourceName = scrapers[index]?.sourceName ?? "unknown";
    if (result.status === "fulfilled") {
      if (result.value.length > 0) {
        succeededSources.add(sourceName);
      }
      for (const item of result.value) {
        const cleanSource = item.sourceName.trim() || sourceName;
        const safeUrl = normalizeSafeHttpUrl(item.sourceUrl);
        if (!cleanSource || !safeUrl) continue;
        rawItems.push({
          ...item,
          sourceName: cleanSource,
          sourceUrl: safeUrl,
        });
      }
    } else {
      errors.push({
        sourceName,
        message:
          result.reason instanceof Error
            ? result.reason.message
            : String(result.reason),
      });
    }
  });

  const { items: dedupedBatch, duplicatesRemoved: batchDuplicates } =
    deduplicateScrapedBatch(rawItems);

  // Skip already-expired items before writing to the database.
  const freshBatch: ScrapedOpportunity[] = [];
  let skippedExpired = 0;
  for (const item of dedupedBatch) {
    if (
      isOpportunityExpired(
        {
          origin: "EXTERNAL",
          deadlineAt: item.deadlineAt ?? null,
          publishedAt: item.publishedAt ?? now,
          scrapedAt: now,
        },
        now,
        expireAfterDays
      )
    ) {
      skippedExpired += 1;
      continue;
    }
    freshBatch.push(item);
  }

  const existingRows = (await db
    .select({
      id: opportunities.id,
      sourceName: opportunities.sourceName,
      externalId: opportunities.externalId,
      sourceUrl: opportunities.sourceUrl,
      title: opportunities.title,
      companyName: opportunities.companyName,
      description: opportunities.description,
      tags: opportunities.tags,
      compensationText: opportunities.compensationText,
      deadlineAt: opportunities.deadlineAt,
      publishedAt: opportunities.publishedAt,
      status: opportunities.status,
      scrapedAt: opportunities.scrapedAt,
    })
    .from(opportunities)
    .where(eq(opportunities.origin, "EXTERNAL"))) as ExistingExternalRow[];

  // Phase 1: Deduplicate pre-existing EXTERNAL rows in the database (canonical URL + fingerprint).
  const bySourceExternal = new Map<string, ExistingExternalRow>();
  const byCanonicalUrl = new Map<string, ExistingExternalRow>();
  const byFingerprint = new Map<string, ExistingExternalRow>();
  const duplicateRowIdsToDelete = new Set<string>();

  const registerRow = (row: ExistingExternalRow) => {
    if (row.externalId) {
      bySourceExternal.set(`${row.sourceName}:${row.externalId}`, row);
    }
    const canonUrl = canonicalizeJobUrl(row.sourceUrl);
    if (canonUrl) {
      byCanonicalUrl.set(canonUrl, row);
    }
    const fp = buildJobFingerprint(row);
    if (fp) {
      byFingerprint.set(fp, row);
    }
  };

  for (const row of existingRows) {
    const sourceKey = row.externalId ? `${row.sourceName}:${row.externalId}` : null;
    const canonUrl = canonicalizeJobUrl(row.sourceUrl);
    const fp = buildJobFingerprint(row);

    const existingMatch =
      (sourceKey ? bySourceExternal.get(sourceKey) : undefined) ??
      (canonUrl ? byCanonicalUrl.get(canonUrl) : undefined) ??
      (fp ? byFingerprint.get(fp) : undefined);

    if (existingMatch && existingMatch.id !== row.id) {
      const { keep, drop } = choosePrimaryExistingRow(existingMatch, row);
      duplicateRowIdsToDelete.add(drop.id);
      if (keep.id === row.id) {
        registerRow(row);
      }
      continue;
    }

    registerRow(row);
  }

  let dbDuplicatesDeleted = 0;
  if (duplicateRowIdsToDelete.size > 0) {
    const duplicateIds = Array.from(duplicateRowIdsToDelete);
    const deletedDupRows = await db
      .delete(opportunities)
      .where(
        and(
          eq(opportunities.origin, "EXTERNAL"),
          inArray(opportunities.id, duplicateIds)
        )
      )
      .returning({ id: opportunities.id });
    dbDuplicatesDeleted = deletedDupRows.length;
  }

  const toInsert: Array<typeof opportunities.$inferInsert> = [];
  const toUpdate: Array<{
    id: string;
    patch: Partial<typeof opportunities.$inferInsert>;
  }> = [];

  for (const item of freshBatch) {
    const category =
      item.category ??
      classifyOpportunity({
        title: item.title,
        description: item.description,
        tags: item.tags,
      });

    const sourceKey = `${item.sourceName}:${item.externalId}`;
    const canonUrl = canonicalizeJobUrl(item.sourceUrl);
    const fp = buildJobFingerprint(item);

    const existing =
      bySourceExternal.get(sourceKey) ??
      byCanonicalUrl.get(canonUrl) ??
      (fp ? byFingerprint.get(fp) : undefined);

    if (existing) {
      const existingDesc = existing.description ?? "";
      const mergedDescription =
        item.description.length >= existingDesc.length
          ? item.description
          : existingDesc;
      const mergedCompensation =
        item.compensationText ?? existing.compensationText ?? null;
      const mergedTags = normalizeTags([
        ...item.tags,
        ...(existing.tags ?? []),
      ]);
      const publishedAt = item.publishedAt ?? existing.publishedAt ?? now;

      toUpdate.push({
        id: existing.id,
        patch: {
          title: item.title,
          companyName: item.companyName,
          description: mergedDescription,
          category,
          jobType: item.jobType,
          tags: mergedTags,
          compensationText: mergedCompensation,
          publishedAt,
          deadlineAt: item.deadlineAt ?? existing.deadlineAt ?? null,
          status: "ACTIVE",
          scrapedAt: now,
        },
      });

      const refreshed: ExistingExternalRow = {
        ...existing,
        title: item.title,
        companyName: item.companyName,
        description: mergedDescription,
        tags: mergedTags,
        compensationText: mergedCompensation,
        publishedAt,
        deadlineAt: item.deadlineAt ?? existing.deadlineAt ?? null,
        status: "ACTIVE",
        scrapedAt: now,
      };
      registerRow(refreshed);
    } else {
      const id = nanoid();
      const publishedAt = item.publishedAt ?? now;
      toInsert.push({
        id,
        origin: "EXTERNAL",
        creatorId: null,
        sourceName: item.sourceName,
        externalId: item.externalId,
        sourceUrl: canonUrl,
        title: item.title,
        companyName: item.companyName,
        description: item.description,
        category,
        jobType: item.jobType,
        tags: item.tags,
        compensationText: item.compensationText,
        budgetUnits: null,
        fundsVerified: false,
        fundsVerifiedAt: null,
        deadlineAt: item.deadlineAt ?? null,
        publishedAt,
        status: "ACTIVE",
        scrapedAt: now,
      });

      registerRow({
        id,
        sourceName: item.sourceName,
        externalId: item.externalId,
        sourceUrl: canonUrl,
        title: item.title,
        companyName: item.companyName,
        description: item.description,
        tags: item.tags,
        compensationText: item.compensationText,
        deadlineAt: item.deadlineAt ?? null,
        publishedAt,
        status: "ACTIVE",
        scrapedAt: now,
      });
    }
  }

  const BATCH_SIZE = 50;
  let inserted = 0;
  let updated = 0;

  for (let i = 0; i < toInsert.length; i += BATCH_SIZE) {
    const chunk = toInsert.slice(i, i + BATCH_SIZE);
    await db.insert(opportunities).values(chunk).onConflictDoNothing();
    inserted += chunk.length;
  }

  for (let i = 0; i < toUpdate.length; i += BATCH_SIZE) {
    const chunk = toUpdate.slice(i, i + BATCH_SIZE);
    const updateQueries = chunk.map((entry) =>
      db
        .update(opportunities)
        .set(entry.patch)
        .where(eq(opportunities.id, entry.id))
    );
    if (typeof db.batch === "function") {
      await db.batch(
        updateQueries as unknown as Parameters<typeof db.batch>[0]
      );
    } else {
      await Promise.all(updateQueries);
    }
    updated += chunk.length;
  }

  // Phase 2: Automatically DELETE expired external opportunities:
  // - Already ARCHIVED or CLOSED
  // - Explicit deadlineAt has passed
  // - Published/scraped more than `expireAfterDays` ago (default 30 days)
  // - Missing from a healthy upstream feed for more than `missingAfterDays` (default 7 days)
  const expiredConditions = [
    ne(opportunities.status, "ACTIVE"),
    and(isNotNull(opportunities.deadlineAt), lte(opportunities.deadlineAt, now)),
    lt(
      sql`COALESCE(${opportunities.publishedAt}, ${opportunities.scrapedAt})`,
      cutoff
    ),
  ];

  if (succeededSources.size > 0) {
    expiredConditions.push(
      and(
        inArray(opportunities.sourceName, Array.from(succeededSources)),
        lt(opportunities.scrapedAt, missingCutoff)
      )
    );
  }

  const deletedExpiredRows = await db
    .delete(opportunities)
    .where(and(eq(opportunities.origin, "EXTERNAL"), or(...expiredConditions)))
    .returning({ id: opportunities.id });

  // Phase 3: Automatically close expired NATIVE opportunities whose deadline has passed
  // (preserves submissions, proposals, and invoices while removing from active public feeds).
  const closedNativeRows = await db
    .update(opportunities)
    .set({ status: "CLOSED", scrapedAt: now })
    .where(
      and(
        eq(opportunities.origin, "NATIVE"),
        eq(opportunities.status, "ACTIVE"),
        isNotNull(opportunities.deadlineAt),
        lte(opportunities.deadlineAt, now)
      )
    )
    .returning({ id: opportunities.id });

  return {
    fetched: dedupedBatch.length,
    inserted,
    updated,
    deleted: deletedExpiredRows.length,
    deduplicated: batchDuplicates + dbDuplicatesDeleted,
    skippedExpired,
    closedNative: closedNativeRows.length,
    syncedAt: now.toISOString(),
    errors,
  };
}

const entryScript = typeof process !== "undefined" ? process.argv[1] : undefined;
const isCliEntry =
  Boolean(entryScript) &&
  import.meta.url === pathToFileURL(entryScript!).href;

if (isCliEntry) {
  syncOpportunities()
    .then((summary) => {
      console.log("[sync-opportunities]", JSON.stringify(summary));
      if (summary.errors.length > 0 && summary.fetched === 0) {
        process.exitCode = 1;
      }
    })
    .catch((err) => {
      console.error("[sync-opportunities] fatal error:", err);
      process.exitCode = 1;
    });
}
