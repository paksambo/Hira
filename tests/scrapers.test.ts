import { describe, expect, it, vi } from "vitest";
import { isOpportunityExpired } from "@/lib/opportunity-lifecycle";
import { classifyOpportunity } from "@/lib/scrapers/classifier";
import {
  buildJobFingerprint,
  canonicalizeJobUrl,
  deduplicateScrapedBatch,
  normalizeCompanyName,
  normalizeJobTitle,
} from "@/lib/scrapers/dedupe";
import {
  normalizeRemoteOkItems,
  normalizeRemotivePayload,
  normalizeWeWorkRemotelyRss,
} from "@/lib/scrapers/sources";
import type { ScraperAdapter } from "@/lib/scrapers/types";
import { syncOpportunities } from "../scripts/sync-opportunities";

interface StoredOpp {
  id: string;
  origin: "EXTERNAL" | "NATIVE";
  creatorId: string | null;
  sourceName: string;
  externalId: string | null;
  sourceUrl: string | null;
  title: string;
  companyName: string;
  description: string;
  category: "TECH" | "NON_TECH";
  jobType: "BOUNTY" | "CONTRACT" | "FREELANCE" | "REMOTE";
  tags: string[];
  compensationText: string | null;
  budgetUnits: string | null;
  fundsVerified: boolean;
  deadlineAt: Date | null;
  publishedAt: Date | null;
  status: "ACTIVE" | "CLOSED" | "ARCHIVED";
  scrapedAt: Date;
}

function extractSqlParams(node: unknown): unknown[] {
  if (!node) return [];
  if (Array.isArray(node)) {
    return node.flatMap((n) => extractSqlParams(n));
  }
  if (typeof node !== "object") return [];
  if ("value" in node && "encoder" in node) {
    const val = (node as { value: unknown }).value;
    return Array.isArray(val) ? val : [val];
  }
  const chunks = (node as { queryChunks?: unknown[] }).queryChunks;
  if (!Array.isArray(chunks)) return [];
  return chunks.flatMap((c) => extractSqlParams(c));
}

