import { afterEach, describe, expect, it, vi } from "vitest";
import { config as middlewareConfig } from "@/middleware";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import {
  buildBreadcrumbJsonLd,
  buildFaqJsonLd,
  buildJobPostingJsonLd,
  buildOpportunityListJsonLd,
  buildOrganizationJsonLd,
  buildWebsiteJsonLd,
  getSiteUrl,
  serializeJsonLd,
} from "@/lib/seo";

const sitemapEntriesMock = vi.hoisted(() => ({
  getActiveOpportunitySitemapEntries: vi.fn(async () => [
    { id: "opp_active_1", lastModified: new Date("2026-12-29T12:00:00Z") },
    { id: "opp_active_2", lastModified: new Date("2026-12-28T10:00:00Z") },
  ]),
}));

vi.mock("@/lib/opportunities-server", () => ({
  getActiveOpportunitySitemapEntries:
    sitemapEntriesMock.getActiveOpportunitySitemapEntries,
}));

const syncMock = vi.hoisted(() => ({
  syncOpportunities: vi.fn(async () => ({
    fetched: 12,
    inserted: 4,
    updated: 8,
    deleted: 2,
    deduplicated: 3,
    skippedExpired: 1,
    closedNative: 0,
    syncedAt: "2026-12-30T12:00:00.000Z",
    errors: [],
  })),
}));

vi.mock("../scripts/sync-opportunities", () => ({
  syncOpportunities: syncMock.syncOpportunities,
}));

import { GET as cronSyncGet } from "@/app/api/cron/sync-opportunities/route";

