import type { MetadataRoute } from "next";
import { getActiveOpportunitySitemapEntries } from "@/lib/opportunities-server";
import { absoluteUrl } from "@/lib/seo";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const opportunities = await getActiveOpportunitySitemapEntries(1000);
  const latestOpportunityUpdate =
    opportunities.length > 0 ? opportunities[0]!.lastModified : now;

  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: absoluteUrl("/"),
      lastModified: now,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: absoluteUrl("/opportunities"),
      lastModified: latestOpportunityUpdate,
      changeFrequency: "hourly",
      priority: 0.9,
    },
    {
      url: absoluteUrl("/help"),
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.7,
    },
    {
      url: absoluteUrl("/agent-spec"),
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.7,
    },
    {
      url: absoluteUrl("/privacy"),
      lastModified: now,
      changeFrequency: "yearly",
      priority: 0.3,
    },
    {
      url: absoluteUrl("/terms"),
      lastModified: now,
      changeFrequency: "yearly",
      priority: 0.3,
    },
  ];

  const opportunityRoutes: MetadataRoute.Sitemap = opportunities.map((entry) => ({
    url: absoluteUrl(`/opportunities/${entry.id}`),
    lastModified: entry.lastModified,
    changeFrequency: "daily",
    priority: 0.8,
  }));

  return [...staticRoutes, ...opportunityRoutes];
}