function createInMemorySyncDb(initialRows: StoredOpp[] = [], now = new Date("2026-12-23T00:00:00Z")) {
  const rows = [...initialRows];
  let batchCalls = 0;

  const db = {
    rows,
    getBatchCalls: () => batchCalls,
    select: () => ({
      from: () => ({
        where: async () =>
          rows
            .filter((r) => r.origin === "EXTERNAL")
            .map((r) => ({ ...r })),
      }),
    }),
    insert: () => ({
      values: (vals: StoredOpp | StoredOpp[]) => {
        const items = Array.isArray(vals) ? vals : [vals];
        const executeInsert = (ignoreConflicts: boolean) => {
          for (const val of items) {
            const duplicateUrl = rows.some(
              (r) => r.sourceUrl && val.sourceUrl && r.sourceUrl === val.sourceUrl
            );
            const duplicateExternal = rows.some(
              (r) =>
                r.sourceName === val.sourceName &&
                r.externalId &&
                r.externalId === val.externalId
            );
            if (duplicateUrl || duplicateExternal) {
              if (ignoreConflicts) continue;
              throw new Error("Unique constraint violation");
            }
            rows.push({ ...val });
          }
        };
        return {
          onConflictDoNothing: async () => {
            executeInsert(true);
          },
          then: (
            resolve: (v: void) => unknown,
            reject?: (e: unknown) => unknown
          ) => Promise.resolve().then(() => executeInsert(false)).then(resolve, reject),
        };
      },
    }),
    delete: () => ({
      where: (condition: unknown) => ({
        returning: async () => {
          const params = extractSqlParams(condition);
          const dates = params.filter((p): p is Date => p instanceof Date);
          const stringParams = params.filter(
            (p): p is string => typeof p === "string" && p !== "EXTERNAL" && p !== "ACTIVE"
          );

          // Phase 1 duplicate cleanup passes explicit IDs in stringParams without dates
          if (dates.length === 0 && stringParams.length > 0) {
            const idSet = new Set(stringParams);
            const removed: Array<{ id: string }> = [];
            for (let i = rows.length - 1; i >= 0; i -= 1) {
              const row = rows[i]!;
              if (row.origin === "EXTERNAL" && idSet.has(row.id)) {
                rows.splice(i, 1);
                removed.push({ id: row.id });
              }
            }
            return removed;
          }

          // Phase 2 expired external deletion
          const sortedDates = [...dates].sort((a, b) => a.getTime() - b.getTime());
          const ageCutoff = sortedDates[0] ?? new Date(now.getTime() - 30 * 86_400_000);
          const missingCutoff =
            sortedDates.length >= 3
              ? sortedDates[1]!
              : new Date(now.getTime() - 7 * 86_400_000);
          const effectiveNow = sortedDates[sortedDates.length - 1] ?? now;
          const succeededSources = new Set(stringParams);

          const removed: Array<{ id: string }> = [];
          for (let i = rows.length - 1; i >= 0; i -= 1) {
            const row = rows[i]!;
            if (row.origin !== "EXTERNAL") continue;
            const ref = row.publishedAt ?? row.scrapedAt;
            const isNonActive = row.status !== "ACTIVE";
            const isPastDeadline = Boolean(
              row.deadlineAt && row.deadlineAt.getTime() <= effectiveNow.getTime()
            );
            const isTooOld = ref.getTime() < ageCutoff.getTime();
            const isMissingFromSucceeded =
              succeededSources.size > 0 &&
              succeededSources.has(row.sourceName) &&
              row.scrapedAt.getTime() < missingCutoff.getTime();

            if (isNonActive || isPastDeadline || isTooOld || isMissingFromSucceeded) {
              rows.splice(i, 1);
              removed.push({ id: row.id });
            }
          }
          return removed;
        },
      }),
    }),
    update: () => ({
      set: (patch: Partial<StoredOpp>) => ({
        where: (condition: unknown) => {
          const isNativeClose = patch.status === "CLOSED";
          if (isNativeClose) {
            return {
              returning: async () => {
                const params = extractSqlParams(condition);
                const effectiveNow =
                  params.find((p): p is Date => p instanceof Date) ?? now;
                const closed: Array<{ id: string }> = [];
                for (const row of rows) {
                  if (
                    row.origin === "NATIVE" &&
                    row.status === "ACTIVE" &&
                    row.deadlineAt &&
                    row.deadlineAt.getTime() <= effectiveNow.getTime()
                  ) {
                    row.status = "CLOSED";
                    if (patch.scrapedAt) row.scrapedAt = patch.scrapedAt;
                    closed.push({ id: row.id });
                  }
                }
                return closed;
              },
            };
          }

          const params = extractSqlParams(condition);
          const targetId = params[0];
          const exec = async () => {
            const target = rows.find((r) => r.id === targetId);
            if (target) {
              Object.assign(target, patch);
            }
          };
          return {
            _exec: exec,
            then: (resolve: (v: void) => void) => exec().then(resolve),
          };
        },
      }),
    }),
    batch: async (queries: Array<{ _exec?: () => Promise<void> } | Promise<void>>) => {
      batchCalls += 1;
      for (const q of queries) {
        if (q && typeof q === "object" && "_exec" in q && typeof q._exec === "function") {
          await q._exec();
        } else {
          await q;
        }
      }
      return [];
    },
  };

  return db;
}

describe("rule-based opportunity classifier (T-17)", () => {
  it("classifies engineering and protocol roles as TECH", () => {
    expect(
      classifyOpportunity({
        title: "Senior Full-Stack TypeScript Engineer",
        tags: ["react", "node.js", "postgresql"],
        description: "Build APIs and cloud infrastructure.",
      })
    ).toBe("TECH");

    expect(
      classifyOpportunity({
        title: "Rust Protocol Developer",
        tags: ["rust", "systems"],
      })
    ).toBe("TECH");
  });

  it("classifies marketing, design, finance, and ops roles as NON_TECH", () => {
    expect(
      classifyOpportunity({
        title: "Growth Marketing Lead",
        tags: ["seo", "content", "social media"],
        description: "Own acquisition funnels and brand campaigns.",
      })
    ).toBe("NON_TECH");

    expect(
      classifyOpportunity({
        title: "Senior Accountant & Finance Operations",
        tags: ["finance", "accounting"],
      })
    ).toBe("NON_TECH");

    expect(
      classifyOpportunity({
        title: "Product Designer (UI/UX)",
        tags: ["figma", "brand"],
      })
    ).toBe("NON_TECH");
  });
});

