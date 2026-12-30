import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encodeAbiParameters, encodeEventTopics, erc20Abi, type Log } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  invoices,
  milestones,
  paymentAttempts,
  submissions,
  users,
} from "@/db/schema";
import { buildMilestoneHandoverAad, encryptHandover } from "@/lib/crypto";
import { buildPaymentTrackingMessage } from "@/lib/payment-verification";
import { resetRateLimiterForTests } from "@/lib/rate-limit";

const TEST_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const SENDER_ACCOUNT = privateKeyToAccount(
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"
);
const SENDER = SENDER_ACCOUNT.address;
const RECIPIENT = "0x2222222222222222222222222222222222222222";
const ATTACKER = "0x9999999999999999999999999999999999999999";
const LIFI_ROUTER = "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE";
const ARB_USDT = "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9";
const BASE_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const TX_HASH = `0x${"a".repeat(64)}`;
const DEST_TX_B = `0x${"b".repeat(64)}`;
const DEST_TX_C = `0x${"c".repeat(64)}`;

async function signTrackProof(milestoneId: string, sourceTxHash: string) {
  return SENDER_ACCOUNT.signMessage({
    message: buildPaymentTrackingMessage(milestoneId, sourceTxHash),
  });
}

function makeTransferLog(
  tokenAddress: string,
  from: `0x${string}`,
  to: `0x${string}`,
  value: bigint
): Log {
  const topics = encodeEventTopics({
    abi: erc20Abi,
    eventName: "Transfer",
    args: { from, to },
  });
  const data = encodeAbiParameters([{ type: "uint256" }], [value]);
  return {
    address: tokenAddress as `0x${string}`,
    blockHash: `0x${"1".repeat(64)}`,
    blockNumber: 100n,
    data,
    logIndex: 0,
    removed: false,
    topics: topics as [`0x${string}`, ...`0x${string}`[]],
    transactionHash: TX_HASH as `0x${string}`,
    transactionIndex: 0,
  };
}

type Row = Record<string, unknown>;

function createStatefulFakeDb(options: { twoMilestones?: boolean } = {}) {
  const encrypted = encryptHandover(
    JSON.stringify({
      url: "https://github.com/hira/deliverable",
      note: "unlock-123",
    }),
    { keyHex: TEST_KEY, aad: buildMilestoneHandoverAad("ms_1") }
  );

  const store = {
    users: [
      {
        id: "user_creator",
        telegramChatId: "998877",
      },
    ] as Row[],
    invoices: [
      {
        id: "inv_1",
        slug: "inv_slug_1",
        creatorId: "user_creator",
        opportunityId: "opp_1",
        mode: "INVOICE",
        paymentType: options.twoMilestones ? "MILESTONE" : "FULL",
        title: "Design System",
        recipientAddress: RECIPIENT,
        targetChainId: 8453,
        targetTokenAddress: BASE_USDC,
        targetTokenSymbol: "USDC",
        targetTokenDecimals: 6,
        totalAmountUnits: options.twoMilestones ? "500000000" : "200000000",
        status: "AWAITING_PAYMENT",
        createdAt: new Date(Date.now() - 60_000),
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    ] as Row[],
    milestones: [
      {
        id: "ms_1",
        invoiceId: "inv_1",
        sequenceOrder: 1,
        title: "Milestone 1",
        amountUnits: "200000000",
        status: "AWAITING_PAYMENT",
        handoverCiphertext: encrypted.ciphertext,
        handoverIv: encrypted.iv,
        handoverAuthTag: encrypted.authTag,
        unlockedAt: null,
      },
      ...(options.twoMilestones
        ? [
            {
              id: "ms_2",
              invoiceId: "inv_1",
              sequenceOrder: 2,
              title: "Milestone 2",
              amountUnits: "300000000",
              status: "LOCKED",
              handoverCiphertext: null,
              handoverIv: null,
              handoverAuthTag: null,
              unlockedAt: null,
            },
          ]
        : []),
    ] as Row[],
    paymentAttempts: [] as Row[],
    submissions: [
      {
        id: "sub_1",
        opportunityId: "opp_1",
        invoiceId: "inv_1",
        status: "WINNER_SELECTED",
      },
    ] as Row[],
  };

  function getList(table: unknown): Row[] {
    if (table === users) return store.users;
    if (table === invoices) return store.invoices;
    if (table === milestones) return store.milestones;
    if (table === paymentAttempts) return store.paymentAttempts;
    if (table === submissions) return store.submissions;
    return [];
  }

  let selectCall = 0;

  // Lightweight query tracker matching the exact lookups made in track & status routes.
  const db = {
    store,
    select: () => ({
      from: (table: unknown) => {
        const list = getList(table);
        let limitN: number | undefined;
        let resolved = [...list];

        // Distinguish sequential queries in status route cleanly via simple heuristics.
        if (table === milestones) {
          const callIndex = selectCall++;
          // When called for single milestone by id vs all invoice milestones
          if (callIndex % 3 === 1) {
            resolved = list.slice(0, 1);
          }
        } else {
          selectCall++;
        }

        const chain = {
          where: () => chain,
          orderBy: () => chain,
          limit: (n: number) => {
            limitN = n;
            return Promise.resolve(resolved.slice(0, n));
          },
          then: (resolve: (rows: Row[]) => void) =>
            resolve(limitN !== undefined ? resolved.slice(0, limitN) : resolved),
        };
        return chain;
      },
    }),
    insert: (table: unknown) => ({
      values: (vals: Row) => ({
        onConflictDoNothing: () => ({
          returning: () => {
            const exec = () => {
              const list = getList(table);
              if (
                table === paymentAttempts &&
                list.some((r) => r.sourceTxHash === vals.sourceTxHash)
              ) {
                return [];
              }
              const row = {
                ...vals,
                createdAt: new Date(),
                updatedAt: new Date(),
              };
              list.push(row);
              return [row];
            };
            return {
              __exec: exec,
              then: (resolve: (rows: Row[]) => void) => resolve(exec()),
            };
          },
        }),
      }),
    }),
    update: (table: unknown) => ({
      set: (patch: Row) => ({
        where: () => {
          const exec = () => {
            const list = getList(table);
            if (table === paymentAttempts) {
              const target = list.find((r) => r.status !== "COMPLETED");
              if (!target) return [];
              Object.assign(target, patch);
              return [{ ...target }];
            }
            if (table === milestones) {
              if (patch.status === "PROCESSING") {
                const target = list.find(
                  (r) => r.status === "AWAITING_PAYMENT" || r.status === "FAILED"
                );
                if (!target) return [];
                Object.assign(target, patch);
                return [{ ...target }];
              }
              if (patch.status === "AWAITING_PAYMENT") {
                const target =
                  list.find((r) => r.status === "PROCESSING") ??
                  list.find((r) => r.status === "LOCKED");
                if (!target) return [];
                Object.assign(target, patch);
                return [{ ...target }];
              }
              const target = list.find((r) => r.status !== "COMPLETED");
              if (!target) return [];
              Object.assign(target, patch);
              return [{ ...target }];
            }
            if (table === invoices) {
              const target = list.find((r) => r.status !== "COMPLETED");
              if (!target) return [];
              Object.assign(target, patch);
              return [{ ...target }];
            }
            if (table === submissions) {
              const target = list.find((r) => r.status !== "PAID");
              if (!target) return [];
              Object.assign(target, patch);
              return [{ ...target }];
            }
            return [];
          };

          return {
            returning: () => ({
              __exec: exec,
              then: (resolve: (rows: Row[]) => void) => resolve(exec()),
            }),
          };
        },
      }),
    }),
    batch: async (queries: { __exec: () => unknown }[]) =>
      queries.map((q) => q.__exec()),
  };

  return db;
}

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  getTransferStatus: vi.fn(),
  sendTelegramMessage: vi.fn(),
  getPublicClient: vi.fn(),
  getOptionalUser: vi.fn(),
}));

