import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { invoices, milestones, opportunities, paymentAttempts } from "@/db/schema";
import { resetRateLimiterForTests } from "@/lib/rate-limit";

const TEST_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const USER_1 = {
  id: "user_creator",
  privyUserId: "privy_creator",
  walletAddress: "0x1111111111111111111111111111111111111111",
  displayName: "Raka Studio",
  defaultMode: "TALENT" as const,
  onboardingCompleted: true,
  defaultPayoutChainId: 8453,
  defaultPayoutToken: "USDC",
  email: "raka@example.com",
  telegramHandle: "raka_dev",
  telegramChatId: "1001",
  telegramLinkToken: null,
  telegramLinkTokenExpiresAt: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
};

const BASE_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";

type Row = Record<string, unknown>;

function createFakeDb() {
  const store = {
    invoices: [] as Row[],
    milestones: [] as Row[],
    opportunities: [] as Row[],
    paymentAttempts: [] as Row[],
  };

  function tableList(table: unknown): Row[] {
    if (table === invoices) return store.invoices;
    if (table === milestones) return store.milestones;
    if (table === opportunities) return store.opportunities;
    if (table === paymentAttempts) return store.paymentAttempts;
    return [];
  }

  function matchRows(table: unknown): Row[] {
    return [...tableList(table)];
  }

  const db = {
    store,
    select: () => ({
      from: (table: unknown) => {
        const list = matchRows(table);
        const chain = {
          where: () => chain,
          orderBy: () => chain,
          limit: (n: number) => Promise.resolve(list.slice(0, n)),
          then: (resolve: (rows: Row[]) => void) => resolve(list),
        };
        return chain;
      },
    }),
    insert: (table: unknown) => ({
      values: (vals: Row | Row[]) => {
        const rows = Array.isArray(vals) ? vals : [vals];
        const inserted = rows.map((r) => ({
          ...r,
          createdAt: r.createdAt ?? new Date(),
          updatedAt: r.updatedAt ?? new Date(),
        }));
        return {
          returning: () => {
            const exec = () => {
              tableList(table).push(...inserted);
              return inserted;
            };
            return {
              __exec: exec,
              then: (resolve: (rows: Row[]) => void) => resolve(exec()),
            };
          },
        };
      },
    }),
    batch: async (queries: { __exec: () => unknown }[]) =>
      queries.map((q) => q.__exec()),
  };

  return db;
}

const mocks = vi.hoisted(() => ({
  getOrCreateAuthenticatedUser: vi.fn(),
  getOptionalUser: vi.fn(),
  verifySafeUrl: vi.fn(),
  getDb: vi.fn(),
}));

vi.mock("@/lib/auth", async () => {
  const actual = await vi.importActual<typeof import("@/lib/auth")>("@/lib/auth");
  return {
    ...actual,
    getOrCreateAuthenticatedUser: mocks.getOrCreateAuthenticatedUser,
  };
});

vi.mock("@/app/api/opportunities/_lib", async () => {
  const actual = await vi.importActual<
    typeof import("@/app/api/opportunities/_lib")
  >("@/app/api/opportunities/_lib");
  return {
    ...actual,
    getOptionalUser: mocks.getOptionalUser,
  };
});

vi.mock("@/lib/url-safety", () => ({
  verifySafeUrl: mocks.verifySafeUrl,
}));

vi.mock("@/db", () => ({
  withRlsContext: async (
    _ctx: unknown,
    cb: (tx: unknown) => Promise<unknown>
  ) => cb(mocks.getDb()),
}));

import { GET as listInvoices, POST as createInvoice } from "@/app/api/invoices/route";
import { GET as getInvoiceBySlug } from "@/app/api/invoices/[slug]/route";