describe("public scraper adapters (T-17)", () => {
  it("normalizes RemoteOK JSON feed and skips metadata/invalid entries", () => {
    const items = normalizeRemoteOkItems([
      { legal: "RemoteOK notice" },
      {
        id: 101,
        url: "https://remoteok.com/remote-jobs/101?utm_source=rss&ref=feed#apply",
        position: "Backend Go Engineer",
        company: "Acme Cloud",
        description: "<p>Build <strong>distributed</strong> services.</p>",
        tags: ["golang", "contract", "golang"],
        date: "2026-12-20T00:00:00Z",
        salary_min: 90000,
        salary_max: 130000,
      },
    ]);

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      sourceName: "RemoteOK",
      externalId: "101",
      sourceUrl: "https://remoteok.com/remote-jobs/101",
      title: "Backend Go Engineer",
      companyName: "Acme Cloud",
      description: "Build distributed services.",
      jobType: "CONTRACT",
      tags: ["golang", "contract"],
      compensationText: "$90,000 - $130,000 / yr",
    });
  });

  it("normalizes Remotive JSON payload", () => {
    const items = normalizeRemotivePayload({
      jobs: [
        {
          id: 55,
          url: "https://remotive.com/remote-jobs/design/55",
          title: "Brand & UI Designer",
          company_name: "Studio North",
          category: "Design",
          tags: ["figma"],
          job_type: "freelance",
          publication_date: "2026-12-18T12:00:00",
          salary: "$65/hr",
          description: "<div>Craft visual systems.</div>",
        },
      ],
    });

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      sourceName: "Remotive",
      externalId: "55",
      jobType: "FREELANCE",
      compensationText: "$65/hr",
      description: "Craft visual systems.",
    });
  });

  it("normalizes WeWorkRemotely RSS XML feed", async () => {
    const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0">
        <channel>
          <title>We Work Remotely</title>
          <item>
            <title>Nimbus Labs: Senior React Developer</title>
            <link>https://weworkremotely.com/remote-jobs/nimbus-react</link>
            <guid>https://weworkremotely.com/remote-jobs/nimbus-react</guid>
            <pubDate>Sun, 20 Dec 2026 10:00:00 +0000</pubDate>
            <category>Programming</category>
            <description><![CDATA[<p>Work on <em>Next.js</em> apps.</p>]]></description>
          </item>
        </channel>
      </rss>`;

    const items = await normalizeWeWorkRemotelyRss(rssXml);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      sourceName: "WeWorkRemotely",
      companyName: "Nimbus Labs",
      title: "Senior React Developer",
      description: "Work on Next.js apps.",
      jobType: "REMOTE",
    });
  });

  it("rejects non-HTTPS, credentialed, and localhost/private scraper URLs (OUT-03)", async () => {
    const okItems = normalizeRemoteOkItems([
      {
        id: 1,
        url: "https://user:pass@remoteok.com/jobs/1",
        position: "Bad Creds",
        company: "Evil",
      },
      {
        id: 2,
        url: "https://localhost/jobs/2",
        position: "Localhost",
        company: "Evil",
      },
      {
        id: 3,
        url: "https://169.254.169.254/latest/meta-data",
        position: "Metadata SSRF",
        company: "Evil",
      },
      {
        id: 4,
        url: "http://remoteok.com/jobs/4",
        position: "Insecure HTTP",
        company: "Evil",
      },
    ]);
    expect(okItems).toHaveLength(0);

    const remotiveItems = normalizeRemotivePayload({
      jobs: [
        {
          id: 10,
          url: "https://admin:secret@remotive.com/job/10",
          title: "Creds",
          company_name: "Evil",
        },
      ],
    });
    expect(remotiveItems).toHaveLength(0);

    const wwrXml = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0"><channel><item>
        <title>Evil: SSRF</title>
        <link>https://127.0.0.1/admin</link>
        <guid>127</guid>
      </item></channel></rss>`;
    expect(await normalizeWeWorkRemotelyRss(wwrXml)).toHaveLength(0);
  });
});