vi.mock("@/db", () => ({
  withRlsContext: async (
    _ctx: unknown,
    cb: (tx: unknown) => Promise<unknown>
  ) => {
    const db = mocks.getDb();
    const store = db?.store;
    const snapshot = store
      ? {
          users: store.users.map((r: Row) => ({ ...r })),
          invoices: store.invoices.map((r: Row) => ({ ...r })),
          milestones: store.milestones.map((r: Row) => ({ ...r })),
          paymentAttempts: store.paymentAttempts.map((r: Row) => ({ ...r })),
          submissions: store.submissions.map((r: Row) => ({ ...r })),
        }
      : null;
    try {
      return await cb(db);
    } catch (err) {
      if (store && snapshot) {
        store.users.splice(0, store.users.length, ...snapshot.users);
        store.invoices.splice(0, store.invoices.length, ...snapshot.invoices);
        store.milestones.splice(0, store.milestones.length, ...snapshot.milestones);
        store.paymentAttempts.splice(
          0,
          store.paymentAttempts.length,
          ...snapshot.paymentAttempts
        );
        store.submissions.splice(
          0,
          store.submissions.length,
          ...snapshot.submissions
        );
      }
      throw err;
    }
  },
  getInvoiceCreatorTelegramChatIdRls: async (
    tx: { store?: { users?: Row[]; invoices?: Row[] } },
    invoiceId: string
  ) => {
    const inv = tx?.store?.invoices?.find((i) => i.id === invoiceId);
    const creator = inv
      ? tx?.store?.users?.find((u) => u.id === inv.creatorId)
      : tx?.store?.users?.[0];
    return (creator?.telegramChatId as string | null) ?? null;
  },
}));

vi.mock("@/lib/rpc", () => ({
  getPublicClient: mocks.getPublicClient,
}));

vi.mock("@/app/api/opportunities/_lib", async () => {
  const actual = await vi.importActual<
    typeof import("@/app/api/opportunities/_lib")
  >("@/app/api/opportunities/_lib");
  return {
    ...actual,
    getOptionalUser: mocks.getOptionalUser,
  };
});

vi.mock("@/lib/lifi", async () => {
  const actual = await vi.importActual<typeof import("@/lib/lifi")>("@/lib/lifi");
  return {
    ...actual,
    getTransferStatus: mocks.getTransferStatus,
  };
});

