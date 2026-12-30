import * as cheerio from "cheerio";
import type { OpportunityCategory, OpportunityJobType } from "@/db/schema";
import { canonicalizeJobUrl } from "./dedupe";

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

function isPrivateOrLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === "localhost" ||
    lower === "0.0.0.0" ||
    lower === "::1" ||
    lower === "[::1]" ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal") ||
    !lower.includes(".")
  ) {
    return true;
  }

  const ipv4Match = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!ipv4Match) return false;
  const a = Number(ipv4Match[1]);
  const b = Number(ipv4Match[2]);
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

/**
 * Parses and validates an external opportunity URL.
 * Requires HTTPS, rejects embedded credentials, and rejects local/private hosts.
 */
export function normalizeSafeHttpUrl(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    if (isPrivateOrLocalHostname(parsed.hostname)) return null;
    return canonicalizeJobUrl(parsed.toString());
  } catch {
    return null;
  }
}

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