describe("job deduplication helpers", () => {
  it("canonicalizes URLs by removing www, tracking params, fragments, and trailing slashes", () => {
    expect(
      canonicalizeJobUrl(
        "https://WWW.RemoteOK.com/remote-jobs/123/?utm_source=rss&ref=board&role=dev#top"
      )
    ).toBe("https://remoteok.com/remote-jobs/123?role=dev");
  });

  it("normalizes company names and job titles to catch cross-board duplicates", () => {
    expect(normalizeCompanyName("Acme Cloud, Inc.")).toBe("acme cloud");
    expect(normalizeCompanyName("Acme Cloud LLC")).toBe("acme cloud");
    expect(normalizeJobTitle("Senior Full-Stack Engineer (Remote)")).toBe(
      "senior full stack engineer"
    );
    expect(normalizeJobTitle("Senior Full Stack Engineer - 100% Remote")).toBe(
      "senior full stack engineer"
    );

    const fpA = buildJobFingerprint({
      companyName: "Acme Cloud, Inc.",
      title: "Senior Full-Stack Engineer (Remote)",
    });
    const fpB = buildJobFingerprint({
      companyName: "Acme Cloud",
      title: "Senior Full Stack Engineer - Worldwide",
    });
    expect(fpA).toBe("acme cloud::senior full stack engineer");
    expect(fpA).toBe(fpB);

    // Generic placeholder company names never produce a cross-source fingerprint
    expect(
      buildJobFingerprint({
        companyName: "WeWorkRemotely Employer",
        title: "Senior Engineer",
      })
    ).toBeNull();
  });

  it("merges cross-source duplicates and keeps higher-quality compensation, tags, and description", () => {
    const { items, duplicatesRemoved } = deduplicateScrapedBatch([
      {
        sourceName: "WeWorkRemotely",
        externalId: "wwr-1",
        sourceUrl: "https://weworkremotely.com/remote-jobs/acme-fe",
        title: "Staff Frontend Engineer",
        companyName: "Acme Labs",
        description: "Short snippet.",
        jobType: "REMOTE",
        tags: ["react"],
        compensationText: null,
        publishedAt: new Date("2026-12-19T00:00:00Z"),
      },
      {
        sourceName: "RemoteOK",
        externalId: "rok-77",
        sourceUrl: "https://remoteok.com/remote-jobs/77?utm_medium=rss",
        title: "Staff Frontend Engineer (Remote)",
        companyName: "Acme Labs, Inc.",
        description:
          "Detailed role description building next-generation design systems and web applications with React and TypeScript.",
        jobType: "REMOTE",
        tags: ["typescript", "nextjs"],
        compensationText: "$140,000 - $170,000 / yr",
        publishedAt: new Date("2026-12-21T00:00:00Z"),
      },
    ]);

    expect(duplicatesRemoved).toBe(1);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      sourceName: "RemoteOK",
      sourceUrl: "https://remoteok.com/remote-jobs/77",
      compensationText: "$140,000 - $170,000 / yr",
      tags: ["typescript", "nextjs", "react"],
    });
    expect(items[0]?.publishedAt?.toISOString()).toBe("2026-12-21T00:00:00.000Z");
  });
});

