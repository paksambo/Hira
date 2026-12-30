import type { Metadata } from "next";
import type {
  OpportunityCategory,
  OpportunityJobType,
  OpportunityOrigin,
} from "@/db/schema";
import { getTokenBySymbol } from "@/config/tokens";
import { formatTokenAmount } from "@/lib/money";
import { EXTERNAL_EXPIRE_AFTER_DAYS, MS_PER_DAY } from "@/lib/opportunity-lifecycle";

export const DEFAULT_SITE_URL = "https://gethira.vercel.app";
export const SITE_NAME = "Hira";
export const DEFAULT_SEO_TITLE = "Hira | Global Remote Talent & Freelance Workspace";
export const DEFAULT_SEO_DESCRIPTION =
  "Find global remote work, ship deliverables safely with payment-gated handover, and settle cross-border stablecoin invoices (0% direct transfers, 0.3% swaps and bridges).";

export const INDEX_ROBOTS: NonNullable<Metadata["robots"]> = {
  index: true,
  follow: true,
  googleBot: {
    index: true,
    follow: true,
    "max-snippet": -1,
    "max-image-preview": "large",
    "max-video-preview": -1,
  },
};

export const NOINDEX_ROBOTS: NonNullable<Metadata["robots"]> = {
  index: false,
  follow: false,
  googleBot: {
    index: false,
    follow: false,
  },
};

export function getSiteUrl(): string {
  const candidates = [
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.APP_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : undefined,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : undefined,
  ];

  for (const raw of candidates) {
    const trimmed = raw?.trim();
    if (!trimmed) continue;
    try {
      const normalized = trimmed.startsWith("http")
        ? trimmed
        : `https://${trimmed}`;
      const parsed = new URL(normalized);
      return parsed.origin;
    } catch {
      continue;
    }
  }

  return DEFAULT_SITE_URL;
}

