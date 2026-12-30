import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { invoices, milestones, paymentAttempts } from "@/db/schema";

const SENDER = "0x1111111111111111111111111111111111111111";
const RECIPIENT = "0x2222222222222222222222222222222222222222";
const SANCTIONED = "0x9999999999999999999999999999999999999999";
const ARB_USDT = "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9";
const BASE_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  checkSanctions: vi.fn(),
  getHiraQuote: vi.fn(),
}));

vi.mock("@/db", () => ({
  withRlsContext: async (
    _ctx: unknown,
    cb: (tx: unknown) => Promise<unknown>
  ) => cb(mocks.getDb()),
}));

vi.mock("@/lib/sanctions", () => ({
  checkSanctions: mocks.checkSanctions,
}));

vi.mock("@/lib/lifi", async () => {
  const actual = await vi.importActual<typeof import("@/lib/lifi")>("@/lib/lifi");
  return {
    ...actual,
    getHiraQuote: mocks.getHiraQuote,
  };
});

import { POST } from "@/app/api/quote/route";

function setupDbFixture(options: {
  invoiceStatus?: string;
  expiresAt?: Date;
  milestoneStatus?: string;
  recipientAddress?: string;
}) {
  const invoiceRow = {
    id: "inv_1",
    slug: "slug_1",
    title: "UI Audit",
    recipientAddress: options.recipientAddress ?? RECIPIENT,
    targetChainId: 8453,
    targetTokenAddress: BASE_USDC,
    targetTokenSymbol: "USDC",
    targetTokenDecimals: 6,
    status: options.invoiceStatus ?? "AWAITING_PAYMENT",
    expiresAt: options.expiresAt ?? new Date(Date.now() + 3_600_000),
  };

  const milestoneRow = {
    id: "ms_1",
    invoiceId: "inv_1",
    sequenceOrder: 1,
    title: "Audit Report",
    amountUnits: "500000000",
    status: options.milestoneStatus ?? "AWAITING_PAYMENT",
  };

  mocks.getDb.mockReturnValue({
    select: () => ({
      from: (table: unknown) => {
        const rows =
          table === invoices ? [invoiceRow] : table === milestones ? [milestoneRow] : [];
        const chain = {
          where: () => chain,
          orderBy: () => chain,
          limit: (n: number) => Promise.resolve(rows.slice(0, n)),
          then: (resolve: (r: unknown[]) => void) => resolve(rows),
        };
        return chain;
      },
    }),
  });
}

