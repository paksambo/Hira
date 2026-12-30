import { normalizeTags, type ScrapedOpportunity } from "./types";

const TRACKING_QUERY_PARAMS = new Set([
  "ref",
  "referrer",
  "source",
  "src",
  "fbclid",
  "gclid",
  "dclid",
  "msclkid",
  "mc_cid",
  "mc_eid",
  "gh_src",
  "lever-source",
  "lever-origin",
  "ashby_jid",
  "trk",
  "trkcampaign",
  "campaign",
  "medium",
  "via",
]);

const COMPANY_LEGAL_SUFFIX_REGEX =
  /\b(incorporated|inc|llc|l\.l\.c|ltd|limited|corp|corporation|gmbh|plc|pte|pty|s\.a|s\.r\.l|sarl|b\.v|bv|ag|co)\b\.?$/i;

const GENERIC_COMPANY_NAMES = new Set([
  "weworkremotely employer",
  "remoteok employer",
  "remotive employer",
  "confidential",
  "unknown",
  "anonymous",
  "hiring company",
]);

/**
 * Produces a canonical HTTPS URL string for deduplication and stable storage:
 * - Lowercases hostname and removes leading `www.`
 * - Strips URL hash fragment
 * - Strips common analytics/tracking query parameters (`utm_*`, `ref`, etc.)
 * - Sorts remaining query parameters deterministically
 * - Trims trailing slashes on non-root pathnames
 */
export function canonicalizeJobUrl(rawUrl: string | null | undefined): string {
  const trimmed = (rawUrl ?? "").trim();
  if (!trimmed) return "";

  try {
    const parsed = new URL(trimmed);
    parsed.hostname = parsed.hostname.toLowerCase().replace(/^www\./, "");
    parsed.hash = "";

    const keptParams: Array<[string, string]> = [];
    for (const [key, value] of parsed.searchParams.entries()) {
      const lowerKey = key.toLowerCase();
      if (lowerKey.startsWith("utm_") || TRACKING_QUERY_PARAMS.has(lowerKey)) {
        continue;
      }
      keptParams.push([key, value]);
    }
    keptParams.sort(([aKey, aVal], [bKey, bVal]) =>
      aKey === bKey ? aVal.localeCompare(bVal) : aKey.localeCompare(bKey)
    );

    parsed.search = "";
    for (const [key, value] of keptParams) {
      parsed.searchParams.append(key, value);
    }

    if (parsed.pathname.length > 1) {
      parsed.pathname = parsed.pathname.replace(/\/+$/, "");
    }

    return parsed.toString();
  } catch {
    return trimmed.toLowerCase();
  }
}

function stripDiacritics(input: string): string {
  return input.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
}

/**
 * Normalizes a company name for cross-source duplicate matching.
 */
export function normalizeCompanyName(raw: string | null | undefined): string {
  if (!raw) return "";
  let value = stripDiacritics(raw)
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  // Strip trailing corporate suffixes iteratively (e.g., "Acme Corp, Inc.")
  for (let i = 0; i < 2; i += 1) {
    const stripped = value.replace(COMPANY_LEGAL_SUFFIX_REGEX, "").trim();
    if (stripped === value) break;
    value = stripped;
  }

  return value;
}

/**
 * Normalizes a job title for cross-source duplicate matching by removing common
 * remote/location/employment qualifiers that differ across job boards.
 */
export function normalizeJobTitle(raw: string | null | undefined): string {
  if (!raw) return "";
  const cleaned = stripDiacritics(raw)
    .toLowerCase()
    // Remove parenthetical or bracketed remote/location/schedule tags
    .replace(
      /[\(\[\{][^)\]}]*\b(remote|worldwide|global|anywhere|us only|usa only|eu only|emea|apac|latam|full[- ]?time|part[- ]?time|contract|freelance|hybrid)\b[^)\]}]*[\)\]\}]/gi,
      " "
    )
    // Remove trailing remote/location suffixes after separators
    .replace(
      /(?:\s*[-|/,]\s*|\s+)(100%\s+)?(fully\s+)?(remote|worldwide|work from anywhere|anywhere)\s*$/gi,
      " "
    )
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9+#\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return cleaned;
}

/**
 * Builds a cross-source fingerprint (`company::title`) for detecting identical
 * job listings syndicated across multiple job boards.
 * Returns null when the company or title is too generic/short to match safely.
 */
export function buildJobFingerprint(input: {
  companyName: string | null | undefined;
  title: string | null | undefined;
}): string | null {
  const company = normalizeCompanyName(input.companyName);
  const title = normalizeJobTitle(input.title);

  if (!company || company.length < 2 || GENERIC_COMPANY_NAMES.has(company)) {
    return null;
  }
  if (!title || title.length < 4) {
    return null;
  }

  return `${company}::${title}`;
}

/**
 * Scores an opportunity's data completeness so deduplication retains the
 * richest listing when the same role appears on multiple boards.
 */
