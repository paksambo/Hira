import { and, eq, gt, gte, isNull, or, sql, type SQL } from "drizzle-orm";
import { opportunities, type OpportunityOrigin, type OpportunityStatus } from "@/db/schema";

export const MS_PER_DAY = 86_400_000;
export const EXTERNAL_EXPIRE_AFTER_DAYS = 30;
export const MISSING_FEED_EXPIRE_AFTER_DAYS = 7;

export interface OpportunityLifecycleCandidate {
  readonly origin: OpportunityOrigin;
  readonly status?: OpportunityStatus | string;
  readonly deadlineAt?: Date | string | null;
  readonly publishedAt?: Date | string | null;
  readonly scrapedAt?: Date | string | null;
}

function toTimestampMs(value: Date | string | null | undefined): number | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  const ms = date.getTime();
  return Number.isNaN(ms) ? null : ms;
}

/**
 * Determines whether an opportunity is expired as of `now`:
 * - Status is not ACTIVE (when status is provided)
 * - Explicit `deadlineAt` is in the past
 * - External listing's reference date (`publishedAt ?? scrapedAt`) is older than `expireAfterDays`
 */
export function isOpportunityExpired(
  opp: OpportunityLifecycleCandidate,
  now: Date = new Date(),
  expireAfterDays: number = EXTERNAL_EXPIRE_AFTER_DAYS
): boolean {
  if (opp.status && opp.status !== "ACTIVE") {
    return true;
  }

  const nowMs = now.getTime();
  const deadlineMs = toTimestampMs(opp.deadlineAt);
  if (deadlineMs !== null && deadlineMs <= nowMs) {
    return true;
  }

  if (opp.origin === "EXTERNAL") {
    const cutoffMs = nowMs - expireAfterDays * MS_PER_DAY;
    const referenceMs = toTimestampMs(opp.publishedAt) ?? toTimestampMs(opp.scrapedAt);
    if (referenceMs !== null && referenceMs < cutoffMs) {
      return true;
    }
  }

  return false;
}

/**
 * Drizzle SQL filter for publicly visible, active, non-expired opportunities.
 * Ensures expired listings are excluded immediately even between scheduled cleanup runs.
 */
export function buildActiveOpportunityCondition(
  now: Date = new Date(),
  expireAfterDays: number = EXTERNAL_EXPIRE_AFTER_DAYS
): SQL {
  const cutoff = new Date(now.getTime() - expireAfterDays * MS_PER_DAY);
  return and(
    eq(opportunities.status, "ACTIVE"),
    or(isNull(opportunities.deadlineAt), gt(opportunities.deadlineAt, now)),
    or(
      eq(opportunities.origin, "NATIVE"),
      gte(sql`COALESCE(${opportunities.publishedAt}, ${opportunities.scrapedAt})`, cutoff)
    )
  )!;
}

/**
 * Resolves the canonical ISO timestamp representing when an opportunity was last updated/synced.
 */
export function resolveOpportunityUpdatedAt(opp: {
  scrapedAt?: Date | string | null;
  publishedAt?: Date | string | null;
}): Date | null {
  const raw = opp.scrapedAt ?? opp.publishedAt ?? null;
  if (!raw) return null;
  const date = raw instanceof Date ? raw : new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Formats a concise human-readable relative time label (e.g. "Just now", "3h ago", "2d ago").
 */
export function formatRelativeTimestamp(
  value: Date | string | null | undefined,
  now: Date = new Date()
): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  const ms = date.getTime();
  if (Number.isNaN(ms)) return null;

  const diffMs = Math.max(0, now.getTime() - ms);
  const diffMinutes = Math.floor(diffMs / 60_000);
  if (diffMinutes < 1) return "Just now";
  if (diffMinutes < 60) return `${diffMinutes}m ago`;

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) return `${diffDays}d ago`;

  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

/**
 * Formats a UTC calendar date label for consistent SSR/client rendering without hydration drift.
 */
export function formatUtcDateLabel(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}