export function absoluteUrl(path = "/"): string {
  const base = getSiteUrl();
  if (!path || path === "/") return base;
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${base}${normalizedPath}`;
}

export function truncateSeoText(text: string, maxLength = 158): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLength) return clean;
  const slice = clean.slice(0, maxLength - 3);
  const lastSpace = slice.lastIndexOf(" ");
  const cut = lastSpace > maxLength * 0.6 ? slice.slice(0, lastSpace) : slice;
  return `${cut.trimEnd()}...`;
}

/**
 * Safely serializes JSON-LD so untrusted strings can never break out of
 * `<script type="application/ld+json">` tags.
 */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function buildOrganizationJsonLd() {
  const url = getSiteUrl();
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: SITE_NAME,
    url,
    logo: absoluteUrl("/brand/hira-logo-light.svg"),
    description: DEFAULT_SEO_DESCRIPTION,
  };
}

export function buildWebsiteJsonLd() {
  const url = getSiteUrl();
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE_NAME,
    url,
    description: DEFAULT_SEO_DESCRIPTION,
    potentialAction: {
      "@type": "SearchAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: `${url}/opportunities?q={search_term_string}`,
      },
      "query-input": "required name=search_term_string",
    },
  };
}

export function buildSoftwareAppJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: SITE_NAME,
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    url: getSiteUrl(),
    description: DEFAULT_SEO_DESCRIPTION,
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "USD",
    },
  };
}

export function buildBreadcrumbJsonLd(
  items: ReadonlyArray<{ readonly name: string; readonly path: string }>
) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.name,
      item: absoluteUrl(item.path),
    })),
  };
}

export function buildFaqJsonLd(
  sections: ReadonlyArray<{
    readonly title: string;
    readonly body: readonly string[];
  }>
) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: sections.map((section) => ({
      "@type": "Question",
      name: section.title,
      acceptedAnswer: {
        "@type": "Answer",
        text: section.body.join(" "),
      },
    })),
  };
}

export interface OpportunityStructuredDataInput {
  readonly id: string;
  readonly origin: OpportunityOrigin;
  readonly sourceName: string;
  readonly externalId?: string | null;
  readonly sourceUrl?: string | null;
  readonly title: string;
  readonly companyName: string;
  readonly description: string;
  readonly category: OpportunityCategory;
  readonly jobType: OpportunityJobType;
  readonly tags: readonly string[];
  readonly compensationText?: string | null;
  readonly budgetUnits?: string | null;
  readonly budgetChainId?: number | null;
  readonly budgetTokenSymbol?: string | null;
  readonly budgetDecimals?: number | null;
  readonly deadlineAt?: Date | string | null;
  readonly publishedAt?: Date | string | null;
  readonly scrapedAt?: Date | string | null;
}

function toValidDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function mapEmploymentType(jobType: OpportunityJobType): string {
  switch (jobType) {
    case "BOUNTY":
    case "CONTRACT":
    case "FREELANCE":
      return "CONTRACTOR";
    case "REMOTE":
      return "FULL_TIME";
  }
}

function parseBaseSalary(opp: OpportunityStructuredDataInput) {
  if (opp.budgetUnits) {
    const token =
      opp.budgetChainId && opp.budgetTokenSymbol
        ? getTokenBySymbol(opp.budgetChainId, opp.budgetTokenSymbol)
        : undefined;
    const decimals =
      typeof opp.budgetDecimals === "number" && opp.budgetDecimals >= 0
        ? opp.budgetDecimals
        : token?.decimals ??
          (opp.budgetTokenSymbol === "IDRX"
            ? 2
            : opp.budgetTokenSymbol === "DAI"
              ? 18
              : 6);
    const currency =
      token?.peggedCurrency ??
      (opp.budgetTokenSymbol === "IDRX" ? "IDR" : "USD");

    try {
      const formatted = formatTokenAmount(opp.budgetUnits, decimals, 2).replace(
        /,/g,
        ""
      );
      const numeric = Number(formatted);
      if (Number.isFinite(numeric) && numeric > 0) {
        return {
          "@type": "MonetaryAmount",
          currency,
          value: {
            "@type": "QuantitativeValue",
            value: numeric,
            unitText: "OTHER",
          },
        };
      }
    } catch {
      // Ignore unparseable units
    }
  }

  const text = opp.compensationText?.trim();
  if (!text) return undefined;

  const isUsd = /\$|\bUSD\b/i.test(text);
  const isIdr = /\b(?:IDR|RP)\b/i.test(text);
  if (!isUsd && !isIdr) return undefined;
  const currency = isIdr && !isUsd ? "IDR" : "USD";

  const unitText = /\/?\s*(?:hr|hour)\b/i.test(text)
    ? "HOUR"
    : /\/?\s*(?:mo|month)\b/i.test(text)
      ? "MONTH"
      : /\/?\s*(?:yr|year|annum)\b/i.test(text)
        ? "YEAR"
        : "YEAR";

  const matches = Array.from(
    text.matchAll(/(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?\s*([kK])?/g)
  );
  const numbers = matches
    .map((m) => {
      const base = Number(
        `${m[1]!.replace(/,/g, "")}${m[2] ? `.${m[2]}` : ""}`
      );
      return m[3] ? base * 1000 : base;
    })
    .filter((n) => Number.isFinite(n) && n > 0);

  if (numbers.length === 0) return undefined;

  if (numbers.length >= 2) {
    const minValue = Math.min(numbers[0]!, numbers[1]!);
    const maxValue = Math.max(numbers[0]!, numbers[1]!);
    return {
      "@type": "MonetaryAmount",
      currency,
      value: {
        "@type": "QuantitativeValue",
        minValue,
        maxValue,
        unitText,
      },
    };
  }

  return {
    "@type": "MonetaryAmount",
    currency,
    value: {
      "@type": "QuantitativeValue",
      value: numbers[0]!,
      unitText,
    },
  };
}

export function buildJobPostingJsonLd(opp: OpportunityStructuredDataInput) {
  const datePosted =
    toValidDate(opp.publishedAt) ?? toValidDate(opp.scrapedAt) ?? new Date();
  const explicitDeadline = toValidDate(opp.deadlineAt);
  const validThrough =
    explicitDeadline ??
    new Date(datePosted.getTime() + EXTERNAL_EXPIRE_AFTER_DAYS * MS_PER_DAY);

  const baseSalary = parseBaseSalary(opp);

  return {
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title: opp.title,
    description: opp.description,
    datePosted: datePosted.toISOString(),
    validThrough: validThrough.toISOString(),
    employmentType: mapEmploymentType(opp.jobType),
    hiringOrganization: {
      "@type": "Organization",
      name: opp.companyName,
    },
    jobLocationType: "TELECOMMUTE",
    applicantLocationRequirements: {
      "@type": "Country",
      name: "Worldwide",
    },
    identifier: {
      "@type": "PropertyValue",
      name: opp.sourceName,
      value: opp.externalId ?? opp.id,
    },
    url: absoluteUrl(`/opportunities/${opp.id}`),
    directApply: opp.origin === "NATIVE",
    occupationalCategory:
      opp.category === "TECH"
        ? "Technology & Engineering"
        : "Design, Marketing & Operations",
    ...(opp.tags.length > 0 ? { skills: opp.tags.join(", ") } : {}),
    ...(baseSalary ? { baseSalary } : {}),
  };
}

export function buildOpportunityListJsonLd(
  items: ReadonlyArray<{
    readonly id: string;
    readonly title: string;
    readonly companyName: string;
  }>
) {
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: "Global Remote Opportunities | Hira",
    url: absoluteUrl("/opportunities"),
    description:
      "Browse active remote jobs, milestone contracts, and bounties aggregated from RemoteOK, Remotive, WeWorkRemotely, and direct Hira postings.",
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: items.length,
      itemListElement: items.map((item, idx) => ({
        "@type": "ListItem",
        position: idx + 1,
        url: absoluteUrl(`/opportunities/${item.id}`),
        name: `${item.title} at ${item.companyName}`,
      })),
    },
  };
}