describe("syncOpportunities deduplication and automatic expiry deletion", () => {
  it("deduplicates across sources and DB, deletes expired external jobs, closes expired native jobs, and tolerates source failures", async () => {
    const now = new Date("2026-12-23T00:00:00Z");
    const db = createInMemorySyncDb(
      [
        {
          id: "stale-old-external",
          origin: "EXTERNAL",
          creatorId: null,
          sourceName: "LegacySource",
          externalId: "old-1",
          sourceUrl: "https://example.com/jobs/old-1",
          title: "Old Role",
          companyName: "Old Co",
          description: "Old desc",
          category: "TECH",
          jobType: "REMOTE",
          tags: [],
          compensationText: null,
          budgetUnits: null,
          fundsVerified: false,
          deadlineAt: null,
          publishedAt: new Date("2026-10-01T00:00:00Z"), // >30d old
          status: "ACTIVE",
          scrapedAt: new Date("2026-10-01T00:00:00Z"),
        },
        {
          id: "past-deadline-external",
          origin: "EXTERNAL",
          creatorId: null,
          sourceName: "Remotive",
          externalId: "deadline-passed",
          sourceUrl: "https://remotive.com/jobs/deadline-passed",
          title: "Expired Deadline Role",
          companyName: "Deadline Corp",
          description: "Closed yesterday",
          category: "TECH",
          jobType: "CONTRACT",
          tags: [],
          compensationText: "$90/hr",
          budgetUnits: null,
          fundsVerified: false,
          deadlineAt: new Date("2026-12-22T00:00:00Z"),
          publishedAt: new Date("2026-12-15T00:00:00Z"),
          status: "ACTIVE",
          scrapedAt: new Date("2026-12-22T00:00:00Z"),
        },
        {
          id: "missing-from-healthy-feed",
          origin: "EXTERNAL",
          creatorId: null,
          sourceName: "RemoteOK",
          externalId: "removed-upstream",
          sourceUrl: "https://remoteok.com/jobs/removed-upstream",
          title: "Delisted Upstream Role",
          companyName: "Ghost Inc",
          description: "No longer present on RemoteOK for >7 days",
          category: "TECH",
          jobType: "REMOTE",
          tags: [],
          compensationText: null,
          budgetUnits: null,
          fundsVerified: false,
          deadlineAt: null,
          publishedAt: new Date("2026-12-10T00:00:00Z"),
          status: "ACTIVE",
          scrapedAt: new Date("2026-12-12T00:00:00Z"), // >7d since last seen
        },
        {
          id: "dup-existing-weak",
          origin: "EXTERNAL",
          creatorId: null,
          sourceName: "WeWorkRemotely",
          externalId: "wwr-dup",
          sourceUrl: "https://weworkremotely.com/jobs/alpha-ts",
          title: "TypeScript Engineer",
          companyName: "Alpha",
          description: "Short",
          category: "TECH",
          jobType: "REMOTE",
          tags: [],
          compensationText: null,
          budgetUnits: null,
          fundsVerified: false,
          deadlineAt: null,
          publishedAt: new Date("2026-12-19T00:00:00Z"),
          status: "ACTIVE",
          scrapedAt: new Date("2026-12-22T00:00:00Z"),
        },
        {
          id: "dup-existing-strong",
          origin: "EXTERNAL",
          creatorId: null,
          sourceName: "RemoteOK",
          externalId: "1",
          sourceUrl: "https://remoteok.com/jobs/1",
          title: "TypeScript Engineer (Remote)",
          companyName: "Alpha Inc.",
          description: "Build distributed TypeScript APIs at scale.",
          category: "TECH",
          jobType: "REMOTE",
          tags: ["typescript"],
          compensationText: "$100,000 / yr",
          budgetUnits: null,
          fundsVerified: false,
          deadlineAt: null,
          publishedAt: new Date("2026-12-20T00:00:00Z"),
          status: "ACTIVE",
          scrapedAt: new Date("2026-12-22T00:00:00Z"),
        },
        {
          id: "native-expired-bounty",
          origin: "NATIVE",
          creatorId: "user_1",
          sourceName: "Hira",
          externalId: null,
          sourceUrl: null,
          title: "Expired Native Bounty",
          companyName: "Studio Hira",
          description: "Past deadline native bounty.",
          category: "NON_TECH",
          jobType: "BOUNTY",
          tags: ["design"],
          compensationText: "500 USDC",
          budgetUnits: "500000000",
          fundsVerified: true,
          deadlineAt: new Date("2026-12-20T00:00:00Z"),
          publishedAt: new Date("2026-12-01T00:00:00Z"),
          status: "ACTIVE",
          scrapedAt: new Date("2026-12-01T00:00:00Z"),
        },
      ],
      now
    );

    const scraperA: ScraperAdapter = {
      sourceName: "RemoteOK",
      fetch: vi.fn<ScraperAdapter["fetch"]>(async () => [
        {
          sourceName: "RemoteOK",
          externalId: "1",
          sourceUrl: "https://www.remoteok.com/jobs/1/?utm_source=feed",
          title: "TypeScript Engineer",
          companyName: "Alpha",
          description: "Build distributed TypeScript APIs at scale.",
          jobType: "REMOTE",
          tags: ["typescript", "node"],
          compensationText: "$100,000 / yr",
          publishedAt: new Date("2026-12-20T00:00:00Z"),
        },
        {
          sourceName: "RemoteOK",
          externalId: "2",
          sourceUrl: "https://remoteok.com/jobs/2",
          title: "Expired Content Specialist",
          companyName: "Beta",
          description: "Write SEO guides",
          jobType: "CONTRACT",
          tags: ["marketing", "seo"],
          compensationText: null,
          publishedAt: new Date("2026-11-01T00:00:00Z"), // >30d old -> skipped
        },
        {
          sourceName: "RemoteOK",
          externalId: "3",
          sourceUrl: "https://remoteok.com/jobs/3",
          title: "Product Designer",
          companyName: "Gamma Studio",
          description: "Design end-to-end web products.",
          jobType: "REMOTE",
          tags: ["figma", "design"],
          compensationText: "$110,000 / yr",
          publishedAt: new Date("2026-12-22T00:00:00Z"),
        },
      ]),
    };

    const scraperB: ScraperAdapter = {
      sourceName: "Remotive",
      fetch: vi.fn<ScraperAdapter["fetch"]>(async () => [
        // Cross-source duplicate of Alpha's TypeScript Engineer (different URL)
        {
          sourceName: "Remotive",
          externalId: "99",
          sourceUrl: "https://remotive.com/jobs/alpha-typescript-99",
          title: "TypeScript Engineer - Remote",
          companyName: "Alpha, LLC",
          description: "Build APIs",
          jobType: "REMOTE",
          tags: ["backend"],
          compensationText: null,
          publishedAt: new Date("2026-12-20T00:00:00Z"),
        },
      ]),
    };

    const failingScraper: ScraperAdapter = {
      sourceName: "FlakyFeed",
      fetch: vi.fn(async () => {
        throw new Error("timeout");
      }),
    };

    const firstRun = await syncOpportunities({
      db: db as unknown as NonNullable<Parameters<typeof syncOpportunities>[0]>["db"],
      scrapers: [scraperA, scraperB, failingScraper],
      now,
    });

    expect(firstRun.fetched).toBe(3); // 4 raw items -> 1 cross-source dup merged -> 3 unique
    expect(firstRun.skippedExpired).toBe(1); // Beta >30d skipped before insert
    expect(firstRun.inserted).toBe(1); // Gamma Studio inserted
    expect(firstRun.updated).toBe(1); // Alpha updated in-place preserving id
    expect(firstRun.deduplicated).toBe(2); // 1 in-batch + 1 pre-existing DB dup deleted
    expect(firstRun.deleted).toBe(3); // stale-old-external, past-deadline-external, missing-from-healthy-feed
    expect(firstRun.closedNative).toBe(1); // native-expired-bounty closed, NOT deleted
    expect(firstRun.syncedAt).toBe(now.toISOString());
    expect(firstRun.errors).toEqual([{ sourceName: "FlakyFeed", message: "timeout" }]);

    // Remaining rows: Alpha (updated), Gamma (inserted), and native-expired-bounty (CLOSED)
    expect(db.rows).toHaveLength(3);
    expect(db.rows.find((r) => r.id === "dup-existing-weak")).toBeUndefined();
    expect(db.rows.find((r) => r.id === "stale-old-external")).toBeUndefined();
    expect(db.rows.find((r) => r.id === "past-deadline-external")).toBeUndefined();
    expect(db.rows.find((r) => r.id === "missing-from-healthy-feed")).toBeUndefined();

    const alphaRow = db.rows.find((r) => r.id === "dup-existing-strong");
    expect(alphaRow).toBeDefined();
    expect(alphaRow?.scrapedAt.toISOString()).toBe(now.toISOString());
    expect(alphaRow?.tags).toContain("backend");
    expect(alphaRow?.tags).toContain("typescript");

    const nativeRow = db.rows.find((r) => r.id === "native-expired-bounty");
    expect(nativeRow?.status).toBe("CLOSED");

    const gammaRow = db.rows.find((r) => r.companyName === "Gamma Studio");
    expect(gammaRow?.sourceName).toBe("RemoteOK");
    expect(gammaRow?.category).toBe("NON_TECH");
    expect(gammaRow?.scrapedAt.toISOString()).toBe(now.toISOString());

    // Consecutive run produces zero new inserts and zero duplicates
    const secondRun = await syncOpportunities({
      db: db as unknown as NonNullable<Parameters<typeof syncOpportunities>[0]>["db"],
      scrapers: [scraperA, scraperB],
      now,
    });

    expect(secondRun.inserted).toBe(0);
    expect(secondRun.updated).toBe(2);
    expect(secondRun.deleted).toBe(0);
    expect(db.getBatchCalls()).toBe(2);
    expect(db.rows).toHaveLength(3);
  });

  it("correctly evaluates opportunity expiry helper", () => {
    const now = new Date("2026-12-30T00:00:00Z");
    expect(
      isOpportunityExpired(
        {
          origin: "EXTERNAL",
          status: "ACTIVE",
          publishedAt: new Date("2026-11-25T00:00:00Z"),
        },
        now
      )
    ).toBe(true);
    expect(
      isOpportunityExpired(
        {
          origin: "NATIVE",
          status: "ACTIVE",
          deadlineAt: new Date("2026-12-29T00:00:00Z"),
        },
        now
      )
    ).toBe(true);
    expect(
      isOpportunityExpired(
        {
          origin: "EXTERNAL",
          status: "ACTIVE",
          publishedAt: new Date("2026-12-28T00:00:00Z"),
        },
        now
      )
    ).toBe(false);
  });
});
