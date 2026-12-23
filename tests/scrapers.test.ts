import { describe, expect, it, vi } from "vitest";
import { classifyOpportunity } from "@/lib/scrapers/classifier";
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

function createInMemorySyncDb(initialRows: StoredOpp[] = []) {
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
            .map((r) => ({
              id: r.id,
              sourceName: r.sourceName,
              externalId: r.externalId,
              sourceUrl: r.sourceUrl,
              status: r.status,
            })),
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
    update: () => ({
      set: (patch: Partial<StoredOpp>) => ({
        where: (condition: unknown) => {
          const isBulkArchive =
            patch.status === "ARCHIVED" && Object.keys(patch).length === 1;
          if (isBulkArchive) {
            return {
              returning: async () => {
                const cutoff = new Date(Date.now() - 30 * 86_400_000);
                const archived: Array<{ id: string }> = [];
                for (const row of rows) {
                  const ref = row.publishedAt ?? row.scrapedAt;
                  if (
                    row.origin === "EXTERNAL" &&
                    row.status === "ACTIVE" &&
                    ref.getTime() < cutoff.getTime()
                  ) {
                    row.status = "ARCHIVED";
                    archived.push({ id: row.id });
                  }
                }
                return archived;
              },
            };
          }

          // Extract the id parameter from Drizzle's eq(col, id) SQL chunks
          const chunks = (condition as { queryChunks?: Array<{ value?: unknown; encoder?: unknown }> })
            ?.queryChunks;
          const paramObj = chunks?.find(
            (c) => typeof c === "object" && c !== null && "value" in c && "encoder" in c
          );
          const targetId = paramObj?.value;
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
        url: "https://remoteok.com/remote-jobs/101",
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

describe("syncOpportunities dedup and auto-archive (T-17)", () => {
  it("produces zero duplicates on 2 consecutive runs, archives >30d items, and tolerates source failures", async () => {
    const now = new Date("2026-12-23T00:00:00Z");
    const db = createInMemorySyncDb([
      {
        id: "stale-existing",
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
        publishedAt: new Date("2026-10-01T00:00:00Z"),
        status: "ACTIVE",
        scrapedAt: new Date("2026-10-01T00:00:00Z"),
      },
    ]);

    const scraperA: ScraperAdapter = {
      sourceName: "RemoteOK",
      fetch: vi.fn<ScraperAdapter["fetch"]>(async () => [
        {
          sourceName: "RemoteOK",
          externalId: "1",
          sourceUrl: "https://remoteok.com/jobs/1",
          title: "TypeScript Engineer",
          companyName: "Alpha",
          description: "Build APIs",
          jobType: "REMOTE",
          tags: ["typescript"],
          compensationText: "$100k",
          publishedAt: new Date("2026-12-20T00:00:00Z"),
        },
        {
          sourceName: "RemoteOK",
          externalId: "2",
          sourceUrl: "https://remoteok.com/jobs/2",
          title: "Content Marketing Specialist",
          companyName: "Beta",
          description: "Write SEO guides",
          jobType: "CONTRACT",
          tags: ["marketing", "seo"],
          compensationText: null,
          publishedAt: new Date("2026-11-01T00:00:00Z"), // >30d old
        },
      ]),
    };

    const scraperB: ScraperAdapter = {
      sourceName: "Remotive",
      fetch: vi.fn<ScraperAdapter["fetch"]>(async () => [
        // Duplicate URL from another adapter should be deduplicated in-batch
        {
          sourceName: "Remotive",
          externalId: "99",
          sourceUrl: "https://remoteok.com/jobs/1",
          title: "TypeScript Engineer",
          companyName: "Alpha",
          description: "Build APIs",
          jobType: "REMOTE",
          tags: ["typescript"],
          compensationText: "$100k",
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

    expect(firstRun.fetched).toBe(2);
    expect(firstRun.inserted).toBe(2);
    expect(firstRun.updated).toBe(0);
    expect(firstRun.archived).toBe(1);
    expect(firstRun.errors).toEqual([{ sourceName: "FlakyFeed", message: "timeout" }]);
    expect(db.rows).toHaveLength(3);
    expect(db.rows.find((r) => r.externalId === "2")?.status).toBe("ARCHIVED");
    expect(db.rows.find((r) => r.externalId === "1")?.category).toBe("TECH");
    expect(db.rows.find((r) => r.externalId === "2")?.category).toBe("NON_TECH");

    const secondRun = await syncOpportunities({
      db: db as unknown as NonNullable<Parameters<typeof syncOpportunities>[0]>["db"],
      scrapers: [scraperA, scraperB],
      now,
    });

    expect(secondRun.fetched).toBe(2);
    expect(secondRun.inserted).toBe(0);
    expect(secondRun.updated).toBe(2);
    expect(db.getBatchCalls()).toBe(1);
    expect(db.rows).toHaveLength(3);
  });
});
