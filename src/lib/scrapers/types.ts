import * as cheerio from "cheerio";
import type { OpportunityCategory, OpportunityJobType } from "@/db/schema";

export interface ScrapedOpportunity {
  readonly sourceName: string;
  readonly externalId: string;
  readonly sourceUrl: string;
  readonly title: string;
  readonly companyName: string;
  readonly description: string;
  readonly jobType: OpportunityJobType;
  readonly tags: string[];
  readonly compensationText: string | null;
  readonly publishedAt: Date | null;
  readonly deadlineAt?: Date | null;
  readonly category?: OpportunityCategory;
}

export interface ScraperFetchOptions {
  readonly fetcher?: typeof fetch;
  readonly timeoutMs?: number;
  readonly limit?: number;
}

export interface ScraperAdapter {
  readonly sourceName: string;
  fetch(options?: ScraperFetchOptions): Promise<ScrapedOpportunity[]>;
}

const MAX_DESCRIPTION_CHARS = 4000;
const DEFAULT_TIMEOUT_MS = 12_000;

export function stripHtml(raw: string | null | undefined): string {
  if (!raw) return "";
  const $ = cheerio.load(raw);
  const text = $.text().replace(/\s+/g, " ").trim();
  if (text.length <= MAX_DESCRIPTION_CHARS) return text;
  return `${text.slice(0, MAX_DESCRIPTION_CHARS - 3).trimEnd()}...`;
}

export function normalizeTags(tags: readonly (string | null | undefined)[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const tag of tags) {
    const clean = (tag ?? "").trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(clean.slice(0, 40));
    if (result.length >= 10) break;
  }
  return result;
}

export function inferJobType(
  rawType?: string | null,
  tags: readonly string[] = [],
  title = ""
): OpportunityJobType {
  const haystack = `${rawType ?? ""} ${tags.join(" ")} ${title}`.toLowerCase();
  if (/\bbounty\b/.test(haystack)) return "BOUNTY";
  if (/\bfreelance\b/.test(haystack)) return "FREELANCE";
  if (/\bcontract(or)?\b/.test(haystack)) return "CONTRACT";
  return "REMOTE";
}

export function parseOptionalDate(raw: string | number | null | undefined): Date | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const date = typeof raw === "number" ? new Date(raw * 1000) : new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

export async function fetchTextWithTimeout(
  url: string,
  options: ScraperFetchOptions = {},
  accept = "application/json, application/xml, text/xml;q=0.9, */*;q=0.8"
): Promise<string> {
  const fetcher = options.fetcher ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const response = await fetcher(url, {
    method: "GET",
    headers: {
      Accept: accept,
      "User-Agent": "HiraJobSync/0.1 (+https://hira.work)",
    },
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} fetching ${url}`);
  }
  return response.text();
}