export function scoreOpportunityQuality(item: {
  compensationText?: string | null;
  description?: string | null;
  tags?: readonly string[];
  publishedAt?: Date | null;
  deadlineAt?: Date | null;
  sourceUrl?: string | null;
}): number {
  let score = 0;
  if (item.compensationText && item.compensationText.trim().length > 0) {
    score += 30;
  }
  const descLen = (item.description ?? "").trim().length;
  score += Math.min(Math.floor(descLen / 100), 25);
  score += Math.min((item.tags?.length ?? 0) * 2, 12);
  if (item.publishedAt) score += 10;
  if (item.deadlineAt) score += 5;
  if (item.sourceUrl) score += 5;
  return score;
}

/**
 * Merges two duplicate scraped opportunities, retaining the higher-quality
 * primary metadata while enriching missing compensation, tags, and dates.
 */
export function mergeDuplicateOpportunities(
  primary: ScrapedOpportunity,
  incoming: ScrapedOpportunity
): ScrapedOpportunity {
  const primaryScore = scoreOpportunityQuality(primary);
  const incomingScore = scoreOpportunityQuality(incoming);

  const winner = incomingScore > primaryScore ? incoming : primary;
  const secondary = winner === incoming ? primary : incoming;

  const mergedDescription =
    winner.description.length >= secondary.description.length
      ? winner.description
      : secondary.description;

  const mergedCompensation =
    winner.compensationText ?? secondary.compensationText ?? null;

  const mergedTags = normalizeTags([...winner.tags, ...secondary.tags]);

  const primaryTime = primary.publishedAt?.getTime() ?? 0;
  const incomingTime = incoming.publishedAt?.getTime() ?? 0;
  const latestPublishedAt =
    primaryTime === 0 && incomingTime === 0
      ? null
      : new Date(Math.max(primaryTime, incomingTime));

  const mergedDeadlineAt = winner.deadlineAt ?? secondary.deadlineAt ?? null;

  return {
    ...winner,
    description: mergedDescription,
    compensationText: mergedCompensation,
    tags: mergedTags,
    publishedAt: latestPublishedAt,
    deadlineAt: mergedDeadlineAt,
  };
}

export interface DeduplicateBatchResult {
  readonly items: ScrapedOpportunity[];
  readonly duplicatesRemoved: number;
}

/**
 * Deduplicates a scraped batch across:
 * 1. Exact source identity (`sourceName:externalId`)
 * 2. Canonicalized URL (strips tracking query params, `www.`, trailing slash)
 * 3. Cross-source content fingerprint (`normalizedCompany::normalizedTitle`)
 *
 * When duplicates are found, metadata is merged to keep the richest listing.
 */
export function deduplicateScrapedBatch(
  items: readonly ScrapedOpportunity[]
): DeduplicateBatchResult {
  const unique: ScrapedOpportunity[] = [];
  const indexBySourceKey = new Map<string, number>();
  const indexByCanonicalUrl = new Map<string, number>();
  const indexByFingerprint = new Map<string, number>();
  let duplicatesRemoved = 0;

  for (const rawItem of items) {
    const sourceName = rawItem.sourceName.trim();
    const externalId = rawItem.externalId.trim();
    const canonicalUrl = canonicalizeJobUrl(rawItem.sourceUrl);

    if (!sourceName || !externalId || !canonicalUrl) {
      continue;
    }

    const item: ScrapedOpportunity = {
      ...rawItem,
      sourceName,
      externalId,
      sourceUrl: canonicalUrl,
    };

    const sourceKey = `${sourceName}:${externalId}`;
    const fingerprint = buildJobFingerprint(item);

    const existingIndex =
      indexBySourceKey.get(sourceKey) ??
      indexByCanonicalUrl.get(canonicalUrl) ??
      (fingerprint ? indexByFingerprint.get(fingerprint) : undefined);

    if (existingIndex !== undefined) {
      const merged = mergeDuplicateOpportunities(unique[existingIndex]!, item);
      unique[existingIndex] = merged;
      duplicatesRemoved += 1;

      // Register all keys pointing to the surviving merged index
      indexBySourceKey.set(sourceKey, existingIndex);
      indexByCanonicalUrl.set(canonicalUrl, existingIndex);
      indexBySourceKey.set(
        `${merged.sourceName}:${merged.externalId}`,
        existingIndex
      );
      indexByCanonicalUrl.set(canonicalizeJobUrl(merged.sourceUrl), existingIndex);
      if (fingerprint) {
        indexByFingerprint.set(fingerprint, existingIndex);
      }
      continue;
    }

    const nextIndex = unique.length;
    unique.push(item);
    indexBySourceKey.set(sourceKey, nextIndex);
    indexByCanonicalUrl.set(canonicalUrl, nextIndex);
    if (fingerprint) {
      indexByFingerprint.set(fingerprint, nextIndex);
    }
  }

  return { items: unique, duplicatesRemoved };
}