describe("Invoices API (T-11)", () => {
  const prevKey = process.env.HANDOVER_ENCRYPTION_KEY;
  let fakeDb: ReturnType<typeof createFakeDb>;

  beforeEach(() => {
    resetRateLimiterForTests();
    process.env.HANDOVER_ENCRYPTION_KEY = TEST_KEY;
    fakeDb = createFakeDb();
    mocks.getDb.mockReturnValue(fakeDb);
    mocks.getOrCreateAuthenticatedUser.mockResolvedValue(USER_1);
    mocks.getOptionalUser.mockResolvedValue(null);
    mocks.verifySafeUrl.mockImplementation(async (url: string) => {
      if (url.startsWith("https://github.com/")) {
        return { safe: true, normalizedUrl: url, hostname: "github.com", scanStatus: "VERIFIED" };
      }
      return { safe: false, reason: "DOMAIN_NOT_ALLOWLISTED" };
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
    if (prevKey === undefined) delete process.env.HANDOVER_ENCRYPTION_KEY;
    else process.env.HANDOVER_ENCRYPTION_KEY = prevKey;
  });

  it("rejects non-whitelisted tokens, >5 milestones, and unsafe handover URLs", async () => {
    const badTokenReq = new Request("http://localhost/api/invoices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "INVOICE",
        paymentType: "FULL",
        title: "Design Sprint",
        recipientAddress: USER_1.walletAddress,
        targetChainId: 8453,
        targetTokenAddress: "0x0000000000000000000000000000000000000001",
        amountUnits: "100000000",
      }),
    });
    expect((await createInvoice(badTokenReq)).status).toBe(400);

    const tooManyReq = new Request("http://localhost/api/invoices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "INVOICE",
        paymentType: "MILESTONE",
        title: "Too many milestones",
        recipientAddress: USER_1.walletAddress,
        targetChainId: 8453,
        targetTokenAddress: BASE_USDC,
        milestones: Array.from({ length: 6 }, (_, i) => ({
          title: `M${i + 1}`,
          amountUnits: "10000000",
        })),
      }),
    });
    expect((await createInvoice(tooManyReq)).status).toBe(400);

    const evilUrlReq = new Request("http://localhost/api/invoices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "INVOICE",
        paymentType: "FULL",
        title: "Malicious handover",
        recipientAddress: USER_1.walletAddress,
        targetChainId: 8453,
        targetTokenAddress: BASE_USDC,
        amountUnits: "100000000",
        handoverUrl: "https://evil-site.example/malware.zip",
      }),
    });
    const evilRes = await createInvoice(evilUrlReq);
    expect(evilRes.status).toBe(400);
    expect(fakeDb.store.invoices).toHaveLength(0);
  });

  it("creates sequential milestones, encrypts handover, and never leaks ciphertext before COMPLETED", async () => {
    const req = new Request("http://localhost/api/invoices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "INVOICE",
        paymentType: "MILESTONE",
        title: "Brand System & UI Kit",
        recipientAddress: USER_1.walletAddress,
        targetChainId: 8453,
        targetTokenAddress: BASE_USDC,
        milestones: [
          {
            title: "Phase 1 Wireframes",
            amountUnits: "200000000",
            handoverUrl: "https://github.com/hira/wireframes/releases/v1",
            handoverNote: "pass: hira-m1",
          },
          {
            title: "Phase 2 Final Kit",
            amountUnits: "300000000",
            handoverUrl: "https://github.com/hira/ui-kit/releases/v2",
          },
        ],
      }),
    });

    const createRes = await createInvoice(req);
    expect(createRes.status).toBe(201);
    const createdBody = await createRes.json();

    expect(createdBody.paymentUrl).toMatch(/^\/pay\/.+/);
    expect(createdBody.invoice.totalAmountUnits).toBe("500000000");
    expect(createdBody.invoice.milestones[0].status).toBe("AWAITING_PAYMENT");
    expect(createdBody.invoice.milestones[1].status).toBe("LOCKED");
    expect(createdBody.invoice.milestones[0].hasHandover).toBe(true);
    expect(createdBody.invoice.milestones[0].handover).toBeNull();
    expect(createdBody.invoice.milestones[0]).not.toHaveProperty("handoverCiphertext");
    expect(createdBody.invoice.milestones[0]).not.toHaveProperty("handoverIv");
    expect(createdBody.invoice.milestones[0]).not.toHaveProperty("handoverAuthTag");

    // Verify encrypted at rest in DB store
    expect(fakeDb.store.milestones[0]!.handoverCiphertext).toBeTruthy();

    // Public GET before COMPLETED must keep handover null and omit ciphertext
    const slug = createdBody.invoice.slug as string;
    const publicResBefore = await getInvoiceBySlug(
      new Request(`http://localhost/api/invoices/${slug}`),
      { params: Promise.resolve({ slug }) }
    );
    expect(publicResBefore.status).toBe(200);
    const beforeJson = await publicResBefore.json();
    expect(beforeJson.milestones[0].handover).toBeNull();
    expect(JSON.stringify(beforeJson)).not.toContain("handoverCiphertext");
    expect(JSON.stringify(beforeJson)).not.toContain("hira-m1");

    // Mark milestone 1 COMPLETED -> public GET decrypts milestone 1 handover only
    fakeDb.store.milestones[0]!.status = "COMPLETED";
    fakeDb.store.milestones[0]!.unlockedAt = new Date();
    const publicResAfter = await getInvoiceBySlug(
      new Request(`http://localhost/api/invoices/${slug}`),
      { params: Promise.resolve({ slug }) }
    );
    const afterJson = await publicResAfter.json();
    expect(afterJson.milestones[0].handover).toEqual({
      url: "https://github.com/hira/wireframes/releases/v1",
      note: "pass: hira-m1",
    });
    expect(afterJson.milestones[1].handover).toBeNull();
    expect(afterJson.milestones[0]).not.toHaveProperty("handoverCiphertext");

    // GET /api/invoices aggregates BigInt stats cleanly
    const listRes = await listInvoices(new Request("http://localhost/api/invoices"));
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    expect(listJson.created).toHaveLength(1);
    expect(listJson.stats.totalSettledUnits).toBe("200000000");
    expect(listJson.stats.pendingUnits).toBe("300000000");
    expect(listJson.stats.activeCount).toBe(1);
  });

  it("F-01 / F-05 regression: isolates third-party invoices from created/pendingUnits and gates opportunity handover decryption", async () => {
    // User A creates a $500,000 invoice addressed to USER_1's wallet
    fakeDb.store.invoices.push({
      id: "inv_spam",
      slug: "spam_slug",
      creatorId: "user_attacker",
      opportunityId: "opp_bounty_1",
      mode: "INVOICE",
      paymentType: "FULL",
      title: "Unsolicited $500k Invoice",
      description: null,
      recipientAddress: USER_1.walletAddress.toLowerCase(),
      targetChainId: 8453,
      targetTokenAddress: BASE_USDC,
      targetTokenSymbol: "USDC",
      targetTokenDecimals: 6,
      totalAmountUnits: "500000000000",
      status: "AWAITING_PAYMENT",
      expiresAt: new Date(Date.now() + 86_400_000),
      createdAt: new Date(),
    });
    fakeDb.store.milestones.push({
      id: "ms_spam",
      invoiceId: "inv_spam",
      sequenceOrder: 1,
      title: "Fake Milestone",
      amountUnits: "500000000000",
      status: "AWAITING_PAYMENT",
      handoverCiphertext: null,
      handoverIv: null,
      handoverAuthTag: null,
      unlockedAt: null,
    });

    // F-05: USER_1's GET /api/invoices must NOT include it in `created` or inflate `pendingUnits`/`activeCount`
    const listRes = await listInvoices(new Request("http://localhost/api/invoices"));
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    expect(listJson.created).toHaveLength(0);
    expect(listJson.received).toHaveLength(1);
    expect(listJson.stats.pendingUnits).toBe("0");
    expect(listJson.stats.activeCount).toBe(0);

    // F-01: Opportunity-linked invoice with COMPLETED handover hides handover from unauthenticated viewers
    fakeDb.store.opportunities.push({
      id: "opp_bounty_2",
      creatorId: USER_1.id,
    });
    const createdReq = new Request("http://localhost/api/invoices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "INVOICE",
        paymentType: "FULL",
        title: "Bounty Payout",
        opportunityId: "opp_bounty_2",
        recipientAddress: "0x2222222222222222222222222222222222222222",
        targetChainId: 8453,
        targetTokenAddress: BASE_USDC,
        amountUnits: "100000000",
        handoverUrl: "https://github.com/hira/bounty-master",
        handoverNote: "secret-pass",
      }),
    });
    const createdRes = await createInvoice(createdReq);
    expect(createdRes.status).toBe(201);
    const { invoice: bountyInv } = await createdRes.json();
    const bountyMs = fakeDb.store.milestones.find(
      (m) => m.invoiceId === bountyInv.id
    )!;
    bountyMs.status = "COMPLETED";

    // Filter mock to return the bounty invoice by slug
    fakeDb.store.invoices.splice(0, 1);
    fakeDb.store.milestones.splice(0, 1);

    // Anonymous viewer -> handover is null and handoverRequiresAuth is true
    mocks.getOptionalUser.mockResolvedValueOnce(null);
    const anonRes = await getInvoiceBySlug(
      new Request(`http://localhost/api/invoices/${bountyInv.slug}`),
      { params: Promise.resolve({ slug: bountyInv.slug }) }
    );
    const anonJson = await anonRes.json();
    expect(anonJson.milestones[0].handover).toBeNull();
    expect(anonJson.milestones[0].handoverRequiresAuth).toBe(true);

    // Authorized creator -> handover decrypted
    mocks.getOptionalUser.mockResolvedValueOnce(USER_1);
    const creatorRes = await getInvoiceBySlug(
      new Request(`http://localhost/api/invoices/${bountyInv.slug}`, {
        headers: { Authorization: "Bearer creator" },
      }),
      { params: Promise.resolve({ slug: bountyInv.slug }) }
    );
    const creatorJson = await creatorRes.json();
    expect(creatorJson.milestones[0].handover).toEqual({
      url: "https://github.com/hira/bounty-master",
      note: "secret-pass",
    });
  });

  it("F-07 deep hardening: validates opportunityId existence/ownership and enforces per-user invoice creation rate limit", async () => {
    // Nonexistent opportunityId -> 404 (no FK 500)
    const missingOppRes = await createInvoice(
      new Request("http://localhost/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "INVOICE",
          paymentType: "FULL",
          title: "Missing Opportunity Invoice",
          opportunityId: "opp_missing",
          recipientAddress: USER_1.walletAddress,
          targetChainId: 8453,
          targetTokenAddress: BASE_USDC,
          amountUnits: "100000000",
        }),
      })
    );
    expect(missingOppRes.status).toBe(404);

    // Foreign opportunityId -> 403
    fakeDb.store.opportunities.push({
      id: "opp_foreign",
      creatorId: "user_someone_else",
    });
    const foreignOppRes = await createInvoice(
      new Request("http://localhost/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "INVOICE",
          paymentType: "FULL",
          title: "Foreign Opportunity Invoice",
          opportunityId: "opp_foreign",
          recipientAddress: USER_1.walletAddress,
          targetChainId: 8453,
          targetTokenAddress: BASE_USDC,
          amountUnits: "100000000",
        }),
      })
    );
    expect(foreignOppRes.status).toBe(403);

    // Per-user rate limit on POST /api/invoices (20/min -> 21st returns 429)
    resetRateLimiterForTests();
    let lastStatus = 200;
    for (let i = 0; i < 21; i += 1) {
      const res = await createInvoice(
        new Request("http://localhost/api/invoices", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ invalid: true }),
        })
      );
      lastStatus = res.status;
    }
    expect(lastStatus).toBe(429);
  });

  it("Sec 3 #1 regression: rejects cross-milestone handover ciphertext transplantation", async () => {
    resetRateLimiterForTests();
    const createRes = await createInvoice(
      new Request("http://localhost/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "INVOICE",
          paymentType: "MILESTONE",
          title: "AAD Binding Check",
          recipientAddress: USER_1.walletAddress,
          targetChainId: 8453,
          targetTokenAddress: BASE_USDC,
          milestones: [
            {
              title: "M1",
              amountUnits: "100000000",
              handoverUrl: "https://github.com/hira/secret-m1",
              handoverNote: "m1-secret",
            },
            {
              title: "M2",
              amountUnits: "100000000",
            },
          ],
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    const slug = created.invoice.slug as string;

    // Simulate DB-level ciphertext transplant from M1 into M2
    const m1 = fakeDb.store.milestones[0]!;
    const m2 = fakeDb.store.milestones[1]!;
    m1.status = "COMPLETED";
    m2.status = "COMPLETED";
    m2.handoverCiphertext = m1.handoverCiphertext;
    m2.handoverIv = m1.handoverIv;
    m2.handoverAuthTag = m1.handoverAuthTag;

    const getRes = await getInvoiceBySlug(
      new Request(`http://localhost/api/invoices/${slug}`),
      { params: Promise.resolve({ slug }) }
    );
    expect(getRes.status).toBe(200);
    const body = await getRes.json();
    // M1 decrypts with its own AAD, while transplanted M2 fails AAD auth and stays null
    expect(body.milestones[0].handover).toEqual({
      url: "https://github.com/hira/secret-m1",
      note: "m1-secret",
    });
    expect(body.milestones[1].handover).toBeNull();
  });

  it("F4 regression: excludes outgoing DIRECT_SEND and payables from Talent earnings and reports IDRX subtotals", async () => {
    const BASE_IDRX = "0x18Bc5bcC660cf2B9cE3cd51a404aFe1a0cBD3C22";
    const OTHER_WALLET = "0x3333333333333333333333333333333333333333";

    // 1. Outgoing DIRECT_SEND created by USER_1 to OTHER_WALLET ($1,000 COMPLETED)
    fakeDb.store.invoices.push({
      id: "inv_direct_out",
      slug: "direct_out_1",
      creatorId: USER_1.id,
      opportunityId: null,
      mode: "DIRECT_SEND",
      paymentType: "FULL",
      title: "Outgoing Payout",
      description: null,
      recipientAddress: OTHER_WALLET,
      targetChainId: 8453,
      targetTokenAddress: BASE_USDC,
      targetTokenSymbol: "USDC",
      targetTokenDecimals: 6,
      totalAmountUnits: "1000000000",
      status: "COMPLETED",
      expiresAt: new Date(Date.now() + 86_400_000),
      createdAt: new Date(),
    });
    fakeDb.store.milestones.push({
      id: "ms_direct_out",
      invoiceId: "inv_direct_out",
      sequenceOrder: 1,
      title: "Direct payout",
      amountUnits: "1000000000",
      status: "COMPLETED",
      handoverCiphertext: null,
      handoverIv: null,
      handoverAuthTag: null,
      unlockedAt: new Date(),
    });

    // 2. Incoming IDRX invoice created by USER_1 (15,000,000 IDRX COMPLETED + 5,000,000 IDRX AWAITING_PAYMENT)
    fakeDb.store.invoices.push({
      id: "inv_idrx_in",
      slug: "idrx_in_1",
      creatorId: USER_1.id,
      opportunityId: null,
      mode: "INVOICE",
      paymentType: "MILESTONE",
      title: "Jakarta Frontend Retainer",
      description: null,
      recipientAddress: USER_1.walletAddress,
      targetChainId: 8453,
      targetTokenAddress: BASE_IDRX,
      targetTokenSymbol: "IDRX",
      targetTokenDecimals: 2,
      totalAmountUnits: "2000000000",
      status: "IN_PROGRESS",
      expiresAt: new Date(Date.now() + 86_400_000),
      createdAt: new Date(),
    });
    fakeDb.store.milestones.push(
      {
        id: "ms_idrx_1",
        invoiceId: "inv_idrx_in",
        sequenceOrder: 1,
        title: "Sprint 1",
        amountUnits: "1500000000",
        status: "COMPLETED",
        handoverCiphertext: null,
        handoverIv: null,
        handoverAuthTag: null,
        unlockedAt: new Date(),
      },
      {
        id: "ms_idrx_2",
        invoiceId: "inv_idrx_in",
        sequenceOrder: 2,
        title: "Sprint 2",
        amountUnits: "500000000",
        status: "AWAITING_PAYMENT",
        handoverCiphertext: null,
        handoverIv: null,
        handoverAuthTag: null,
        unlockedAt: null,
      }
    );

    const listRes = await listInvoices(new Request("http://localhost/api/invoices"));
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();

    // Outgoing $1,000 DIRECT_SEND must NOT inflate Talent USD earnings
    expect(listJson.stats.totalSettledUnits).toBe("0");
    expect(listJson.stats.pendingUnits).toBe("0");
    // Incoming IDRX milestones MUST be counted cleanly in 2-decimal units
    expect(listJson.stats.totalSettledIdrxUnits).toBe("1500000000");
    expect(listJson.stats.pendingIdrxUnits).toBe("500000000");
    expect(listJson.stats.activeCount).toBe(1);
  });
});
