import Parser from "rss-parser";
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

const WWR_RSS_URL = "https://weworkremotely.com/remote-jobs.rss";
const rssParser = new Parser();

function splitCompanyAndTitle(rawTitle: string): {
  companyName: string;
  title: string;
} {
  const colonIdx = rawTitle.indexOf(":");
  if (colonIdx > 0 && colonIdx < rawTitle.length - 1) {
    return {
      companyName: rawTitle.slice(0, colonIdx).trim(),
      title: rawTitle.slice(colonIdx + 1).trim(),
    };
  }
  return {
    companyName: "WeWorkRemotely Employer",
    title: rawTitle.trim(),
  };
}

export async function normalizeWeWorkRemotelyRss(
  xml: string,
  limit = 50
): Promise<ScrapedOpportunity[]> {
  const feed = await rssParser.parseString(xml);
  const results: ScrapedOpportunity[] = [];

  for (const item of feed.items) {
    const sourceUrl = normalizeSafeHttpUrl(item.link);
    const externalId = (item.guid ?? sourceUrl ?? "").trim();
    const rawTitle = (item.title ?? "").trim();
    if (!externalId || !rawTitle || !sourceUrl) {
      continue;
    }

    const { companyName, title } = splitCompanyAndTitle(rawTitle);
    const tags = normalizeTags(item.categories ?? []);
    const description =
      stripHtml(item.content ?? item.summary ?? item.contentSnippet) ||
      `${title} at ${companyName}`;

    results.push({
      sourceName: "WeWorkRemotely",
      externalId,
      sourceUrl,
      title,
      companyName,
      description,
      jobType: inferJobType(undefined, tags, title),
      tags,
      compensationText: null,
      publishedAt: parseOptionalDate(item.isoDate ?? item.pubDate),
    });

    if (results.length >= limit) break;
  }

  return results;
}

export const weWorkRemotelyScraper: ScraperAdapter = {
  sourceName: "WeWorkRemotely",
  async fetch(options: ScraperFetchOptions = {}): Promise<ScrapedOpportunity[]> {
    const xml = await fetchTextWithTimeout(
      WWR_RSS_URL,
      options,
      "application/rss+xml, application/xml, text/xml"
    );
    return normalizeWeWorkRemotelyRss(xml, options.limit ?? 50);
  },
};
