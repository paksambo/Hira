import {
  fetchTextWithTimeout,
  inferJobType,
  normalizeSafeHttpUrl,
  normalizeTags,
  parseOptionalDate,
  stripHtml,
  type ScrapedOpportunity,
  type ScraperAdapter,
  type ScraperFetchOptions,
} from "../types";

const REMOTEOK_API_URL = "https://remoteok.com/api";

interface RemoteOkRawItem {
  id?: string | number;
  slug?: string;
  url?: string;
  position?: string;
  company?: string;
  description?: string;
  tags?: string[];
  date?: string;
  epoch?: number;
  salary_min?: number;
  salary_max?: number;
}

function formatSalary(min?: number, max?: number): string | null {
  const validMin = typeof min === "number" && min > 0 ? min : null;
  const validMax = typeof max === "number" && max > 0 ? max : null;
  if (validMin && validMax) {
    return `$${validMin.toLocaleString("en-US")} - $${validMax.toLocaleString("en-US")} / yr`;
  }
  if (validMin) return `From $${validMin.toLocaleString("en-US")} / yr`;
  if (validMax) return `Up to $${validMax.toLocaleString("en-US")} / yr`;
  return null;
}

export function normalizeRemoteOkItems(
  rawItems: unknown,
  limit = 50
): ScrapedOpportunity[] {
  if (!Array.isArray(rawItems)) return [];
  const results: ScrapedOpportunity[] = [];

  for (const item of rawItems) {
    if (!item || typeof item !== "object") continue;
    const row = item as RemoteOkRawItem;
    const externalId = row.id !== undefined ? String(row.id).trim() : "";
    const title = (row.position ?? "").trim();
    const companyName = (row.company ?? "").trim();
    const sourceUrl = normalizeSafeHttpUrl(row.url);
    if (!externalId || !title || !companyName || !sourceUrl) {
      continue;
    }

    const tags = normalizeTags(Array.isArray(row.tags) ? row.tags : []);
    results.push({
      sourceName: "RemoteOK",
      externalId,
      sourceUrl,
      title,
      companyName,
      description: stripHtml(row.description) || `${title} at ${companyName}`,
      jobType: inferJobType(undefined, tags, title),
      tags,
      compensationText: formatSalary(row.salary_min, row.salary_max),
      publishedAt: parseOptionalDate(row.date ?? row.epoch),
    });

    if (results.length >= limit) break;
  }

  return results;
}

export const remoteOkScraper: ScraperAdapter = {
  sourceName: "RemoteOK",
  async fetch(options: ScraperFetchOptions = {}): Promise<ScrapedOpportunity[]> {
    const body = await fetchTextWithTimeout(REMOTEOK_API_URL, options, "application/json");
    const parsed = JSON.parse(body) as unknown;
    return normalizeRemoteOkItems(parsed, options.limit ?? 50);
  },
};
