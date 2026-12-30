import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as dbModule from "@/db";
import * as authModule from "@/lib/auth";
import { renderReceiptPdfBuffer, type ReceiptData } from "@/lib/pdf-receipt";
import { resetRateLimiterForTests } from "@/lib/rate-limit";
import { GET as getReceipt } from "@/app/api/receipt/[attemptId]/route";
import { GET as getTransactions } from "@/app/api/transactions/route";

const SAMPLE_RECEIPT: ReceiptData = {
  attemptId: "att_1234567890abcdef",
  status: "COMPLETED",
  invoiceSlug: "inv_slug_demo_001",
  invoiceTitle: "Design System Audit",
  invoiceMode: "INVOICE",
  milestoneTitle: "Final Handover",
  milestoneOrder: 2,
  totalMilestones: 2,
  senderAddress: "0x1111111111111111111111111111111111111111",
  recipientAddress: "0x2222222222222222222222222222222222222222",
  sourceChainId: 42161,
  sourceTokenAddress: "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9",
  sourceAmountUnits: "501504514",
  targetChainId: 8453,
  targetTokenAddress: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
  targetTokenSymbol: "USDC",
  targetTokenDecimals: 6,
  targetAmountUnits: "500000000",
  minAmountOutUnits: "500000000",
  platformFeeBps: 30,
  lifiTool: "stargateV2",
  sourceTxHash:
    "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  destTxHash:
    "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  settledAt: "2026-12-23T10:30:00.000Z",
};

function createReceiptDbMock(
  attemptRows: Array<{
    attempt: Record<string, unknown>;
    milestone: Record<string, unknown>;
    invoice: Record<string, unknown>;
  }>,
  milestoneIds: Array<{ id: string }> = [{ id: "ms_1" }, { id: "ms_2" }]
) {
  let selectCall = 0;
  return {
    select: vi.fn(() => {
      selectCall += 1;
      if (selectCall === 1) {
        return {
          from: () => ({
            innerJoin: () => ({
              innerJoin: () => ({
                where: () => ({
                  limit: async () => attemptRows,
                }),
              }),
            }),
          }),
        };
      }
      return {
        from: () => ({
          where: async () => milestoneIds,
        }),
      };
    }),
  };
}

function createTransactionsDbMock(
  rows: Array<{
    attempt: Record<string, unknown>;
    milestone: Record<string, unknown>;
    invoice: Record<string, unknown>;
  }>
) {
  return {
    select: vi.fn(() => ({
      from: () => ({
        innerJoin: () => ({
          innerJoin: () => ({
            where: () => ({
              orderBy: async () => rows,
            }),
          }),
        }),
      }),
    })),
  };
}

