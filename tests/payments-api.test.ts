import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  invoices,
  milestones,
  paymentAttempts,
  submissions,
  users,
} from "@/db/schema";
import { encryptHandover } from "@/lib/crypto";

const TEST_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const SENDER = "0x1111111111111111111111111111111111111111";
const RECIPIENT = "0x2222222222222222222222222222222222222222";
const ARB_USDT = "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9";
const BASE_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const TX_HASH = `0x${"a".repeat(64)}`;

type Row = Record<string, unknown>;

function createStatefulFakeDb(options: { twoMilestones?: boolean } = {}) {
  const encrypted = encryptHandover(
    JSON.stringify({
      url: "https://github.com/hira/deliverable",
      note: "unlock-123",
    }),
    TEST_KEY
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
          returning: () => ({
            __exec: () => {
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
            },
          }),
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
                const target = list.find((r) => r.status === "LOCKED");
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
}));

vi.mock("@/db", () => ({
  getDb: mocks.getDb,
}));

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
    process.env.HANDOVER_ENCRYPTION_KEY = TEST_KEY;
    mocks.sendTelegramMessage.mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    vi.clearAllMocks();
    if (prevKey === undefined) delete process.env.HANDOVER_ENCRYPTION_KEY;
    else process.env.HANDOVER_ENCRYPTION_KEY = prevKey;
  });

  it("tracks sourceTxHash idempotently and marks milestone PROCESSING", async () => {
    const fakeDb = createStatefulFakeDb({ twoMilestones: true });
    mocks.getDb.mockReturnValue(fakeDb);

    const payload = {
      milestoneId: "ms_1",
      senderAddress: SENDER,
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

  it("advances sequential milestone 1 -> 2, unlocks handover, and sends Telegram once on parallel polls", async () => {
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

    mocks.getTransferStatus.mockResolvedValue({
      status: "COMPLETED",
      destTxHash: `0x${"b".repeat(64)}`,
    });

    const [resA, resB] = await Promise.all([
      getPaymentStatus(
        new Request("http://localhost/api/payments/att_1/status"),
        { params: Promise.resolve({ attemptId: "att_1" }) }
      ),
      getPaymentStatus(
        new Request("http://localhost/api/payments/att_1/status"),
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
      destTxHash: `0x${"c".repeat(64)}`,
    });

    const res = await getPaymentStatus(
      new Request("http://localhost/api/payments/att_full/status"),
      { params: Promise.resolve({ attemptId: "att_full" }) }
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.invoice.status).toBe("COMPLETED");
    expect(json.nextMilestone).toBeNull();
    expect(fakeDb.store.submissions[0]!.status).toBe("PAID");
    expect(mocks.sendTelegramMessage).toHaveBeenCalledTimes(1);
  });
});