vi.mock("@/lib/telegram", async () => {
  const actual = await vi.importActual<typeof import("@/lib/telegram")>(
    "@/lib/telegram"
  );
  return {
    ...actual,
    sendTelegramMessage: mocks.sendTelegramMessage,
  };
});

import { POST as trackPayment } from "@/app/api/payments/track/route";
import { GET as getPaymentStatus } from "@/app/api/payments/[attemptId]/status/route";

describe("Payments tracking & idempotent settlement (T-14)", () => {
  const prevKey = process.env.HANDOVER_ENCRYPTION_KEY;

  beforeEach(() => {
    resetRateLimiterForTests();
    process.env.HANDOVER_ENCRYPTION_KEY = TEST_KEY;
    mocks.sendTelegramMessage.mockResolvedValue({ ok: true });
    mocks.getOptionalUser.mockResolvedValue(null);
    mocks.getPublicClient.mockImplementation((chainId: number) => ({
      getTransactionReceipt: async () => ({
        status: "success",
        from: chainId === 42161 ? SENDER : LIFI_ROUTER,
        to: LIFI_ROUTER,
        blockNumber: 100n,
        logs:
          chainId === 42161
            ? [makeTransferLog(ARB_USDT, SENDER, LIFI_ROUTER, 201_000_000n)]
            : [makeTransferLog(BASE_USDC, LIFI_ROUTER, RECIPIENT, 200_000_000n)],
      }),
      getBlock: async () => ({
        timestamp: BigInt(Math.floor(Date.now() / 1000)),
      }),
    }));
  });

  afterEach(() => {
    vi.clearAllMocks();
    if (prevKey === undefined) delete process.env.HANDOVER_ENCRYPTION_KEY;
    else process.env.HANDOVER_ENCRYPTION_KEY = prevKey;
  });

  it("tracks sourceTxHash idempotently with EIP-191 proof and marks milestone PROCESSING", async () => {
    const fakeDb = createStatefulFakeDb({ twoMilestones: true });
    mocks.getDb.mockReturnValue(fakeDb);

    const senderSignature = await signTrackProof("ms_1", TX_HASH);
    const payload = {
      milestoneId: "ms_1",
      invoiceSlug: "inv_slug_1",
      senderAddress: SENDER,
      senderSignature,
      sourceChainId: 42161,
      sourceTokenAddress: ARB_USDT,
      sourceAmountUnits: "201000000",
      minAmountOutUnits: "200000000",
      lifiTool: "stargateV2",
      sourceTxHash: TX_HASH,
    };

    const first = await trackPayment(
      new Request("http://localhost/api/payments/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
    );
    expect(first.status).toBe(201);
    const firstJson = await first.json();
    expect(firstJson.idempotent).toBe(false);
    expect(fakeDb.store.milestones[0]!.status).toBe("PROCESSING");

    const second = await trackPayment(
      new Request("http://localhost/api/payments/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
    );
    expect(second.status).toBe(200);
    const secondJson = await second.json();
    expect(secondJson.idempotent).toBe(true);
    expect(fakeDb.store.paymentAttempts).toHaveLength(1);
  });

  it("advances sequential milestone 1 -> 2, unlocks handover for authorized participant, and sends Telegram once on parallel polls", async () => {
    const fakeDb = createStatefulFakeDb({ twoMilestones: true });
    fakeDb.store.paymentAttempts.push({
      id: "att_1",
      milestoneId: "ms_1",
      senderAddress: SENDER,
      sourceChainId: 42161,
      sourceTokenAddress: ARB_USDT,
      sourceAmountUnits: "201000000",
      minAmountOutUnits: "200000000",
      platformFeeBps: 30,
      lifiTool: "stargateV2",
      sourceTxHash: TX_HASH,
      destTxHash: null,
      status: "BRIDGING",
      failureReason: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    fakeDb.store.milestones[0]!.status = "PROCESSING";
    mocks.getDb.mockReturnValue(fakeDb);
    mocks.getOptionalUser.mockResolvedValue({
      id: "user_creator",
      walletAddress: SENDER,
    });

    mocks.getTransferStatus.mockResolvedValue({
      status: "COMPLETED",
      destTxHash: DEST_TX_B,
      sending: {
        chainId: 42161,
        tokenAddress: ARB_USDT,
        address: SENDER,
        amount: "201000000",
      },
      receiving: {
        chainId: 8453,
        txHash: DEST_TX_B,
        tokenAddress: BASE_USDC,
        address: RECIPIENT,
        amount: "200000000",
      },
    });

    const [resA, resB] = await Promise.all([
      getPaymentStatus(
        new Request("http://localhost/api/payments/att_1/status?slug=inv_slug_1"),
        { params: Promise.resolve({ attemptId: "att_1" }) }
      ),
      getPaymentStatus(
        new Request("http://localhost/api/payments/att_1/status?slug=inv_slug_1"),
        { params: Promise.resolve({ attemptId: "att_1" }) }
      ),
    ]);

    expect(resA.status).toBe(200);
    expect(resB.status).toBe(200);

    const jsonA = await resA.json();
    expect(jsonA.attempt.status).toBe("COMPLETED");
    expect(jsonA.milestone.status).toBe("COMPLETED");
    expect(jsonA.milestone.handover).toEqual({
      url: "https://github.com/hira/deliverable",
      note: "unlock-123",
    });
    expect(jsonA.nextMilestone.status).toBe("AWAITING_PAYMENT");
    expect(jsonA.invoice.status).toBe("IN_PROGRESS");

    // Crucial idempotency assertion: parallel calls fire Telegram notification ONCE.
    expect(mocks.sendTelegramMessage).toHaveBeenCalledTimes(1);
    expect(mocks.sendTelegramMessage).toHaveBeenCalledWith(
      "998877",
      expect.stringContaining("200 USDC")
    );
  });

  it("marks full invoice COMPLETED and linked Bounty submission PAID on final settlement", async () => {
    const fakeDb = createStatefulFakeDb({ twoMilestones: false });
    fakeDb.store.paymentAttempts.push({
      id: "att_full",
      milestoneId: "ms_1",
      senderAddress: SENDER,
      sourceChainId: 42161,
      sourceTokenAddress: ARB_USDT,
      sourceAmountUnits: "201000000",
      minAmountOutUnits: "200000000",
      platformFeeBps: 30,
      lifiTool: "stargateV2",
      sourceTxHash: TX_HASH,
      destTxHash: null,
      status: "SUBMITTED",
      failureReason: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    fakeDb.store.milestones[0]!.status = "PROCESSING";
    mocks.getDb.mockReturnValue(fakeDb);

    mocks.getTransferStatus.mockResolvedValue({
      status: "COMPLETED",
      destTxHash: DEST_TX_C,
      sending: {
        chainId: 42161,
        tokenAddress: ARB_USDT,
        address: SENDER,
        amount: "201000000",
      },
      receiving: {
        chainId: 8453,
        txHash: DEST_TX_C,
        tokenAddress: BASE_USDC,
        address: RECIPIENT,
        amount: "200000000",
      },
    });

    const res = await getPaymentStatus(
      new Request("http://localhost/api/payments/att_full/status?slug=inv_slug_1"),
      { params: Promise.resolve({ attemptId: "att_full" }) }
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.invoice.status).toBe("COMPLETED");
    expect(json.nextMilestone).toBeNull();
    // F-01 defense-in-depth: anonymous caller on bounty invoice cannot decrypt handover via /status
    expect(json.milestone.handover).toBeNull();
    expect(json.milestone.handoverRequiresAuth).toBe(true);
    expect(fakeDb.store.submissions[0]!.status).toBe("PAID");
    expect(mocks.sendTelegramMessage).toHaveBeenCalledTimes(1);
  });

  it("verifies direct same-chain same-token ERC-20 transfers on-chain without calling LI.FI getTransferStatus", async () => {
    const fakeDb = createStatefulFakeDb({ twoMilestones: false });
    fakeDb.store.paymentAttempts.push({
      id: "att_direct",
      milestoneId: "ms_1",
      senderAddress: SENDER,
      sourceChainId: 8453,
      sourceTokenAddress: BASE_USDC,
      sourceAmountUnits: "200000000",
      minAmountOutUnits: "200000000",
      platformFeeBps: 0,
      lifiTool: "direct",
      sourceTxHash: TX_HASH,
      destTxHash: null,
      status: "SUBMITTED",
      failureReason: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    fakeDb.store.milestones[0]!.status = "PROCESSING";
    mocks.getDb.mockReturnValue(fakeDb);

    mocks.getPublicClient.mockReturnValue({
      getTransactionReceipt: async () => ({
        status: "success",
        from: SENDER,
        to: BASE_USDC,
        blockNumber: 120n,
        logs: [makeTransferLog(BASE_USDC, SENDER, RECIPIENT, 200_000_000n)],
      }),
    });

    const res = await getPaymentStatus(
      new Request("http://localhost/api/payments/att_direct/status?slug=inv_slug_1"),
      { params: Promise.resolve({ attemptId: "att_direct" }) }
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.attempt.status).toBe("COMPLETED");
    expect(json.attempt.destTxHash).toBe(TX_HASH);
    expect(json.invoice.status).toBe("COMPLETED");
    expect(mocks.getTransferStatus).not.toHaveBeenCalled();
  });

  it("OFF-01 / F-02 regression: rejects fabricated sourceTxHash, unauthenticated tracking, and dust amounts without locking milestone", async () => {
    const fakeDb = createStatefulFakeDb({ twoMilestones: true });
    mocks.getDb.mockReturnValue(fakeDb);

    // 1. Unauthenticated / unsigned tracking request -> 401 SENDER_AUTH_REQUIRED
    const unauthRes = await trackPayment(
      new Request("http://localhost/api/payments/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          milestoneId: "ms_1",
          invoiceSlug: "inv_slug_1",
          senderAddress: SENDER,
          sourceChainId: 42161,
          sourceTokenAddress: ARB_USDT,
          sourceAmountUnits: "201000000",
          minAmountOutUnits: "200000000",
          sourceTxHash: TX_HASH,
        }),
      })
    );
    expect(unauthRes.status).toBe(401);
    expect((await unauthRes.json()).code).toBe("SENDER_AUTH_REQUIRED");
    expect(fakeDb.store.milestones[0]!.status).toBe("AWAITING_PAYMENT");

    // 2. Missing invoiceSlug -> 400
    const dustSig = await signTrackProof("ms_1", TX_HASH);
    const missingSlugRes = await trackPayment(
      new Request("http://localhost/api/payments/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          milestoneId: "ms_1",
          senderAddress: SENDER,
          senderSignature: dustSig,
          sourceChainId: 42161,
          sourceTokenAddress: ARB_USDT,
          sourceAmountUnits: "201000000",
          minAmountOutUnits: "200000000",
          sourceTxHash: TX_HASH,
        }),
      })
    );
    expect(missingSlugRes.status).toBe(400);

    // 3. Dust amount (sourceAmountUnits = "1") for 200 USDC milestone -> 422
    const dustRes = await trackPayment(
      new Request("http://localhost/api/payments/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          milestoneId: "ms_1",
          invoiceSlug: "inv_slug_1",
          senderAddress: SENDER,
          senderSignature: dustSig,
          sourceChainId: 42161,
          sourceTokenAddress: ARB_USDT,
          sourceAmountUnits: "1",
          minAmountOutUnits: "200000000",
          sourceTxHash: TX_HASH,
        }),
      })
    );
    expect(dustRes.status).toBe(422);
    expect((await dustRes.json()).code).toBe("SOURCE_AMOUNT_BELOW_MILESTONE");
    expect(fakeDb.store.milestones[0]!.status).toBe("AWAITING_PAYMENT");

    // 4. minAmountOutUnits below milestone.amountUnits -> 422
    const lowMinOutRes = await trackPayment(
      new Request("http://localhost/api/payments/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          milestoneId: "ms_1",
          invoiceSlug: "inv_slug_1",
          senderAddress: SENDER,
          senderSignature: dustSig,
          sourceChainId: 42161,
          sourceTokenAddress: ARB_USDT,
          sourceAmountUnits: "201000000",
          minAmountOutUnits: "1",
          sourceTxHash: TX_HASH,
        }),
      })
    );
    expect(lowMinOutRes.status).toBe(422);
    expect((await lowMinOutRes.json()).code).toBe("AMOUNT_BELOW_MILESTONE");
    expect(fakeDb.store.milestones[0]!.status).toBe("AWAITING_PAYMENT");

    // 5. Non-existent tx on-chain -> 422 TX_NOT_FOUND
    const notFoundReceiptErr = Object.assign(
      new Error("Transaction receipt could not be found."),
      { name: "TransactionReceiptNotFoundError" }
    );
    const notFoundTxErr = Object.assign(
      new Error("Transaction could not be found."),
      { name: "TransactionNotFoundError" }
    );
    mocks.getPublicClient.mockReturnValue({
      getTransactionReceipt: async () => {
        throw notFoundReceiptErr;
      },
      getTransaction: async () => {
        throw notFoundTxErr;
      },
    });

    const missingHash = `0x${"f".repeat(64)}`;
    const missingSig = await signTrackProof("ms_1", missingHash);
    const res = await trackPayment(
      new Request("http://localhost/api/payments/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          milestoneId: "ms_1",
          invoiceSlug: "inv_slug_1",
          senderAddress: SENDER,
          senderSignature: missingSig,
          sourceChainId: 42161,
          sourceTokenAddress: ARB_USDT,
          sourceAmountUnits: "201000000",
          minAmountOutUnits: "200000000",
          sourceTxHash: missingHash,
        }),
      })
    );

    expect(res.status).toBe(422);
    const json = await res.json();
    expect(json.code).toBe("TX_NOT_FOUND");
    expect(fakeDb.store.paymentAttempts).toHaveLength(0);
    expect(fakeDb.store.milestones[0]!.status).toBe("AWAITING_PAYMENT");
  });

  it("F-02 regression: allows verified sender to reclaim sourceTxHash from a previously FAILED attempt", async () => {
    const fakeDb = createStatefulFakeDb({ twoMilestones: true });
    fakeDb.store.paymentAttempts.push({
      id: "att_old_failed",
      milestoneId: "ms_other",
      senderAddress: ATTACKER,
      sourceChainId: 42161,
      sourceTokenAddress: ARB_USDT,
      sourceAmountUnits: "201000000",
      minAmountOutUnits: "200000000",
      platformFeeBps: 30,
      lifiTool: null,
      sourceTxHash: TX_HASH,
      destTxHash: null,
      status: "FAILED",
      failureReason: "Unverified attempt",
      createdAt: new Date(Date.now() - 60_000),
      updatedAt: new Date(Date.now() - 60_000),
    });
    mocks.getDb.mockReturnValue(fakeDb);

    const senderSignature = await signTrackProof("ms_1", TX_HASH);
    const res = await trackPayment(
      new Request("http://localhost/api/payments/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          milestoneId: "ms_1",
          invoiceSlug: "inv_slug_1",
          senderAddress: SENDER,
          senderSignature,
          sourceChainId: 42161,
          sourceTokenAddress: ARB_USDT,
          sourceAmountUnits: "201000000",
          minAmountOutUnits: "200000000",
          sourceTxHash: TX_HASH,
        }),
      })
    );
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.recovered).toBe(true);
    expect(json.attempt.milestoneId).toBe("ms_1");
    expect(json.attempt.status).toBe("SUBMITTED");
  });

  it("ON-01 regression: rejects settlement & keeps handover null when LI.FI receiving.address or amount is spoofed", async () => {
    const fakeDb = createStatefulFakeDb({ twoMilestones: false });
    fakeDb.store.paymentAttempts.push({
      id: "att_spoof",
      milestoneId: "ms_1",
      senderAddress: SENDER,
      sourceChainId: 42161,
      sourceTokenAddress: ARB_USDT,
      sourceAmountUnits: "201000000",
      minAmountOutUnits: "200000000",
      platformFeeBps: 30,
      lifiTool: "stargateV2",
      sourceTxHash: TX_HASH,
      destTxHash: null,
      status: "BRIDGING",
      failureReason: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    fakeDb.store.milestones[0]!.status = "PROCESSING";
    mocks.getDb.mockReturnValue(fakeDb);

    // Case 1: Attacker's own wallet receives the LI.FI transfer
    mocks.getTransferStatus.mockResolvedValueOnce({
      status: "COMPLETED",
      destTxHash: DEST_TX_B,
      receiving: {
        chainId: 8453,
        txHash: DEST_TX_B,
        tokenAddress: BASE_USDC,
        address: ATTACKER,
        amount: "200000000",
      },
    });

    const resWrongRecipient = await getPaymentStatus(
      new Request("http://localhost/api/payments/att_spoof/status?slug=inv_slug_1"),
      { params: Promise.resolve({ attemptId: "att_spoof" }) }
    );
    expect(resWrongRecipient.status).toBe(200);
    const jsonWrongRecipient = await resWrongRecipient.json();
    expect(jsonWrongRecipient.attempt.status).toBe("FAILED");
    expect(jsonWrongRecipient.milestone.status).toBe("AWAITING_PAYMENT");
    expect(jsonWrongRecipient.milestone.handover).toBeNull();
    expect(jsonWrongRecipient.verificationError).toBe("RECIPIENT_MISMATCH");
    expect(fakeDb.store.submissions[0]!.status).toBe("WINNER_SELECTED");
    expect(mocks.sendTelegramMessage).not.toHaveBeenCalled();

    // Case 2: Underpaid transfer ($0.01 instead of $200)
    fakeDb.store.paymentAttempts[0]!.status = "BRIDGING";
    fakeDb.store.milestones[0]!.status = "PROCESSING";
    mocks.getTransferStatus.mockResolvedValueOnce({
      status: "COMPLETED",
      destTxHash: DEST_TX_B,
      receiving: {
        chainId: 8453,
        txHash: DEST_TX_B,
        tokenAddress: BASE_USDC,
        address: RECIPIENT,
        amount: "10000",
      },
    });

    const resUnderpaid = await getPaymentStatus(
      new Request("http://localhost/api/payments/att_spoof/status?slug=inv_slug_1"),
      { params: Promise.resolve({ attemptId: "att_spoof" }) }
    );
    const jsonUnderpaid = await resUnderpaid.json();
    expect(jsonUnderpaid.attempt.status).toBe("FAILED");
    expect(jsonUnderpaid.milestone.status).toBe("AWAITING_PAYMENT");
    expect(jsonUnderpaid.milestone.handover).toBeNull();
    expect(jsonUnderpaid.verificationError).toBe("AMOUNT_MISMATCH");
    expect(mocks.sendTelegramMessage).not.toHaveBeenCalled();
  });

  it("OFF-01 regression: auto-recovers milestone to AWAITING_PAYMENT when LI.FI remains NOT_FOUND past grace window", async () => {
    const fakeDb = createStatefulFakeDb({ twoMilestones: false });
    fakeDb.store.paymentAttempts.push({
      id: "att_stale_nf",
      milestoneId: "ms_1",
      senderAddress: SENDER,
      sourceChainId: 42161,
      sourceTokenAddress: ARB_USDT,
      sourceAmountUnits: "201000000",
      minAmountOutUnits: "200000000",
      platformFeeBps: 30,
      lifiTool: "stargateV2",
      sourceTxHash: TX_HASH,
      destTxHash: null,
      status: "SUBMITTED",
      failureReason: null,
      createdAt: new Date(Date.now() - 5 * 60_000),
      updatedAt: new Date(Date.now() - 5 * 60_000),
    });
    fakeDb.store.milestones[0]!.status = "PROCESSING";
    mocks.getDb.mockReturnValue(fakeDb);

    mocks.getTransferStatus.mockResolvedValueOnce({
      status: "NOT_FOUND",
    });

    const res = await getPaymentStatus(
      new Request("http://localhost/api/payments/att_stale_nf/status?slug=inv_slug_1"),
      { params: Promise.resolve({ attemptId: "att_stale_nf" }) }
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.attempt.status).toBe("FAILED");
    expect(json.milestone.status).toBe("AWAITING_PAYMENT");
    expect(json.verificationError).toBe("LIFI_NOT_FOUND_EXPIRED");
  });

  it("keeps handover locked on BRIDGING/FAILED and enforces rate limiting on /api/payments/track", async () => {
    const fakeDb = createStatefulFakeDb({ twoMilestones: true });
    fakeDb.store.paymentAttempts.push({
      id: "att_fail",
      milestoneId: "ms_1",
      senderAddress: SENDER,
      sourceChainId: 42161,
      sourceTokenAddress: ARB_USDT,
      sourceAmountUnits: "201000000",
      minAmountOutUnits: "200000000",
      platformFeeBps: 30,
      lifiTool: "stargateV2",
      sourceTxHash: TX_HASH,
      destTxHash: null,
      status: "SUBMITTED",
      failureReason: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    fakeDb.store.milestones[0]!.status = "PROCESSING";
    mocks.getDb.mockReturnValue(fakeDb);

    // BRIDGING leaves handover null and does not notify
    mocks.getTransferStatus.mockResolvedValueOnce({ status: "BRIDGING" });
    const bridgingRes = await getPaymentStatus(
      new Request("http://localhost/api/payments/att_fail/status?slug=inv_slug_1"),
      { params: Promise.resolve({ attemptId: "att_fail" }) }
    );
    expect(bridgingRes.status).toBe(200);
    const bridgingJson = await bridgingRes.json();
    expect(bridgingJson.attempt.status).toBe("BRIDGING");
    expect(bridgingJson.milestone.handover).toBeNull();
    expect(mocks.sendTelegramMessage).not.toHaveBeenCalled();

    // FAILED marks attempt FAILED, resets milestone to AWAITING_PAYMENT (prevents DoS lock), and keeps handover null
    mocks.getTransferStatus.mockResolvedValueOnce({
      status: "FAILED",
      message: "Bridge execution reverted",
    });
    const failedRes = await getPaymentStatus(
      new Request("http://localhost/api/payments/att_fail/status?slug=inv_slug_1"),
      { params: Promise.resolve({ attemptId: "att_fail" }) }
    );
    expect(failedRes.status).toBe(200);
    const failedJson = await failedRes.json();
    expect(failedJson.attempt.status).toBe("FAILED");
    expect(failedJson.milestone.status).toBe("AWAITING_PAYMENT");
    expect(failedJson.milestone.handover).toBeNull();
    expect(mocks.sendTelegramMessage).not.toHaveBeenCalled();

    // Rate limiting triggers 429 after 20 requests from same IP
    for (let i = 0; i < 20; i++) {
      await trackPayment(
        new Request("http://localhost/api/payments/track", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-forwarded-for": "198.51.100.2",
          },
          body: JSON.stringify({ bad: true }),
        })
      );
    }
    const limitedRes = await trackPayment(
      new Request("http://localhost/api/payments/track", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-forwarded-for": "198.51.100.2",
        },
        body: JSON.stringify({ bad: true }),
      })
    );
    expect(limitedRes.status).toBe(429);
    expect(limitedRes.headers.get("Retry-After")).toBeTruthy();
  });

  it("OFF-06 / F-06: requires ?slug=, sanitizes invoice fields, enforces rate limits, and sets noindex/no-referrer headers on status", async () => {
    const fakeDb = createStatefulFakeDb({ twoMilestones: false });
    fakeDb.store.paymentAttempts.push({
      id: "att_priv",
      milestoneId: "ms_1",
      senderAddress: SENDER,
      sourceChainId: 42161,
      sourceTokenAddress: ARB_USDT,
      sourceAmountUnits: "201000000",
      minAmountOutUnits: "200000000",
      platformFeeBps: 30,
      lifiTool: "stargateV2",
      sourceTxHash: TX_HASH,
      destTxHash: DEST_TX_C,
      status: "COMPLETED",
      failureReason: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    fakeDb.store.milestones[0]!.status = "COMPLETED";
    mocks.getDb.mockReturnValue(fakeDb);

    // Missing ?slug= must fail closed with 400
    const missingSlugRes = await getPaymentStatus(
      new Request("http://localhost/api/payments/att_priv/status"),
      { params: Promise.resolve({ attemptId: "att_priv" }) }
    );
    expect(missingSlugRes.status).toBe(400);

    // Mismatched ?slug= must fail closed with 404
    const mismatchRes = await getPaymentStatus(
      new Request("http://localhost/api/payments/att_priv/status?slug=wrong-slug"),
      { params: Promise.resolve({ attemptId: "att_priv" }) }
    );
    expect(mismatchRes.status).toBe(404);

    // Matching ?slug= succeeds and strips creatorId / opportunityId
    const okRes = await getPaymentStatus(
      new Request("http://localhost/api/payments/att_priv/status?slug=inv_slug_1"),
      { params: Promise.resolve({ attemptId: "att_priv" }) }
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    expect(okRes.headers.get("Referrer-Policy")).toBe("no-referrer");
    const json = await okRes.json();
    expect(json.invoice.creatorId).toBeUndefined();
    expect(json.invoice.opportunityId).toBeUndefined();
    expect(json.invoice.slug).toBe("inv_slug_1");

    // Rate limit per attemptId triggers 429 after 30 requests
    for (let i = 0; i < 28; i++) {
      await getPaymentStatus(
        new Request("http://localhost/api/payments/att_priv/status?slug=inv_slug_1", {
          headers: { "x-forwarded-for": `198.51.100.${(i % 200) + 1}` },
        }),
        { params: Promise.resolve({ attemptId: "att_priv" }) }
      );
    }
    const limitedStatus = await getPaymentStatus(
      new Request("http://localhost/api/payments/att_priv/status?slug=inv_slug_1", {
        headers: { "x-forwarded-for": "198.51.100.250" },
      }),
      { params: Promise.resolve({ attemptId: "att_priv" }) }
    );
    expect(limitedStatus.status).toBe(429);
  });

  it("F-02 Bagian 2 regression: idempotent track requires matching invoiceSlug and matching senderAddress", async () => {
    const fakeDb = createStatefulFakeDb({ twoMilestones: false });
    fakeDb.store.paymentAttempts.push({
      id: "att_existing",
      milestoneId: "ms_1",
      senderAddress: SENDER.toLowerCase(),
      sourceChainId: 42161,
      sourceTokenAddress: ARB_USDT,
      sourceAmountUnits: "201000000",
      minAmountOutUnits: "200000000",
      platformFeeBps: 30,
      lifiTool: "stargateV2",
      sourceTxHash: TX_HASH,
      destTxHash: null,
      status: "SUBMITTED",
      failureReason: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    fakeDb.store.milestones[0]!.status = "PROCESSING";
    mocks.getDb.mockReturnValue(fakeDb);

    // Wrong invoiceSlug must be rejected with 404 even if sourceTxHash already exists for ms_1
    const sig = await signTrackProof("ms_1", TX_HASH);
    const wrongSlugRes = await trackPayment(
      new Request("http://localhost/api/payments/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          milestoneId: "ms_1",
          invoiceSlug: "wrong_slug",
          senderAddress: SENDER,
          senderSignature: sig,
          sourceChainId: 42161,
          sourceTokenAddress: ARB_USDT,
          sourceAmountUnits: "201000000",
          minAmountOutUnits: "200000000",
          sourceTxHash: TX_HASH,
        }),
      })
    );
    expect(wrongSlugRes.status).toBe(404);

    // Different authenticated sender trying to probe existing attempt for same ms_1 -> 409 TX_HASH_CONFLICT
    mocks.getOptionalUser.mockResolvedValueOnce({
      id: "user_attacker",
      walletAddress: ATTACKER,
    });
    const probeRes = await trackPayment(
      new Request("http://localhost/api/payments/track", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer attacker",
        },
        body: JSON.stringify({
          milestoneId: "ms_1",
          invoiceSlug: "inv_slug_1",
          senderAddress: ATTACKER,
          sourceChainId: 42161,
          sourceTokenAddress: ARB_USDT,
          sourceAmountUnits: "201000000",
          minAmountOutUnits: "200000000",
          sourceTxHash: TX_HASH,
        }),
      })
    );
    expect(probeRes.status).toBe(409);
    const probeJson = await probeRes.json();
    expect(probeJson.code).toBe("TX_HASH_CONFLICT");
  });

  it("F5 regression: records platformFeeBps = 0 for direct same-chain same-token transfers and 30 for swaps/bridges", async () => {
    const fakeDb = createStatefulFakeDb({ twoMilestones: false });
    mocks.getDb.mockReturnValue(fakeDb);

    // Direct Base USDC -> Base USDC transfer on-chain
    mocks.getPublicClient.mockReturnValue({
      getTransactionReceipt: async () => ({
        status: "success",
        from: SENDER,
        to: BASE_USDC,
        blockNumber: 120n,
        logs: [makeTransferLog(BASE_USDC, SENDER, RECIPIENT, 200_000_000n)],
      }),
      getBlock: async () => ({
        timestamp: BigInt(Math.floor(Date.now() / 1000)),
      }),
    });

    const sig = await signTrackProof("ms_1", TX_HASH);
    const directRes = await trackPayment(
      new Request("http://localhost/api/payments/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          milestoneId: "ms_1",
          invoiceSlug: "inv_slug_1",
          senderAddress: SENDER,
          senderSignature: sig,
          sourceChainId: 8453,
          sourceTokenAddress: BASE_USDC,
          sourceAmountUnits: "200000000",
          minAmountOutUnits: "200000000",
          lifiTool: "direct",
          sourceTxHash: TX_HASH,
        }),
      })
    );

    expect(directRes.status).toBe(201);
    const directJson = await directRes.json();
    expect(directJson.attempt.platformFeeBps).toBe(0);
    expect(fakeDb.store.paymentAttempts[0]!.platformFeeBps).toBe(0);
  });
});
