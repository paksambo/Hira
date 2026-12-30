import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { OpportunityDetailClient } from "@/components/opportunities/opportunity-detail-client";
import { JsonLd } from "@/components/seo/json-ld";
import { getPublicOpportunityLookup } from "@/lib/opportunities-server";
import { isOpportunityExpired } from "@/lib/opportunity-lifecycle";
import {
  buildBreadcrumbJsonLd,
  buildJobPostingJsonLd,
  INDEX_ROBOTS,
  NOINDEX_ROBOTS,
  truncateSeoText,
} from "@/lib/seo";
import { formatJobTypeLabel } from "@/lib/status";

interface OpportunityDetailPageProps {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({
  params,
}: OpportunityDetailPageProps): Promise<Metadata> {
  const { id } = await params;
  const { opportunity: opp, existsAsClosedNative } =
    await getPublicOpportunityLookup(id);

  if (!opp) {
    return {
      title: existsAsClosedNative
        ? "Closed opportunity"
        : "Opportunity not found",
      robots: NOINDEX_ROBOTS,
    };
  }

  const expired = isOpportunityExpired(opp);
  const title = `${opp.title} at ${opp.companyName}`;
  const compPrefix = opp.compensationText ? ` (${opp.compensationText})` : "";
  const description = truncateSeoText(
    `${formatJobTypeLabel(opp.jobType)} role at ${opp.companyName}${compPrefix} via ${opp.sourceName}. ${opp.description}`,
    158
  );

  return {
    title,
    description,
    robots: expired ? { index: false, follow: true } : INDEX_ROBOTS,
    alternates: {
      canonical: `/opportunities/${opp.id}`,
    },
    openGraph: {
      type: "article",
      url: `/opportunities/${opp.id}`,
      title: `${title} | Hira`,
      description,
      publishedTime: opp.publishedAt ?? opp.scrapedAt,
      modifiedTime: opp.updatedAt,
    },
    twitter: {
      card: "summary_large_image",
      title: `${title} | Hira`,
      description,
    },
  };
}

export default async function OpportunityDetailPage({
  params,
}: OpportunityDetailPageProps) {
  const { id } = await params;
  const { opportunity: opp, existsAsClosedNative } =
    await getPublicOpportunityLookup(id);

  if (!opp && !existsAsClosedNative && process.env.DATABASE_URL) {
    notFound();
  }

  const initialNowIso = new Date().toISOString();

  return (
    <>
      {opp ? (
        <JsonLd
          data={[
            buildJobPostingJsonLd(opp),
            buildBreadcrumbJsonLd([
              { name: "Home", path: "/" },
              { name: "Opportunities", path: "/opportunities" },
              { name: opp.title, path: `/opportunities/${opp.id}` },
            ]),
          ]}
        />
      ) : null}
      <OpportunityDetailClient
        initialOpportunity={opp}
        initialNowIso={initialNowIso}
      />
    </>
  );
}