describe("SEO crawlability, metadata, and structured data", () => {
  const prevAppUrl = process.env.NEXT_PUBLIC_APP_URL;
  const prevCronSecret = process.env.CRON_SECRET;

  afterEach(() => {
    if (prevAppUrl === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = prevAppUrl;

    if (prevCronSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = prevCronSecret;

    syncMock.syncOpportunities.mockClear();
  });

  it("generates robots.txt allowing public pages and blocking private routes", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://hira.work";
    const result = robots();
    const rules = Array.isArray(result.rules) ? result.rules[0]! : result.rules;

    expect(result.sitemap).toBe("https://hira.work/sitemap.xml");
    expect(result.host).toBe("https://hira.work");
    expect(rules.allow).toEqual(
      expect.arrayContaining(["/", "/opportunities", "/help", "/agent-spec"])
    );
    expect(rules.disallow).toEqual(
      expect.arrayContaining([
        "/api/",
        "/internal",
        "/dashboard",
        "/invoices",
        "/auth",
        "/pay/",
        "/tg",
        "/opportunities/new",
      ])
    );
  });

  it("generates sitemap.xml with static public pages and active opportunities", async () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://hira.work";
    const entries = await sitemap();
    const urls = entries.map((e) => e.url);

    expect(urls).toContain("https://hira.work");
    expect(urls).toContain("https://hira.work/opportunities");
    expect(urls).toContain("https://hira.work/help");
    expect(urls).toContain("https://hira.work/agent-spec");
    expect(urls).toContain("https://hira.work/opportunities/opp_active_1");
    expect(urls).toContain("https://hira.work/opportunities/opp_active_2");
    expect(urls).not.toContain("https://hira.work/dashboard");
    expect(urls).not.toContain("https://hira.work/auth");
  });

  it("excludes robots.txt and sitemap.xml from CSP middleware matcher", () => {
    const pattern = middlewareConfig.matcher[0]!;
    expect(pattern).toContain("robots.txt");
    expect(pattern).toContain("sitemap.xml");
  });

  it("builds valid JobPosting JSON-LD for both external and native opportunities", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://hira.work";

    const externalJsonLd = buildJobPostingJsonLd({
      id: "opp_ext_1",
      origin: "EXTERNAL",
      sourceName: "RemoteOK",
      externalId: "9001",
      sourceUrl: "https://remoteok.com/remote-jobs/9001",
      title: "Senior Platform Engineer",
      companyName: "CloudScale",
      description: "Design distributed cloud infrastructure.",
      category: "TECH",
      jobType: "REMOTE",
      tags: ["go", "kubernetes"],
      compensationText: "$120,000 - $150,000 / yr",
      publishedAt: new Date("2026-12-20T00:00:00Z"),
      scrapedAt: new Date("2026-12-29T00:00:00Z"),
    });

    expect(externalJsonLd["@type"]).toBe("JobPosting");
    expect(externalJsonLd.jobLocationType).toBe("TELECOMMUTE");
    expect(externalJsonLd.directApply).toBe(false);
    expect(externalJsonLd.employmentType).toBe("FULL_TIME");
    expect(externalJsonLd.identifier).toEqual({
      "@type": "PropertyValue",
      name: "RemoteOK",
      value: "9001",
    });
    expect(externalJsonLd.baseSalary).toEqual({
      "@type": "MonetaryAmount",
      currency: "USD",
      value: {
        "@type": "QuantitativeValue",
        minValue: 120000,
        maxValue: 150000,
        unitText: "YEAR",
      },
    });
    expect(externalJsonLd.validThrough).toBe("2027-01-19T00:00:00.000Z");

    const nativeJsonLd = buildJobPostingJsonLd({
      id: "opp_nat_1",
      origin: "NATIVE",
      sourceName: "Hira",
      title: "Design System Audit",
      companyName: "Acme Labs",
      description: "Audit tokens and components.",
      category: "NON_TECH",
      jobType: "BOUNTY",
      tags: ["figma"],
      budgetUnits: "1500000000",
      budgetChainId: 8453,
      budgetTokenSymbol: "USDC",
      budgetDecimals: 6,
      deadlineAt: new Date("2027-01-10T00:00:00Z"),
      publishedAt: new Date("2026-12-25T00:00:00Z"),
    });

    expect(nativeJsonLd.directApply).toBe(true);
    expect(nativeJsonLd.employmentType).toBe("CONTRACTOR");
    expect(nativeJsonLd.validThrough).toBe("2027-01-10T00:00:00.000Z");
    expect(nativeJsonLd.baseSalary).toEqual({
      "@type": "MonetaryAmount",
      currency: "USD",
      value: {
        "@type": "QuantitativeValue",
        value: 1500,
        unitText: "OTHER",
      },
    });
  });

  it("escapes script-breaking characters when serializing JSON-LD", () => {
    const serialized = serializeJsonLd({
      title: "Engineer </script><script>alert(1)</script> & Ops",
    });
    expect(serialized).not.toContain("</script>");
    expect(serialized).not.toContain("<script>");
    expect(serialized).toContain("\\u003c/script\\u003e");
    expect(serialized).toContain("\\u0026");
  });

  it("builds Organization, WebSite SearchAction, CollectionPage, FAQPage, and BreadcrumbList JSON-LD", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://hira.work";
    expect(getSiteUrl()).toBe("https://hira.work");

    const org = buildOrganizationJsonLd();
    expect(org["@type"]).toBe("Organization");
    expect(org.url).toBe("https://hira.work");

    const site = buildWebsiteJsonLd();
    expect(site["@type"]).toBe("WebSite");
    expect(site.potentialAction.target.urlTemplate).toBe(
      "https://hira.work/opportunities?q={search_term_string}"
    );

    const list = buildOpportunityListJsonLd([
      { id: "opp_1", title: "Staff Engineer", companyName: "Acme" },
    ]);
    expect(list["@type"]).toBe("CollectionPage");
    expect(list.mainEntity.numberOfItems).toBe(1);

    const faq = buildFaqJsonLd([
      { title: "What are the fees?", body: ["0% direct transfers."] },
    ]);
    expect(faq["@type"]).toBe("FAQPage");
    expect(faq.mainEntity).toHaveLength(1);

    const crumbs = buildBreadcrumbJsonLd([
      { name: "Home", path: "/" },
      { name: "Opportunities", path: "/opportunities" },
    ]);
    expect(crumbs["@type"]).toBe("BreadcrumbList");
    expect(crumbs.itemListElement[1]?.item).toBe(
      "https://hira.work/opportunities"
    );
  });

  it("protects /api/cron/sync-opportunities with CRON_SECRET", async () => {
    delete process.env.CRON_SECRET;
    const unconfigured = await cronSyncGet(
      new Request("https://hira.work/api/cron/sync-opportunities")
    );
    expect(unconfigured.status).toBe(503);

    process.env.CRON_SECRET = "super-secret-cron-token";
    const unauthorized = await cronSyncGet(
      new Request("https://hira.work/api/cron/sync-opportunities", {
        headers: { Authorization: "Bearer wrong-token" },
      })
    );
    expect(unauthorized.status).toBe(401);

    const authorized = await cronSyncGet(
      new Request("https://hira.work/api/cron/sync-opportunities", {
        headers: { Authorization: "Bearer super-secret-cron-token" },
      })
    );
    expect(authorized.status).toBe(200);
    const body = await authorized.json();
    expect(body.deleted).toBe(2);
    expect(body.deduplicated).toBe(3);
    expect(syncMock.syncOpportunities).toHaveBeenCalledTimes(1);
  });
});
