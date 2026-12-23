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

const REMOTIVE_API_URL = "https://remotive.com/api/remote-jobs?limit=50";

interface RemotiveRawJob {
  id?: string | number;
  url?: string;
  title?: string;
  company_name?: string;
  category?: string;
  tags?: string[];
  job_type?: string;
  publication_date?: string;
  salary?: string;
  description?: string;
}

export function normalizeRemotivePayload(
  payload: unknown,
  limit = 50
): ScrapedOpportunity[] {
  if (!payload || typeof payload !== "object") return [];
  const jobs = (payload as { jobs?: unknown }).jobs;
  if (!Array.isArray(jobs)) return [];

  const results: ScrapedOpportunity[] = [];
  for (const raw of jobs) {
    if (!raw || typeof raw !== "object") continue;
    const job = raw as RemotiveRawJob;
    const externalId = job.id !== undefined ? String(job.id).trim() : "";
    const title = (job.title ?? "").trim();
    const companyName = (job.company_name ?? "").trim();
    const sourceUrl = normalizeSafeHttpUrl(job.url);
    if (!externalId || !title || !companyName || !sourceUrl) {
      continue;
    }

    const tags = normalizeTags([
      job.category,
      ...(Array.isArray(job.tags) ? job.tags : []),
    ]);
    const salary = (job.salary ?? "").trim() || null;

    results.push({
      sourceName: "Remotive",
      externalId,
      sourceUrl,
      title,
      companyName,
      description: stripHtml(job.description) || `${title} at ${companyName}`,
      jobType: inferJobType(job.job_type, tags, title),
      tags,
      compensationText: salary,
      publishedAt: parseOptionalDate(job.publication_date),
    });

    if (results.length >= limit) break;
  }

  return results;
}

export const remotiveScraper: ScraperAdapter = {
  sourceName: "Remotive",
  async fetch(options: ScraperFetchOptions = {}): Promise<ScrapedOpportunity[]> {
    const body = await fetchTextWithTimeout(REMOTIVE_API_URL, options, "application/json");
    const parsed = JSON.parse(body) as unknown;
    return normalizeRemotivePayload(parsed, options.limit ?? 50);
  },
};