describe("PDF Receipt & Transactions APIs (T-16)", () => {
  beforeEach(() => {
    resetRateLimiterForTests();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders a valid PDF buffer with monochrome Hira logo and receipt details", async () => {
    const buffer = await renderReceiptPdfBuffer(SAMPLE_RECEIPT);
    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(buffer.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(buffer.byteLength).toBeGreaterThan(1000);
  });

  it("F5 regression: renders 0% (Direct transfer) without fictitious fee when platformFeeBps === 0", async () => {
    const directReceipt: ReceiptData = {
      ...SAMPLE_RECEIPT,
      sourceChainId: 8453,
      sourceTokenAddress: SAMPLE_RECEIPT.targetTokenAddress,
      sourceAmountUnits: SAMPLE_RECEIPT.targetAmountUnits,
      platformFeeBps: 0,
      lifiTool: "direct",
      destTxHash: SAMPLE_RECEIPT.sourceTxHash,
    };
    const { HiraReceiptDocument } = await import("@/lib/pdf-receipt");
    const docTree = JSON.stringify(HiraReceiptDocument({ data: directReceipt }));
    expect(docTree).toContain("0% (Direct transfer)");
    expect(docTree).not.toContain("0.30%");

    const buffer = await renderReceiptPdfBuffer(directReceipt);
    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(buffer.subarray(0, 5).toString("ascii")).toBe("%PDF-");
  });

  it("GET /api/receipt/[attemptId] requires ?slug=, returns 404 when missing, and enforces rate limiting (F-06)", async () => {
    // Missing ?slug= must fail closed with 400
    const missingSlugRes = await getReceipt(
      new Request("http://localhost/api/receipt/missing"),
      { params: Promise.resolve({ attemptId: "missing" }) }
    );
    expect(missingSlugRes.status).toBe(400);

    vi.spyOn(dbModule, "withRlsContext").mockImplementation(async (_ctx, cb) =>
      cb(createReceiptDbMock([]) as unknown as dbModule.RlsDb)
    );

    const res = await getReceipt(
      new Request("http://localhost/api/receipt/missing?slug=some-slug"),
      { params: Promise.resolve({ attemptId: "missing" }) }
    );
    expect(res.status).toBe(404);

    // Rate limit per attemptId triggers 429 after 10 requests
    for (let i = 0; i < 9; i++) {
      await getReceipt(
        new Request("http://localhost/api/receipt/missing?slug=some-slug", {
          headers: { "x-forwarded-for": `198.51.100.${i + 10}` },
        }),
        { params: Promise.resolve({ attemptId: "missing" }) }
      );
    }
    const limited = await getReceipt(
      new Request("http://localhost/api/receipt/missing?slug=some-slug", {
        headers: { "x-forwarded-for": "198.51.100.99" },
      }),
      { params: Promise.resolve({ attemptId: "missing" }) }
    );
    expect(limited.status).toBe(429);
  });

  it("GET /api/receipt/[attemptId] returns 409 when status is not COMPLETED", async () => {
    vi.spyOn(dbModule, "withRlsContext").mockImplementation(async (_ctx, cb) =>
      cb(
        createReceiptDbMock([
          {
            attempt: {
              id: "att_pending",
              status: "BRIDGING",
            },
            milestone: { id: "ms_1" },
            invoice: { id: "inv_1", slug: "inv_slug_pending" },
          },
        ]) as unknown as dbModule.RlsDb
      )
    );

    const res = await getReceipt(
      new Request("http://localhost/api/receipt/att_pending?slug=inv_slug_pending"),
      { params: Promise.resolve({ attemptId: "att_pending" }) }
    );
    expect(res.status).toBe(409);
  });

  it("GET /api/receipt/[attemptId] streams PDF when status === COMPLETED with matching ?slug=", async () => {
    const now = new Date("2026-12-23T10:30:00.000Z");
    vi.spyOn(dbModule, "withRlsContext").mockImplementation(async (_ctx, cb) =>
      cb(
        createReceiptDbMock([
          {
            attempt: {
              id: SAMPLE_RECEIPT.attemptId,
              status: "COMPLETED",
              senderAddress: SAMPLE_RECEIPT.senderAddress,
              sourceChainId: SAMPLE_RECEIPT.sourceChainId,
              sourceTokenAddress: SAMPLE_RECEIPT.sourceTokenAddress,
              sourceAmountUnits: SAMPLE_RECEIPT.sourceAmountUnits,
              minAmountOutUnits: SAMPLE_RECEIPT.minAmountOutUnits,
              platformFeeBps: SAMPLE_RECEIPT.platformFeeBps,
              lifiTool: SAMPLE_RECEIPT.lifiTool,
              sourceTxHash: SAMPLE_RECEIPT.sourceTxHash,
              destTxHash: SAMPLE_RECEIPT.destTxHash,
              updatedAt: now,
            },
            milestone: {
              id: "ms_2",
              title: SAMPLE_RECEIPT.milestoneTitle,
              sequenceOrder: 2,
              amountUnits: SAMPLE_RECEIPT.targetAmountUnits,
              unlockedAt: now,
            },
            invoice: {
              id: "inv_1",
              slug: SAMPLE_RECEIPT.invoiceSlug,
              title: SAMPLE_RECEIPT.invoiceTitle,
              mode: "INVOICE",
              recipientAddress: SAMPLE_RECEIPT.recipientAddress,
              targetChainId: SAMPLE_RECEIPT.targetChainId,
              targetTokenAddress: SAMPLE_RECEIPT.targetTokenAddress,
              targetTokenSymbol: SAMPLE_RECEIPT.targetTokenSymbol,
              targetTokenDecimals: SAMPLE_RECEIPT.targetTokenDecimals,
            },
          },
        ]) as unknown as dbModule.RlsDb
      )
    );

    const res = await getReceipt(
      new Request(
        `http://localhost/api/receipt/${SAMPLE_RECEIPT.attemptId}?slug=${SAMPLE_RECEIPT.invoiceSlug}`
      ),
      { params: Promise.resolve({ attemptId: SAMPLE_RECEIPT.attemptId }) }
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("content-disposition")).toContain(
      `hira-receipt-${SAMPLE_RECEIPT.attemptId}.pdf`
    );

    const bytes = Buffer.from(await res.arrayBuffer());
    expect(bytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    // Mismatched ?slug= must fail with 404 (OFF-06)
    vi.spyOn(dbModule, "withRlsContext").mockImplementation(async (_ctx, cb) =>
      cb(
        createReceiptDbMock([
          {
            attempt: {
              id: SAMPLE_RECEIPT.attemptId,
              status: "COMPLETED",
              senderAddress: SAMPLE_RECEIPT.senderAddress,
              sourceChainId: SAMPLE_RECEIPT.sourceChainId,
              sourceTokenAddress: SAMPLE_RECEIPT.sourceTokenAddress,
              sourceAmountUnits: SAMPLE_RECEIPT.sourceAmountUnits,
              minAmountOutUnits: SAMPLE_RECEIPT.minAmountOutUnits,
              platformFeeBps: SAMPLE_RECEIPT.platformFeeBps,
              lifiTool: SAMPLE_RECEIPT.lifiTool,
              sourceTxHash: SAMPLE_RECEIPT.sourceTxHash,
              destTxHash: SAMPLE_RECEIPT.destTxHash,
              updatedAt: now,
            },
            milestone: {
              id: "ms_2",
              title: SAMPLE_RECEIPT.milestoneTitle,
              sequenceOrder: 2,
              amountUnits: SAMPLE_RECEIPT.targetAmountUnits,
              unlockedAt: now,
            },
            invoice: {
              id: "inv_1",
              slug: SAMPLE_RECEIPT.invoiceSlug,
              title: SAMPLE_RECEIPT.invoiceTitle,
              mode: "INVOICE",
              recipientAddress: SAMPLE_RECEIPT.recipientAddress,
              targetChainId: SAMPLE_RECEIPT.targetChainId,
              targetTokenAddress: SAMPLE_RECEIPT.targetTokenAddress,
              targetTokenSymbol: SAMPLE_RECEIPT.targetTokenSymbol,
              targetTokenDecimals: SAMPLE_RECEIPT.targetTokenDecimals,
            },
          },
        ]) as unknown as dbModule.RlsDb
      )
    );
    const mismatchRes = await getReceipt(
      new Request(`http://localhost/api/receipt/${SAMPLE_RECEIPT.attemptId}?slug=wrong-slug`),
      { params: Promise.resolve({ attemptId: SAMPLE_RECEIPT.attemptId }) }
    );
    expect(mismatchRes.status).toBe(404);
  });

  it("GET /api/transactions returns 401 when unauthenticated and sanitized rows when authenticated", async () => {
    vi.spyOn(authModule, "getOrCreateAuthenticatedUser").mockRejectedValueOnce(
      new authModule.AuthError("Missing authentication token.", 401)
    );

    const res401 = await getTransactions(
      new Request("http://localhost/api/transactions")
    );
    expect(res401.status).toBe(401);

    vi.spyOn(authModule, "getOrCreateAuthenticatedUser").mockResolvedValueOnce({
      id: "user_1",
      privyUserId: "privy_1",
      walletAddress: SAMPLE_RECEIPT.senderAddress,
      displayName: "Nadia",
      defaultMode: "COMPANY",
      onboardingCompleted: true,
      defaultPayoutChainId: 8453,
      defaultPayoutToken: "USDC",
      email: null,
      telegramHandle: null,
      telegramChatId: null,
      telegramLinkToken: null,
      telegramLinkTokenExpiresAt: null,
      createdAt: new Date("2026-12-23T09:00:00.000Z"),
    });

    const createdAt = new Date("2026-12-23T10:00:00.000Z");
    const updatedAt = new Date("2026-12-23T10:05:00.000Z");
    vi.spyOn(dbModule, "withRlsContext").mockImplementation(async (_ctx, cb) =>
      cb(
        createTransactionsDbMock([
          {
            attempt: {
              id: SAMPLE_RECEIPT.attemptId,
              senderAddress: SAMPLE_RECEIPT.senderAddress,
              sourceChainId: SAMPLE_RECEIPT.sourceChainId,
              sourceTokenAddress: SAMPLE_RECEIPT.sourceTokenAddress,
              sourceAmountUnits: SAMPLE_RECEIPT.sourceAmountUnits,
              minAmountOutUnits: SAMPLE_RECEIPT.minAmountOutUnits,
              platformFeeBps: 30,
              lifiTool: "stargateV2",
              sourceTxHash: SAMPLE_RECEIPT.sourceTxHash,
              destTxHash: SAMPLE_RECEIPT.destTxHash,
              status: "COMPLETED",
              failureReason: null,
              createdAt,
              updatedAt,
            },
            milestone: {
              id: "ms_2",
              title: "Final Handover",
              sequenceOrder: 2,
              amountUnits: "500000000",
              status: "COMPLETED",
              unlockedAt: updatedAt,
            },
            invoice: {
              id: "inv_1",
              slug: SAMPLE_RECEIPT.invoiceSlug,
              title: SAMPLE_RECEIPT.invoiceTitle,
              mode: "INVOICE",
              paymentType: "MILESTONE",
              creatorId: "user_other",
              recipientAddress: SAMPLE_RECEIPT.recipientAddress,
              targetChainId: 8453,
              targetTokenAddress: SAMPLE_RECEIPT.targetTokenAddress,
              targetTokenSymbol: "USDC",
              targetTokenDecimals: 6,
            },
          },
        ]) as unknown as dbModule.RlsDb
      )
    );

    const res200 = await getTransactions(
      new Request("http://localhost/api/transactions")
    );
    expect(res200.status).toBe(200);
    const body = (await res200.json()) as {
      transactions: Array<Record<string, unknown>>;
    };
    expect(body.transactions).toHaveLength(1);
    expect(body.transactions[0]).toMatchObject({
      id: SAMPLE_RECEIPT.attemptId,
      direction: "SENT",
      status: "COMPLETED",
      sourceTokenSymbol: "USDT",
      sourceExplorerUrl: `https://arbiscan.io/tx/${SAMPLE_RECEIPT.sourceTxHash}`,
      destExplorerUrl: `https://basescan.org/tx/${SAMPLE_RECEIPT.destTxHash}`,
    });
    expect(JSON.stringify(body)).not.toContain("handoverCiphertext");
  });
});
