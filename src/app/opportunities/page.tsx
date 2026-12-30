import { OpportunitiesFeedClient } from "@/components/opportunities/opportunities-feed-client";
import { JsonLd } from "@/components/seo/json-ld";
import { getInitialOpportunitiesFeed } from "@/lib/opportunities-server";
import {
  buildBreadcrumbJsonLd,
  buildOpportunityListJsonLd,
} from "@/lib/seo";

interface OpportunitiesPageProps {
  searchParams: Promise<{ q?: string | string[] }>;
}

export default async function OpportunitiesPage({
  searchParams,
}: OpportunitiesPageProps) {
  const resolvedSearchParams = await searchParams;
  const rawQuery = resolvedSearchParams?.q;
  const initialQuery = Array.isArray(rawQuery) ? (rawQuery[0] ?? "") : (rawQuery ?? "");
  const initialFeed = await getInitialOpportunitiesFeed(24);
  const initialNowIso = new Date().toISOString();

  return (
    <>
      <JsonLd
        data={[
          buildOpportunityListJsonLd(initialFeed.opportunities),
          buildBreadcrumbJsonLd([
            { name: "Home", path: "/" },
            { name: "Opportunities", path: "/opportunities" },
          ]),
        ]}
      />
      <OpportunitiesFeedClient
        initialOpportunities={initialFeed.opportunities}
        initialHasMore={initialFeed.hasMore}
        initialLastSyncedAt={initialFeed.lastSyncedAt}
        initialNowIso={initialNowIso}
        initialQuery={initialQuery}
      />
    </>
  );
}
