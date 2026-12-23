import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { invoices, milestones, paymentAttempts } from "@/db/schema";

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
    paymentAttempts: [] as Row[],
  };

  function tableList(table: unknown): Row[] {
    if (table === invoices) return store.invoices;
    if (table === milestones) return store.milestones;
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
          returning: () => ({
            __exec: () => {
              tableList(table).push(...inserted);
              return inserted;
            },
          }),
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

vi.mock("@/lib/url-safety", () => ({
  verifySafeUrl: mocks.verifySafeUrl,
}));

vi.mock("@/db", () => ({
  getDb: mocks.getDb,
}));

import { GET as listInvoices, POST as createInvoice } from "@/app/api/invoices/route";
import { GET as getInvoiceBySlug } from "@/app/api/invoices/[slug]/route";

describe("Invoices API (T-11)", () => {
  const prevKey = process.env.HANDOVER_ENCRYPTION_KEY;
  let fakeDb: ReturnType<typeof createFakeDb>;

  beforeEach(() => {
    process.env.HANDOVER_ENCRYPTION_KEY = TEST_KEY;
    fakeDb = createFakeDb();
    mocks.getDb.mockReturnValue(fakeDb);
    mocks.getOrCreateAuthenticatedUser.mockResolvedValue(USER_1);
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
});