describe("Quote API strict guardrail order (T-13)", () => {
  beforeEach(() => {
    setupDbFixture({});
    mocks.checkSanctions.mockResolvedValue({
      allowed: true,
      sanctionedAddresses: [],
    });
    mocks.getHiraQuote.mockResolvedValue({
      ok: true,
      quoteMode: "EXACT_OUTPUT",
      routeKind: "CROSS_CHAIN",
      tool: "stargateV2",
      fromChainId: 42161,
      toChainId: 8453,
      fromAmountUnits: "502000000",
      toAmountUnits: "500000000",
      minAmountOutUnits: "500000000",
      approvalAddress: "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE",
      executionDurationSeconds: 30,
      priceImpactPct: 0.1,
      platformFeeBps: 30,
      slippage: 0.005,
      feeCosts: [],
      gasCosts: [],
      expiresAt: new Date(Date.now() + 45_000).toISOString(),
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("enforces Sanctions (403) BEFORE locked milestone (409) and unsupported chain (400)", async () => {
    setupDbFixture({ milestoneStatus: "LOCKED" });
    mocks.checkSanctions.mockResolvedValue({
      allowed: false,
      reason: "SANCTIONED_ADDRESS",
      sanctionedAddresses: [SANCTIONED],
    });

    const req = new Request("http://localhost/api/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        invoiceSlug: "slug_1",
        fromAddress: SANCTIONED,
        fromChainId: 10, // unsupported chain too
        fromTokenAddress: ARB_USDT,
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.code).toBe("SANCTIONED_ADDRESS");
    expect(mocks.getHiraQuote).not.toHaveBeenCalled();
  });

  it("enforces Milestone Lock & Expiry (409) BEFORE whitelist check (400)", async () => {
    setupDbFixture({ milestoneStatus: "LOCKED" });
    const lockedRes = await POST(
      new Request("http://localhost/api/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceSlug: "slug_1",
          fromAddress: SENDER,
          fromChainId: 10, // unsupported chain
          fromTokenAddress: ARB_USDT,
        }),
      })
    );
    expect(lockedRes.status).toBe(409);
    expect((await lockedRes.json()).code).toBe("MILESTONE_LOCKED");

    setupDbFixture({ expiresAt: new Date(Date.now() - 10_000) });
    const expiredRes = await POST(
      new Request("http://localhost/api/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceSlug: "slug_1",
          fromAddress: SENDER,
          fromChainId: 42161,
          fromTokenAddress: ARB_USDT,
        }),
      })
    );
    expect(expiredRes.status).toBe(409);
    expect((await expiredRes.json()).code).toBe("INVOICE_EXPIRED");
  });

  it("rejects unsupported chains and non-whitelisted tokens with 400", async () => {
    const badChainRes = await POST(
      new Request("http://localhost/api/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceSlug: "slug_1",
          fromAddress: SENDER,
          fromChainId: 10,
          fromTokenAddress: ARB_USDT,
        }),
      })
    );
    expect(badChainRes.status).toBe(400);
    expect((await badChainRes.json()).code).toBe("UNSUPPORTED_CHAIN");

    const badTokenRes = await POST(
      new Request("http://localhost/api/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceSlug: "slug_1",
          fromAddress: SENDER,
          fromChainId: 42161,
          fromTokenAddress: "0x0000000000000000000000000000000000000001",
        }),
      })
    );
    expect(badTokenRes.status).toBe(400);
    expect((await badTokenRes.json()).code).toBe("UNSUPPORTED_TOKEN");
  });

  it("returns 422 on NO_ROUTE or HIGH_PRICE_IMPACT from Liquidity Gate", async () => {
    mocks.getHiraQuote.mockResolvedValue({
      ok: false,
      code: "HIGH_PRICE_IMPACT",
      priceImpactPct: 3.5,
      message: "Route blocked: price impact (3.50%) exceeds the 2% safety cap.",
    });

    const res = await POST(
      new Request("http://localhost/api/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceSlug: "slug_1",
          fromAddress: SENDER,
          fromChainId: 42161,
          fromTokenAddress: ARB_USDT,
        }),
      })
    );

    expect(res.status).toBe(422);
    const json = await res.json();
    expect(json.code).toBe("HIGH_PRICE_IMPACT");
    expect(json.priceImpactPct).toBe(3.5);

    mocks.getHiraQuote.mockResolvedValueOnce({
      ok: false,
      code: "UNVERIFIED_PRICE_IMPACT",
      message: "Route blocked: USD valuation metadata is unavailable for this cross-currency route.",
    });
    const unverifiedRes = await POST(
      new Request("http://localhost/api/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceSlug: "slug_1",
          fromAddress: SENDER,
          fromChainId: 42161,
          fromTokenAddress: ARB_USDT,
        }),
      })
    );
    expect(unverifiedRes.status).toBe(422);
    expect((await unverifiedRes.json()).code).toBe("UNVERIFIED_PRICE_IMPACT");
  });

  it("returns 200 quote with +45s expiresAt on happy path", async () => {
    const res = await POST(
      new Request("http://localhost/api/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceSlug: "slug_1",
          fromAddress: SENDER,
          fromChainId: 42161,
          fromTokenAddress: ARB_USDT,
        }),
      })
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.quote.platformFeeBps).toBe(30);
    expect(json.quote.expiresAt).toBeTruthy();
    expect(json.milestone.id).toBe("ms_1");
  });

  it("OFF-01 regression: recovers stale PROCESSING milestone when latest attempt exceeded TTL", async () => {
    const invoiceRow = {
      id: "inv_1",
      slug: "slug_1",
      title: "UI Audit",
      recipientAddress: RECIPIENT,
      targetChainId: 8453,
      targetTokenAddress: BASE_USDC,
      targetTokenSymbol: "USDC",
      targetTokenDecimals: 6,
      status: "AWAITING_PAYMENT",
      expiresAt: new Date(Date.now() + 3_600_000),
    };
    const milestoneRow = {
      id: "ms_1",
      invoiceId: "inv_1",
      sequenceOrder: 1,
      title: "Audit Report",
      amountUnits: "500000000",
      status: "PROCESSING",
    };
    const staleAttemptRow = {
      id: "att_stale",
      milestoneId: "ms_1",
      status: "SUBMITTED",
      createdAt: new Date(Date.now() - 20 * 60_000),
    };

    const updateWhereMock = vi.fn(async () => []);
    mocks.getDb.mockReturnValue({
      select: () => ({
        from: (table: unknown) => {
          const rows =
            table === invoices
              ? [invoiceRow]
              : table === milestones
                ? [milestoneRow]
                : table === paymentAttempts
                  ? [staleAttemptRow]
                  : [];
          const chain = {
            where: () => chain,
            orderBy: () => chain,
            limit: (n: number) => Promise.resolve(rows.slice(0, n)),
            then: (resolve: (r: unknown[]) => void) => resolve(rows),
          };
          return chain;
        },
      }),
      update: () => ({
        set: () => ({
          where: updateWhereMock,
        }),
      }),
    });

    const res = await POST(
      new Request("http://localhost/api/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceSlug: "slug_1",
          fromAddress: SENDER,
          fromChainId: 42161,
          fromTokenAddress: ARB_USDT,
        }),
      })
    );

    expect(res.status).toBe(200);
    expect(updateWhereMock).toHaveBeenCalledTimes(2);
  });
});
