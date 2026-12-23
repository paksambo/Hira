import "dotenv/config";
import { pathToFileURL } from "node:url";
import { and, eq, lt, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { getDb } from "@/db";
import { opportunities, type OpportunityStatus } from "@/db/schema";
import { classifyOpportunity } from "@/lib/scrapers/classifier";
import { DEFAULT_SCRAPERS } from "@/lib/scrapers/sources";
import type { ScrapedOpportunity, ScraperAdapter } from "@/lib/scrapers/types";

const ARCHIVE_AFTER_DAYS = 30;
const MS_PER_DAY = 86_400_000;

export interface SyncOpportunitiesOptions {
  readonly db?: ReturnType<typeof getDb>;
  readonly scrapers?: readonly ScraperAdapter[];
  readonly now?: Date;
  readonly archiveAfterDays?: number;
}

export interface SyncOpportunitiesSummary {
  readonly fetched: number;
  readonly inserted: number;
  readonly updated: number;
  readonly archived: number;
  readonly errors: Array<{ sourceName: string; message: string }>;
}

function deduplicateBatch(items: readonly ScrapedOpportunity[]): ScrapedOpportunity[] {
  const seenKeys = new Set<string>();
  const seenUrls = new Set<string>();
  const unique: ScrapedOpportunity[] = [];

  for (const item of items) {
    const sourceKey = `${item.sourceName}:${item.externalId}`;
    const urlKey = item.sourceUrl.trim();
    if (!urlKey || seenKeys.has(sourceKey) || seenUrls.has(urlKey)) {
      continue;
    }
    seenKeys.add(sourceKey);
    seenUrls.add(urlKey);
    unique.push(item);
  }

  return unique;
}

export async function syncOpportunities(
  options: SyncOpportunitiesOptions = {}
): Promise<SyncOpportunitiesSummary> {
  const db = options.db ?? getDb();
  const scrapers = options.scrapers ?? DEFAULT_SCRAPERS;
  const now = options.now ?? new Date();
  const archiveAfterDays = options.archiveAfterDays ?? ARCHIVE_AFTER_DAYS;
  const cutoff = new Date(now.getTime() - archiveAfterDays * MS_PER_DAY);

  const settled = await Promise.allSettled(scrapers.map((s) => s.fetch()));
  const rawItems: ScrapedOpportunity[] = [];
  const errors: Array<{ sourceName: string; message: string }> = [];

  settled.forEach((result, index) => {
    const sourceName = scrapers[index]?.sourceName ?? "unknown";
    if (result.status === "fulfilled") {
      rawItems.push(...result.value);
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

  const batch = deduplicateBatch(rawItems);

  const existingRows = await db
    .select({
      id: opportunities.id,
      sourceName: opportunities.sourceName,
      externalId: opportunities.externalId,
      sourceUrl: opportunities.sourceUrl,
      status: opportunities.status,
    })
    .from(opportunities)
    .where(eq(opportunities.origin, "EXTERNAL"));

  const bySourceExternal = new Map<string, (typeof existingRows)[number]>();
  const bySourceUrl = new Map<string, (typeof existingRows)[number]>();
  for (const row of existingRows) {
    if (row.externalId) {
      bySourceExternal.set(`${row.sourceName}:${row.externalId}`, row);
    }
    if (row.sourceUrl) {
      bySourceUrl.set(row.sourceUrl, row);
    }
  }

  const toInsert: Array<typeof opportunities.$inferInsert> = [];
  const toUpdate: Array<{
    id: string;
    patch: Partial<typeof opportunities.$inferInsert>;
  }> = [];

  for (const item of batch) {
    const category =
      item.category ??
      classifyOpportunity({
        title: item.title,
        description: item.description,
        tags: item.tags,
      });

    const referenceDate = item.publishedAt ?? now;
    const targetStatus: OpportunityStatus =
      referenceDate.getTime() < cutoff.getTime() ? "ARCHIVED" : "ACTIVE";

    const existing =
      bySourceExternal.get(`${item.sourceName}:${item.externalId}`) ??
      bySourceUrl.get(item.sourceUrl);

    if (existing) {
      toUpdate.push({
        id: existing.id,
        patch: {
          title: item.title,
          companyName: item.companyName,
          description: item.description,
          category,
          jobType: item.jobType,
          tags: item.tags,
          compensationText: item.compensationText,
          publishedAt: item.publishedAt,
          deadlineAt: item.deadlineAt ?? null,
          status: targetStatus,
          scrapedAt: now,
        },
      });
    } else {
      const id = nanoid();
      toInsert.push({
        id,
        origin: "EXTERNAL",
        creatorId: null,
        sourceName: item.sourceName,
        externalId: item.externalId,
        sourceUrl: item.sourceUrl,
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
        publishedAt: item.publishedAt,
        status: targetStatus,
        scrapedAt: now,
      });
      const created = {
        id,
        sourceName: item.sourceName,
        externalId: item.externalId,
        sourceUrl: item.sourceUrl,
        status: targetStatus,
      };
      bySourceExternal.set(`${item.sourceName}:${item.externalId}`, created);
      bySourceUrl.set(item.sourceUrl, created);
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

  const archivedRows = await db
    .update(opportunities)
    .set({ status: "ARCHIVED" })
    .where(
      and(
        eq(opportunities.origin, "EXTERNAL"),
        eq(opportunities.status, "ACTIVE"),
        lt(sql`COALESCE(${opportunities.publishedAt}, ${opportunities.scrapedAt})`, cutoff)
      )
    )
    .returning({ id: opportunities.id });

  return {
    fetched: batch.length,
    inserted,
    updated,
    archived: archivedRows.length,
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
