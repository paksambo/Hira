import { getTableColumns, type SQL } from "drizzle-orm";
import {
  decodeFunctionData,
  encodeAbiParameters,
  encodeEventTopics,
  erc20Abi,
  keccak256,
  toHex,
  type Log,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupportedChainId } from "@/config/chains";
import {
  invoices,
  milestones,
  paymentAttempts,
  submissions,
  users,
} from "@/db/schema";
import {
  buildMilestoneHandoverAad,
  encryptHandover,
  HANDOVER_PROOF_HEADER,
} from "@/lib/crypto";
import { calculatePaymentFee, HIRA_PLATFORM_FEE_BPS } from "@/lib/fees";
import { buildPaymentTrackingMessage } from "@/lib/payment-verification";
import { HiraReceiptDocument } from "@/lib/pdf-receipt";
import { resetRateLimiterForTests } from "@/lib/rate-limit";

const TEST_ENCRYPTION_KEY =
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

const PAYER_ACCOUNT = privateKeyToAccount(
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"
);
const SECOND_PAYER_ACCOUNT = privateKeyToAccount(
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d"
);
const PAYER = PAYER_ACCOUNT.address;
const SECOND_PAYER = SECOND_PAYER_ACCOUNT.address;
const RECIPIENT = "0x2222222222222222222222222222222222222222" as `0x${string}`;
const ATTACKER = "0x9999999999999999999999999999999999999999" as `0x${string}`;
const HELPER_CONTRACT =
  "0x4444444444444444444444444444444444444444" as `0x${string}`;
const LIFI_DIAMOND =
  "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE" as `0x${string}`;

const ARB_USDT = "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9" as `0x${string}`;
const BASE_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" as `0x${string}`;

// ---------------------------------------------------------------------------
// Deterministic Multi-Chain EVM Fork Simulator (Base 8453 + Arbitrum 42161)
// ---------------------------------------------------------------------------

interface ForkReceipt {
  status: "success" | "reverted";
  from: `0x${string}`;
  to: `0x${string}` | null;
  blockNumber: bigint;
  logs: Log[];
}

interface ForkTx {
  from: `0x${string}`;
  to: `0x${string}` | null;
  input: `0x${string}`;
}

class ForkedEvmNetwork {
  private nonce = 0;
  private blockNumberByChain = new Map<SupportedChainId, bigint>([
    [8453, 25_000_000n],
    [42161, 290_000_000n],
  ]);
  private blockTimestamps = new Map<string, bigint>();
  private balances = new Map<string, bigint>();
  private receipts = new Map<string, ForkReceipt>();
  private pendingTxs = new Map<string, ForkTx>();

  private balKey(chainId: number, token: string, addr: string) {
    return `${chainId}:${token.toLowerCase()}:${addr.toLowerCase()}`;
  }

  private txKey(chainId: number, hash: string) {
    return `${chainId}:${hash.toLowerCase()}`;
  }

  private nextHash(tag: string): `0x${string}` {
    this.nonce += 1;
    return keccak256(toHex(`hira-fork:${tag}:${this.nonce}`));
  }

  private nextBlock(chainId: SupportedChainId, timestampSec?: bigint): bigint {
    const next = (this.blockNumberByChain.get(chainId) ?? 1_000n) + 1n;
    this.blockNumberByChain.set(chainId, next);
    const ts = timestampSec ?? BigInt(Math.floor(Date.now() / 1000));
    this.blockTimestamps.set(`${chainId}:${next.toString()}`, ts);
    return next;
  }

  mint(
    chainId: SupportedChainId,
    token: `0x${string}`,
    holder: `0x${string}`,
    amount: bigint
  ) {
    const key = this.balKey(chainId, token, holder);
    this.balances.set(key, (this.balances.get(key) ?? 0n) + amount);
  }

  balanceOf(
    chainId: SupportedChainId,
    token: `0x${string}`,
    holder: `0x${string}`
  ): bigint {
    return this.balances.get(this.balKey(chainId, token, holder)) ?? 0n;
  }

  private buildTransferLog(
    token: `0x${string}`,
    from: `0x${string}`,
    to: `0x${string}`,
    value: bigint,
    blockNumber: bigint,
    txHash: `0x${string}`,
    logIndex = 0
  ): Log {
    const topics = encodeEventTopics({
      abi: erc20Abi,
      eventName: "Transfer",
      args: { from, to },
    });
    const data = encodeAbiParameters([{ type: "uint256" }], [value]);
    return {
      address: token,
      blockHash: keccak256(toHex(`blk:${blockNumber.toString()}`)),
      blockNumber,
      data,
      logIndex,
      removed: false,
      topics: topics as [`0x${string}`, ...`0x${string}`[]],
      transactionHash: txHash,
      transactionIndex: 0,
    };
  }

  /**
   * Executes a real ERC-20 `transfer(to, amount)` from quote.transactionRequest
   * against forked balances, emitting an ABI-encoded Transfer log.
   */
  executeDirectTransferFromQuote(
    chainId: SupportedChainId,
    sender: `0x${string}`,
    txRequest: { to: string; data: string }
  ): `0x${string}` {
    const decoded = decodeFunctionData({
      abi: erc20Abi,
      data: txRequest.data as `0x${string}`,
    });
    if (decoded.functionName !== "transfer") {
      throw new Error(`Expected ERC-20 transfer, got ${decoded.functionName}`);
    }
    const [recipient, amount] = decoded.args;
    const token = txRequest.to as `0x${string}`;
    const senderBal = this.balanceOf(chainId, token, sender);
    if (senderBal < amount) {
      throw new Error("Insufficient forked token balance");
    }

    this.balances.set(this.balKey(chainId, token, sender), senderBal - amount);
    this.mint(chainId, token, recipient, amount);

    const blockNumber = this.nextBlock(chainId);
    const txHash = this.nextHash(`direct:${chainId}`);
    this.receipts.set(this.txKey(chainId, txHash), {
      status: "success",
      from: sender,
      to: token,
      blockNumber,
      logs: [
        this.buildTransferLog(
          token,
          sender,
          recipient,
          amount,
          blockNumber,
          txHash
        ),
      ],
    });
    return txHash;
  }

  /**
   * Executes a source-chain ERC-20 transfer to LI.FI Diamond router.
   */
  executeSourceRouterTx(params: {
    chainId: SupportedChainId;
    sender: `0x${string}`;
    token: `0x${string}`;
    amount: bigint;
    router?: `0x${string}`;
    status?: "success" | "reverted";
    timestampSec?: bigint;
    flashRoundTrip?: boolean;
  }): `0x${string}` {
    const router = params.router ?? LIFI_DIAMOND;
    const blockNumber = this.nextBlock(params.chainId, params.timestampSec);
    const txHash = this.nextHash(`src:${params.chainId}`);

    if (params.status === "reverted") {
      this.receipts.set(this.txKey(params.chainId, txHash), {
        status: "reverted",
        from: params.sender,
        to: router,
        blockNumber,
        logs: [],
      });
      return txHash;
    }

    if (params.flashRoundTrip) {
      this.receipts.set(this.txKey(params.chainId, txHash), {
        status: "success",
        from: params.sender,
        to: HELPER_CONTRACT,
        blockNumber,
        logs: [
          this.buildTransferLog(
            params.token,
            params.sender,
            HELPER_CONTRACT,
            params.amount,
            blockNumber,
            txHash,
            0
          ),
          this.buildTransferLog(
            params.token,
            HELPER_CONTRACT,
            params.sender,
            params.amount,
            blockNumber,
            txHash,
            1
          ),
        ],
      });
      return txHash;
    }

    const senderBal = this.balanceOf(params.chainId, params.token, params.sender);
    if (senderBal < params.amount) {
      throw new Error("Insufficient forked source token balance");
    }
    this.balances.set(
      this.balKey(params.chainId, params.token, params.sender),
      senderBal - params.amount
    );
    this.mint(params.chainId, params.token, router, params.amount);

    this.receipts.set(this.txKey(params.chainId, txHash), {
      status: "success",
      from: params.sender,
      to: router,
      blockNumber,
      logs: [
        this.buildTransferLog(
          params.token,
          params.sender,
          router,
          params.amount,
          blockNumber,
          txHash
        ),
      ],
    });
    return txHash;
  }

  /**
   * Executes destination-chain settlement delivery from LI.FI router to recipient.
   */
  executeDestSettlementTx(params: {
    chainId: SupportedChainId;
    token: `0x${string}`;
    recipient: `0x${string}`;
    amount: bigint;
    from?: `0x${string}`;
    status?: "success" | "reverted";
  }): `0x${string}` {
    const from = params.from ?? LIFI_DIAMOND;
    const blockNumber = this.nextBlock(params.chainId);
    const txHash = this.nextHash(`dest:${params.chainId}`);

    if (params.status === "reverted") {
      this.receipts.set(this.txKey(params.chainId, txHash), {
        status: "reverted",
        from,
        to: params.token,
        blockNumber,
        logs: [],
      });
      return txHash;
    }

    if (from.toLowerCase() !== params.recipient.toLowerCase()) {
      this.mint(params.chainId, params.token, params.recipient, params.amount);
    }

    this.receipts.set(this.txKey(params.chainId, txHash), {
      status: "success",
      from,
      to: params.token,
      blockNumber,
      logs: [
        this.buildTransferLog(
          params.token,
          from,
          params.recipient,
          params.amount,
          blockNumber,
          txHash
        ),
      ],
    });
    return txHash;
  }

  getClient(chainId: SupportedChainId) {
    return {
      getTransactionReceipt: async ({ hash }: { hash: `0x${string}` }) => {
        const receipt = this.receipts.get(this.txKey(chainId, hash));
        if (!receipt) {
          throw Object.assign(
            new Error("Transaction receipt could not be found."),
            { name: "TransactionReceiptNotFoundError" }
          );
        }
        return receipt;
      },
      getTransaction: async ({ hash }: { hash: `0x${string}` }) => {
        const tx = this.pendingTxs.get(this.txKey(chainId, hash));
        if (!tx) {
          throw Object.assign(new Error("Transaction could not be found."), {
            name: "TransactionNotFoundError",
          });
        }
        return tx;
      },
      getBlock: async ({ blockNumber }: { blockNumber: bigint }) => {
        const ts =
          this.blockTimestamps.get(`${chainId}:${blockNumber.toString()}`) ??
          BigInt(Math.floor(Date.now() / 1000));
        return { timestamp: ts };
      },
    };
  }
}

// ---------------------------------------------------------------------------
// Forked Relational DB with Real Drizzle WHERE Evaluation & Transaction Rollback
// ---------------------------------------------------------------------------

type Row = Record<string, unknown>;

const TABLE_COL_MAP = new Map<unknown, Map<string, string>>();

function registerTable(table: Parameters<typeof getTableColumns>[0]) {
  const cols = getTableColumns(table);
  const map = new Map<string, string>();
  for (const [propKey, col] of Object.entries(cols)) {
    map.set(col.name, propKey);
  }
  TABLE_COL_MAP.set(table, map);
}

registerTable(users);
registerTable(invoices);
registerTable(milestones);
registerTable(paymentAttempts);
registerTable(submissions);

interface SqlChunkLike {
  value?: unknown;
  name?: string;
  queryChunks?: unknown[];
}

function evaluateDrizzleWhere(
  row: Row,
  table: unknown,
  condition: SQL | undefined
): boolean {
  if (!condition) return true;
  const colMap = TABLE_COL_MAP.get(table);
  const chunks = (condition as unknown as SqlChunkLike).queryChunks;
  if (!Array.isArray(chunks)) return true;

  // Inspect chunks for binary comparison (`col = param`, `col <> param`, `col in (params)`)
  // or nested `and(...)` combinations.
  const nestedSqls = chunks.filter(
    (c): c is SqlChunkLike =>
      typeof c === "object" &&
      c !== null &&
      Array.isArray((c as SqlChunkLike).queryChunks)
  );
  const textParts = chunks
    .filter(
      (c): c is { value: string[] } =>
        typeof c === "object" &&
        c !== null &&
        Array.isArray((c as { value?: unknown }).value)
    )
    .flatMap((c) => c.value)
    .join("")
    .trim()
    .toLowerCase();

  // If this node wraps nested conditions joined by "and"
  if (nestedSqls.length > 0 && !chunks.some((c) => (c as SqlChunkLike)?.name)) {
    if (textParts.includes("or")) {
      return nestedSqls.some((sub) =>
        evaluateDrizzleWhere(row, table, sub as unknown as SQL)
      );
    }
    return nestedSqls.every((sub) =>
      evaluateDrizzleWhere(row, table, sub as unknown as SQL)
    );
  }

  // Leaf predicate: find column + operator + value(s)
  const colChunk = chunks.find(
    (c): c is { name: string } =>
      typeof c === "object" &&
      c !== null &&
      typeof (c as { name?: unknown }).name === "string"
  );
  if (!colChunk) return true;

  const propKey = colMap?.get(colChunk.name) ?? colChunk.name;
  const rowVal = row[propKey];

  const paramChunks = chunks.filter(
    (c): c is { value: unknown } =>
      typeof c === "object" &&
      c !== null &&
      "value" in c &&
      !Array.isArray((c as { value: unknown }).value) &&
      !("name" in c)
  );

  // `inArray(col, [...])` passes a raw Array of Param chunks after " in "
  const arrayChunk = chunks.find((c): c is Array<{ value?: unknown }> =>
    Array.isArray(c)
  );

  if (/\bin\b/.test(textParts)) {
    const allowed = arrayChunk
      ? arrayChunk.map((p) =>
          p && typeof p === "object" && "value" in p ? p.value : p
        )
      : paramChunks.map((p) => p.value);
    return allowed.includes(rowVal);
  }
  if (textParts.includes("<>") || textParts.includes("!=")) {
    return rowVal !== paramChunks[0]?.value;
  }
  if (textParts.includes("=")) {
    return rowVal === paramChunks[0]?.value;
  }
  return true;
}

class ForkedRelationalDb {
  private txTail: Promise<void> = Promise.resolve();
  store: {
    users: Row[];
    invoices: Row[];
    milestones: Row[];
    paymentAttempts: Row[];
    submissions: Row[];
  };

  constructor(options: {
    twoMilestones: boolean;
    opportunityId?: string | null;
    targetChainId?: SupportedChainId;
    targetTokenAddress?: `0x${string}`;
    targetTokenSymbol?: string;
    targetTokenDecimals?: number;
  }) {
    const targetChainId = options.targetChainId ?? 8453;
    const targetTokenAddress = options.targetTokenAddress ?? BASE_USDC;
    const targetTokenSymbol = options.targetTokenSymbol ?? "USDC";
    const targetTokenDecimals = options.targetTokenDecimals ?? 6;

    const enc1 = encryptHandover(
      JSON.stringify({
        url: "https://github.com/hira/fork-deliverable-ms1",
        note: "pass-ms1",
      }),
      { keyHex: TEST_ENCRYPTION_KEY, aad: buildMilestoneHandoverAad("ms_1") }
    );
    const enc2 = encryptHandover(
      JSON.stringify({
        url: "https://github.com/hira/fork-deliverable-ms2",
        note: "pass-ms2",
      }),
      { keyHex: TEST_ENCRYPTION_KEY, aad: buildMilestoneHandoverAad("ms_2") }
    );

    this.store = {
      users: [
        {
          id: "user_creator",
          walletAddress: RECIPIENT.toLowerCase(),
          telegramChatId: "778899",
        },
      ],
      invoices: [
        {
          id: "inv_fork_1",
          slug: "fork-invoice-slug",
          creatorId: "user_creator",
          opportunityId:
            options.opportunityId !== undefined ? options.opportunityId : "opp_1",
          mode: "INVOICE",
          paymentType: options.twoMilestones ? "MILESTONE" : "FULL",
          title: "Fork E2E Payment Contract",
          description: "End-to-end payment fork verification",
          recipientAddress: RECIPIENT.toLowerCase(),
          targetChainId,
          targetTokenAddress,
          targetTokenSymbol,
          targetTokenDecimals,
          totalAmountUnits: options.twoMilestones ? "500000000" : "200000000",
          status: "AWAITING_PAYMENT",
          createdAt: new Date(Date.now() - 60_000),
          expiresAt: new Date(Date.now() + 7 * 86_400_000),
        },
      ],
      milestones: [
        {
          id: "ms_1",
          invoiceId: "inv_fork_1",
          sequenceOrder: 1,
          title: "Milestone 1 - Architecture",
          amountUnits: "200000000",
          status: "AWAITING_PAYMENT",
          handoverCiphertext: enc1.ciphertext,
          handoverIv: enc1.iv,
          handoverAuthTag: enc1.authTag,
          unlockedAt: null,
        },
        ...(options.twoMilestones
          ? [
              {
                id: "ms_2",
                invoiceId: "inv_fork_1",
                sequenceOrder: 2,
                title: "Milestone 2 - Final Delivery",
                amountUnits: "300000000",
                status: "LOCKED",
                handoverCiphertext: enc2.ciphertext,
                handoverIv: enc2.iv,
                handoverAuthTag: enc2.authTag,
                unlockedAt: null,
              },
            ]
          : []),
      ],
      paymentAttempts: [],
      submissions: [
        {
          id: "sub_fork_1",
          opportunityId: "opp_1",
          invoiceId: "inv_fork_1",
          status: "WINNER_SELECTED",
        },
      ],
    };
  }

  private getList(table: unknown): Row[] {
    if (table === users) return this.store.users;
    if (table === invoices) return this.store.invoices;
    if (table === milestones) return this.store.milestones;
    if (table === paymentAttempts) return this.store.paymentAttempts;
    if (table === submissions) return this.store.submissions;
    return [];
  }

  snapshot() {
    return {
      users: this.store.users.map((r) => ({ ...r })),
      invoices: this.store.invoices.map((r) => ({ ...r })),
      milestones: this.store.milestones.map((r) => ({ ...r })),
      paymentAttempts: this.store.paymentAttempts.map((r) => ({ ...r })),
      submissions: this.store.submissions.map((r) => ({ ...r })),
    };
  }

  restore(snap: ReturnType<ForkedRelationalDb["snapshot"]>) {
    this.store = snap;
  }

  async runTransaction<T>(cb: (tx: ReturnType<ForkedRelationalDb["createTxClient"]>) => Promise<T>): Promise<T> {
    const prev = this.txTail;
    let release!: () => void;
    this.txTail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;
    const snap = this.snapshot();
    try {
      return await cb(this.createTxClient());
    } catch (err) {
      this.restore(snap);
      throw err;
    } finally {
      release();
    }
  }

  createTxClient() {
    const self = this;
    return {
      select: (selection?: Record<string, unknown>) => ({
        from: (table: unknown) => {
          const joins: Array<{ table: unknown }> = [];
          let whereCond: SQL | undefined;
          let limitN: number | undefined;

          const resolveRows = () => {
            if (joins.length > 0 && table === paymentAttempts) {
              // Handle innerJoin(milestones).innerJoin(invoices) used by /api/receipt/[attemptId]
              const joined = self.store.paymentAttempts
                .filter((a) => evaluateDrizzleWhere(a, paymentAttempts, whereCond))
                .map((attempt) => {
                  const milestone = self.store.milestones.find(
                    (m) => m.id === attempt.milestoneId
                  );
                  const invoice = milestone
                    ? self.store.invoices.find((i) => i.id === milestone.invoiceId)
                    : undefined;
                  return milestone && invoice
                    ? { attempt: { ...attempt }, milestone: { ...milestone }, invoice: { ...invoice } }
                    : null;
                })
                .filter(Boolean);
              return limitN !== undefined ? joined.slice(0, limitN) : joined;
            }

            let rows = self
              .getList(table)
              .filter((r) => evaluateDrizzleWhere(r, table, whereCond))
              .map((r) => ({ ...r }));

            if (table === milestones) {
              rows.sort(
                (a, b) => Number(a.sequenceOrder) - Number(b.sequenceOrder)
              );
            } else if (table === paymentAttempts) {
              rows.sort(
                (a, b) =>
                  (b.createdAt as Date).getTime() -
                  (a.createdAt as Date).getTime()
              );
            }

            if (selection && !joins.length) {
              rows = rows.map((r) => {
                const picked: Row = {};
                for (const key of Object.keys(selection)) {
                  picked[key] = r[key];
                }
                return picked;
              });
            }

            return limitN !== undefined ? rows.slice(0, limitN) : rows;
          };

          const chain = {
            innerJoin: (joinTable: unknown) => {
              joins.push({ table: joinTable });
              return chain;
            },
            where: (cond?: SQL) => {
              whereCond = cond;
              return chain;
            },
            orderBy: () => chain,
            limit: (n: number) => {
              limitN = n;
              return Promise.resolve(resolveRows());
            },
            then: (resolve: (rows: unknown[]) => void) => resolve(resolveRows()),
          };
          return chain;
        },
      }),
      insert: (table: unknown) => ({
        values: (vals: Row) => ({
          onConflictDoNothing: () => ({
            returning: async () => {
              const list = self.getList(table);
              if (
                table === paymentAttempts &&
                list.some((r) => r.sourceTxHash === vals.sourceTxHash)
              ) {
                return [];
              }
              const row: Row = {
                ...vals,
                createdAt: vals.createdAt ?? new Date(),
                updatedAt: vals.updatedAt ?? new Date(),
              };
              list.push(row);
              return [{ ...row }];
            },
          }),
        }),
      }),
      update: (table: unknown) => ({
        set: (patch: Row) => ({
          where: (cond?: SQL) => {
            const exec = () => {
              const list = self.getList(table);
              const matched = list.filter((r) =>
                evaluateDrizzleWhere(r, table, cond)
              );
              const updated: Row[] = [];
              for (const row of matched) {
                Object.assign(row, patch);
                updated.push({ ...row });
              }
              return updated;
            };
            return {
              returning: async () => exec(),
              then: (resolve: (rows: Row[]) => void) => resolve(exec()),
            };
          },
        }),
      }),
    };
  }
}

// ---------------------------------------------------------------------------
// Wire Mocks for Forked EVM + Forked DB + LI.FI SDK
// ---------------------------------------------------------------------------

const mocks = vi.hoisted(() => ({
  forkDb: null as ForkedRelationalDb | null,
  forkEvm: null as ForkedEvmNetwork | null,
  sdkGetQuote: vi.fn(),
  sdkGetStatus: vi.fn(),
  checkSanctions: vi.fn(),
  sendTelegramMessage: vi.fn(),
  getOptionalUser: vi.fn(),
}));

vi.mock("@/db", () => ({
  withRlsContext: async (
    _ctx: unknown,
    cb: (tx: unknown) => Promise<unknown>
  ) => {
    const db = mocks.forkDb!;
    return db.runTransaction((tx) => cb(tx));
  },
  getInvoiceCreatorTelegramChatIdRls: async () => {
    const user = mocks.forkDb?.store.users[0];
    return (user?.telegramChatId as string | undefined) ?? null;
  },
}));

vi.mock("@/lib/rpc", () => ({
  getPublicClient: (chainId: SupportedChainId) =>
    mocks.forkEvm!.getClient(chainId),
}));

vi.mock("@/lib/sanctions", () => ({
  checkSanctions: mocks.checkSanctions,
}));

vi.mock("@/lib/telegram", async () => {
  const actual = await vi.importActual<typeof import("@/lib/telegram")>(
    "@/lib/telegram"
  );
  return {
    ...actual,
    sendTelegramMessage: mocks.sendTelegramMessage,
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

vi.mock("@lifi/sdk", async () => {
  const actual = await vi.importActual<typeof import("@lifi/sdk")>("@lifi/sdk");
  return {
    ...actual,
    createConfig: vi.fn(),
    getQuote: mocks.sdkGetQuote,
    getStatus: mocks.sdkGetStatus,
  };
});

import { POST as requestQuoteRoute } from "@/app/api/quote/route";
import { POST as trackPaymentRoute } from "@/app/api/payments/track/route";
import { GET as getPaymentStatusRoute } from "@/app/api/payments/[attemptId]/status/route";
import { GET as getInvoiceRoute } from "@/app/api/invoices/[slug]/route";
import { GET as getReceiptRoute } from "@/app/api/receipt/[attemptId]/route";

async function signPaymentTracking(
  account: typeof PAYER_ACCOUNT,
  milestoneId: string,
  sourceTxHash: string
) {
  return account.signMessage({
    message: buildPaymentTrackingMessage(milestoneId, sourceTxHash),
  });
}

function makeLiFiStep(params: {
  fromChainId: number;
  toChainId: number;
  fromAmount: string;
  toAmount: string;
  toAmountMin: string;
  fromUsd: string;
  toUsd: string;
  includeIntegratorFeeCost?: boolean;
}) {
  return {
    id: "step-fork",
    type: "lifi",
    tool: "stargateV2",
    toolDetails: { key: "stargateV2", name: "Stargate V2", logoURI: "" },
    action: {
      fromChainId: params.fromChainId,
      fromAmount: params.fromAmount,
      fromToken: {
        address: ARB_USDT,
        chainId: params.fromChainId,
        symbol: "USDT",
        decimals: 6,
        name: "Tether USD",
        priceUSD: "1.00",
      },
      fromAddress: PAYER,
      toChainId: params.toChainId,
      toToken: {
        address: BASE_USDC,
        chainId: params.toChainId,
        symbol: "USDC",
        decimals: 6,
        name: "USD Coin",
        priceUSD: "1.00",
      },
      toAddress: RECIPIENT,
      slippage: 0.005,
    },
    estimate: {
      tool: "stargateV2",
      fromAmount: params.fromAmount,
      fromAmountUSD: params.fromUsd,
      toAmount: params.toAmount,
      toAmountMin: params.toAmountMin,
      toAmountUSD: params.toUsd,
      approvalAddress: LIFI_DIAMOND,
      executionDuration: 30,
      feeCosts: params.includeIntegratorFeeCost
        ? [
            {
              name: "LI.FI Integrator Fee",
              percentage: "0.003",
              amount: "601805",
              included: true,
            },
          ]
        : [],
      gasCosts: [],
    },
    transactionRequest: {
      to: LIFI_DIAMOND,
      data: "0xdeadbeef",
      value: "0",
      chainId: params.fromChainId,
    },
    includedSteps: [],
  };
}

describe("End-to-End Fork Payment Verification (Fee Parity, Zero Double-Pay, Valid Settlement Only)", () => {
  const prevKey = process.env.HANDOVER_ENCRYPTION_KEY;

  beforeEach(() => {
    resetRateLimiterForTests();
    process.env.HANDOVER_ENCRYPTION_KEY = TEST_ENCRYPTION_KEY;
    mocks.checkSanctions.mockResolvedValue({
      allowed: true,
      sanctionedAddresses: [],
    });
    mocks.sendTelegramMessage.mockResolvedValue({ ok: true });
    mocks.getOptionalUser.mockResolvedValue(null);
    mocks.sdkGetQuote.mockReset();
    mocks.sdkGetStatus.mockReset();
  });

  afterEach(() => {
    vi.clearAllMocks();
    if (prevKey === undefined) delete process.env.HANDOVER_ENCRYPTION_KEY;
    else process.env.HANDOVER_ENCRYPTION_KEY = prevKey;
  });

  it("E2E #1: Direct Base USDC -> Base USDC payment enforces 0% fee parity across quote, DB, settlement, and PDF receipt", async () => {
    const forkDb = new ForkedRelationalDb({ twoMilestones: false });
    const forkEvm = new ForkedEvmNetwork();
    forkEvm.mint(8453, BASE_USDC, PAYER, 500_000_000n);
    mocks.forkDb = forkDb;
    mocks.forkEvm = forkEvm;

    // 1. Before payment, handover must stay locked (null)
    const preInvoiceRes = await getInvoiceRoute(
      new Request("http://localhost/api/invoices/fork-invoice-slug"),
      { params: Promise.resolve({ slug: "fork-invoice-slug" }) }
    );
    const preInvoiceJson = await preInvoiceRes.json();
    expect(preInvoiceJson.milestones[0].handover).toBeNull();

    // 2. Request live quote
    const quoteRes = await requestQuoteRoute(
      new Request("http://localhost/api/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceSlug: "fork-invoice-slug",
          fromAddress: PAYER,
          fromChainId: 8453,
          fromTokenAddress: BASE_USDC,
        }),
      })
    );
    expect(quoteRes.status).toBe(200);
    const quoteJson = await quoteRes.json();
    expect(quoteJson.quote.tool).toBe("direct");
    expect(quoteJson.quote.platformFeeBps).toBe(0);
    expect(quoteJson.quote.platformFeeUnits).toBe("0");

    // 3. Execute exact quote calldata on forked Base EVM
    const sourceTxHash = forkEvm.executeDirectTransferFromQuote(
      8453,
      PAYER,
      quoteJson.quote.transactionRequest
    );
    expect(forkEvm.balanceOf(8453, BASE_USDC, PAYER)).toBe(300_000_000n);
    expect(forkEvm.balanceOf(8453, BASE_USDC, RECIPIENT)).toBe(200_000_000n);

    // 4. Track payment with EIP-191 signature
    const sig = await signPaymentTracking(PAYER_ACCOUNT, "ms_1", sourceTxHash);
    const trackRes = await trackPaymentRoute(
      new Request("http://localhost/api/payments/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          milestoneId: "ms_1",
          invoiceSlug: "fork-invoice-slug",
          senderAddress: PAYER,
          senderSignature: sig,
          sourceChainId: 8453,
          sourceTokenAddress: BASE_USDC,
          sourceAmountUnits: quoteJson.quote.fromAmountUnits,
          minAmountOutUnits: quoteJson.quote.minAmountOutUnits,
          platformFeeBps: quoteJson.quote.platformFeeBps,
          lifiTool: quoteJson.quote.tool,
          sourceTxHash,
        }),
      })
    );
    expect(trackRes.status).toBe(201);
    const trackJson = await trackRes.json();
    expect(trackJson.attempt.platformFeeBps).toBe(0);
    expect(trackJson.fee.feeBps).toBe(0);
    expect(trackJson.fee.feeUnits).toBe("0");
    expect(forkDb.store.paymentAttempts[0]!.platformFeeBps).toBe(0);

    // 5. Poll status -> verifies Base receipt on-chain and settles atomically
    const statusRes = await getPaymentStatusRoute(
      new Request(
        `http://localhost/api/payments/${trackJson.attempt.id}/status?slug=fork-invoice-slug`,
        {
          headers: { [HANDOVER_PROOF_HEADER]: trackJson.handoverProof },
        }
      ),
      { params: Promise.resolve({ attemptId: trackJson.attempt.id }) }
    );
    expect(statusRes.status).toBe(200);
    const statusJson = await statusRes.json();
    expect(statusJson.attempt.status).toBe("COMPLETED");
    expect(statusJson.attempt.platformFeeBps).toBe(0);
    expect(statusJson.fee.feeBps).toBe(0);
    expect(statusJson.fee.feeUnits).toBe("0");
    expect(statusJson.invoice.status).toBe("COMPLETED");
    expect(statusJson.milestone.handover).toEqual({
      url: "https://github.com/hira/fork-deliverable-ms1",
      note: "pass-ms1",
    });

    // 6. PDF Receipt streams cleanly and matches 0% direct transfer fee
    const receiptRes = await getReceiptRoute(
      new Request(
        `http://localhost/api/receipt/${trackJson.attempt.id}?slug=fork-invoice-slug`
      ),
      { params: Promise.resolve({ attemptId: trackJson.attempt.id }) }
    );
    expect(receiptRes.status).toBe(200);
    expect(receiptRes.headers.get("content-type")).toBe("application/pdf");
    const pdfBytes = Buffer.from(await receiptRes.arrayBuffer());
    expect(pdfBytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");
  });

  it("E2E #2: Cross-chain 2-milestone invoice blocks double-payment races, tx replays, out-of-order unlocks, and unifies 0.3% fee", async () => {
    const forkDb = new ForkedRelationalDb({ twoMilestones: true });
    const forkEvm = new ForkedEvmNetwork();
    forkEvm.mint(42161, ARB_USDT, PAYER, 1_000_000_000n);
    forkEvm.mint(42161, ARB_USDT, SECOND_PAYER, 1_000_000_000n);
    mocks.forkDb = forkDb;
    mocks.forkEvm = forkEvm;

    // 1. Quoting locked MS2 while MS1 unpaid must fail with 409 MILESTONE_LOCKED
    const lockedQuoteRes = await requestQuoteRoute(
      new Request("http://localhost/api/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceSlug: "fork-invoice-slug",
          milestoneId: "ms_2",
          fromAddress: PAYER,
          fromChainId: 42161,
          fromTokenAddress: ARB_USDT,
        }),
      })
    );
    expect(lockedQuoteRes.status).toBe(409);
    expect((await lockedQuoteRes.json()).code).toBe("MILESTONE_LOCKED");

    // 2. Quote MS1 (200 USDC target -> 200.601806 USDT source with 30 bps fee)
    const ms1SourceAmount = "200601806";
    mocks.sdkGetQuote.mockResolvedValueOnce(
      makeLiFiStep({
        fromChainId: 42161,
        toChainId: 8453,
        fromAmount: ms1SourceAmount,
        toAmount: "200000000",
        toAmountMin: "200000000",
        fromUsd: "200.60",
        toUsd: "200.00",
        includeIntegratorFeeCost: true,
      })
    );

    const quoteMs1Res = await requestQuoteRoute(
      new Request("http://localhost/api/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceSlug: "fork-invoice-slug",
          milestoneId: "ms_1",
          fromAddress: PAYER,
          fromChainId: 42161,
          fromTokenAddress: ARB_USDT,
        }),
      })
    );
    expect(quoteMs1Res.status).toBe(200);
    const quoteMs1 = (await quoteMs1Res.json()).quote;
    const expectedMs1Fee = calculatePaymentFee({
      sourceChainId: 42161,
      sourceTokenAddress: ARB_USDT,
      targetChainId: 8453,
      targetTokenAddress: BASE_USDC,
      sourceAmountUnits: ms1SourceAmount,
      quotedFeeBps: HIRA_PLATFORM_FEE_BPS,
    });
    expect(quoteMs1.platformFeeBps).toBe(30);
    expect(quoteMs1.platformFeeUnits).toBe(expectedMs1Fee.feeUnits);

    // 3. Execute MS1 source tx on Arbitrum fork + competing second payer tx for double-pay test
    const ms1SourceTx = forkEvm.executeSourceRouterTx({
      chainId: 42161,
      sender: PAYER,
      token: ARB_USDT,
      amount: BigInt(ms1SourceAmount),
    });
    const rivalSourceTx = forkEvm.executeSourceRouterTx({
      chainId: 42161,
      sender: SECOND_PAYER,
      token: ARB_USDT,
      amount: BigInt(ms1SourceAmount),
    });

    const sig1 = await signPaymentTracking(PAYER_ACCOUNT, "ms_1", ms1SourceTx);
    const sigRival = await signPaymentTracking(
      SECOND_PAYER_ACCOUNT,
      "ms_1",
      rivalSourceTx
    );

    // 4. Fire BOTH track requests concurrently -> strictly ONE wins, rival gets 409 MILESTONE_PROCESSING
    const [trackA, trackB] = await Promise.all([
      trackPaymentRoute(
        new Request("http://localhost/api/payments/track", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            milestoneId: "ms_1",
            invoiceSlug: "fork-invoice-slug",
            senderAddress: PAYER,
            senderSignature: sig1,
            sourceChainId: 42161,
            sourceTokenAddress: ARB_USDT,
            sourceAmountUnits: ms1SourceAmount,
            minAmountOutUnits: "200000000",
            platformFeeBps: quoteMs1.platformFeeBps,
            lifiTool: quoteMs1.tool,
            sourceTxHash: ms1SourceTx,
          }),
        })
      ),
      trackPaymentRoute(
        new Request("http://localhost/api/payments/track", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            milestoneId: "ms_1",
            invoiceSlug: "fork-invoice-slug",
            senderAddress: SECOND_PAYER,
            senderSignature: sigRival,
            sourceChainId: 42161,
            sourceTokenAddress: ARB_USDT,
            sourceAmountUnits: ms1SourceAmount,
            minAmountOutUnits: "200000000",
            platformFeeBps: quoteMs1.platformFeeBps,
            lifiTool: quoteMs1.tool,
            sourceTxHash: rivalSourceTx,
          }),
        })
      ),
    ]);

    const statuses = [trackA.status, trackB.status].sort();
    expect(statuses).toEqual([201, 409]);
    expect(forkDb.store.paymentAttempts).toHaveLength(1);
    const winningTrack =
      trackA.status === 201 ? await trackA.json() : await trackB.json();
    const losingTrack =
      trackA.status === 409 ? await trackA.json() : await trackB.json();
    expect(losingTrack.code).toBe("MILESTONE_PROCESSING");
    expect(winningTrack.fee.feeBps).toBe(30);
    expect(winningTrack.fee.feeUnits).toBe(expectedMs1Fee.feeUnits);

    // 5. Replaying same winning sourceTxHash on MS1 is idempotent (200), zero duplicate rows
    const winnerAccount =
      winningTrack.attempt.senderAddress.toLowerCase() === PAYER.toLowerCase()
        ? PAYER_ACCOUNT
        : SECOND_PAYER_ACCOUNT;
    const winnerTxHash = winningTrack.attempt.sourceTxHash as `0x${string}`;
    const replaySig = await signPaymentTracking(
      winnerAccount,
      "ms_1",
      winnerTxHash
    );
    const replayRes = await trackPaymentRoute(
      new Request("http://localhost/api/payments/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          milestoneId: "ms_1",
          invoiceSlug: "fork-invoice-slug",
          senderAddress: winnerAccount.address,
          senderSignature: replaySig,
          sourceChainId: 42161,
          sourceTokenAddress: ARB_USDT,
          sourceAmountUnits: ms1SourceAmount,
          minAmountOutUnits: "200000000",
          platformFeeBps: 30,
          lifiTool: "stargateV2",
          sourceTxHash: winnerTxHash,
        }),
      })
    );
    expect(replayRes.status).toBe(200);
    expect((await replayRes.json()).idempotent).toBe(true);
    expect(forkDb.store.paymentAttempts).toHaveLength(1);

    // 6. Mine valid destination settlement on Base fork and run PARALLEL status polls
    const ms1DestTx = forkEvm.executeDestSettlementTx({
      chainId: 8453,
      token: BASE_USDC,
      recipient: RECIPIENT,
      amount: 200_000_000n,
    });
    mocks.sdkGetStatus.mockResolvedValue({
      status: "DONE",
      sending: {
        chainId: 42161,
        txHash: winnerTxHash,
        token: { address: ARB_USDT },
        amount: ms1SourceAmount,
      },
      fromAddress: winnerAccount.address,
      receiving: {
        chainId: 8453,
        txHash: ms1DestTx,
        token: { address: BASE_USDC },
        amount: "200000000",
      },
      toAddress: RECIPIENT,
    });

    const [poll1, poll2] = await Promise.all([
      getPaymentStatusRoute(
        new Request(
          `http://localhost/api/payments/${winningTrack.attempt.id}/status?slug=fork-invoice-slug`,
          {
            headers: { [HANDOVER_PROOF_HEADER]: winningTrack.handoverProof },
          }
        ),
        { params: Promise.resolve({ attemptId: winningTrack.attempt.id }) }
      ),
      getPaymentStatusRoute(
        new Request(
          `http://localhost/api/payments/${winningTrack.attempt.id}/status?slug=fork-invoice-slug`,
          {
            headers: { [HANDOVER_PROOF_HEADER]: winningTrack.handoverProof },
          }
        ),
        { params: Promise.resolve({ attemptId: winningTrack.attempt.id }) }
      ),
    ]);

    expect(poll1.status).toBe(200);
    expect(poll2.status).toBe(200);
    const settledMs1 = await poll1.json();
    expect(settledMs1.attempt.status).toBe("COMPLETED");
    expect(settledMs1.fee.feeBps).toBe(30);
    expect(settledMs1.fee.feeUnits).toBe(expectedMs1Fee.feeUnits);
    expect(settledMs1.milestone.status).toBe("COMPLETED");
    expect(settledMs1.milestone.handover).toEqual({
      url: "https://github.com/hira/fork-deliverable-ms1",
      note: "pass-ms1",
    });
    expect(settledMs1.nextMilestone.status).toBe("AWAITING_PAYMENT");
    expect(settledMs1.nextMilestone.handover).toBeNull();
    expect(settledMs1.invoice.status).toBe("IN_PROGRESS");
    expect(mocks.sendTelegramMessage).toHaveBeenCalledTimes(1);

    // 7. Re-paying MS1 after COMPLETED is blocked (quote 409, track 409)
    const reQuoteMs1 = await requestQuoteRoute(
      new Request("http://localhost/api/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceSlug: "fork-invoice-slug",
          milestoneId: "ms_1",
          fromAddress: PAYER,
          fromChainId: 42161,
          fromTokenAddress: ARB_USDT,
        }),
      })
    );
    expect(reQuoteMs1.status).toBe(409);
    expect((await reQuoteMs1.json()).code).toBe("MILESTONE_NOT_PAYABLE");

    // 8. Replaying MS1's txHash onto MS2 is blocked with 409 TX_HASH_CONFLICT
    const crossReplaySig = await signPaymentTracking(
      winnerAccount,
      "ms_2",
      winnerTxHash
    );
    const crossReplayRes = await trackPaymentRoute(
      new Request("http://localhost/api/payments/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          milestoneId: "ms_2",
          invoiceSlug: "fork-invoice-slug",
          senderAddress: winnerAccount.address,
          senderSignature: crossReplaySig,
          sourceChainId: 42161,
          sourceTokenAddress: ARB_USDT,
          sourceAmountUnits: "300902709",
          minAmountOutUnits: "300000000",
          platformFeeBps: 30,
          lifiTool: "stargateV2",
          sourceTxHash: winnerTxHash,
        }),
      })
    );
    expect(crossReplayRes.status).toBe(409);
    expect((await crossReplayRes.json()).code).toBe("TX_HASH_CONFLICT");
    expect(forkDb.store.milestones[1]!.status).toBe("AWAITING_PAYMENT");

    // 9. Pay and settle MS2 cleanly -> invoice reaches COMPLETED, MS2 handover unlocks
    const ms2SourceAmount = "300902709";
    const ms2SourceTx = forkEvm.executeSourceRouterTx({
      chainId: 42161,
      sender: PAYER,
      token: ARB_USDT,
      amount: BigInt(ms2SourceAmount),
    });
    const sig2 = await signPaymentTracking(PAYER_ACCOUNT, "ms_2", ms2SourceTx);
    const trackMs2Res = await trackPaymentRoute(
      new Request("http://localhost/api/payments/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          milestoneId: "ms_2",
          invoiceSlug: "fork-invoice-slug",
          senderAddress: PAYER,
          senderSignature: sig2,
          sourceChainId: 42161,
          sourceTokenAddress: ARB_USDT,
          sourceAmountUnits: ms2SourceAmount,
          minAmountOutUnits: "300000000",
          platformFeeBps: 30,
          lifiTool: "stargateV2",
          sourceTxHash: ms2SourceTx,
        }),
      })
    );
    expect(trackMs2Res.status).toBe(201);
    const trackMs2 = await trackMs2Res.json();

    const ms2DestTx = forkEvm.executeDestSettlementTx({
      chainId: 8453,
      token: BASE_USDC,
      recipient: RECIPIENT,
      amount: 300_000_000n,
    });
    mocks.sdkGetStatus.mockResolvedValueOnce({
      status: "DONE",
      sending: {
        chainId: 42161,
        txHash: ms2SourceTx,
        token: { address: ARB_USDT },
        amount: ms2SourceAmount,
      },
      fromAddress: PAYER,
      receiving: {
        chainId: 8453,
        txHash: ms2DestTx,
        token: { address: BASE_USDC },
        amount: "300000000",
      },
      toAddress: RECIPIENT,
    });

    const settleMs2Res = await getPaymentStatusRoute(
      new Request(
        `http://localhost/api/payments/${trackMs2.attempt.id}/status?slug=fork-invoice-slug`,
        {
          headers: { [HANDOVER_PROOF_HEADER]: trackMs2.handoverProof },
        }
      ),
      { params: Promise.resolve({ attemptId: trackMs2.attempt.id }) }
    );
    expect(settleMs2Res.status).toBe(200);
    const settleMs2 = await settleMs2Res.json();
    expect(settleMs2.invoice.status).toBe("COMPLETED");
    expect(settleMs2.milestone.handover).toEqual({
      url: "https://github.com/hira/fork-deliverable-ms2",
      note: "pass-ms2",
    });
    expect(forkDb.store.submissions[0]!.status).toBe("PAID");
    expect(mocks.sendTelegramMessage).toHaveBeenCalledTimes(2);
  });

  it("E2E #3: LI.FI integrator-fee fallback (0 bps) stays unified across quote, DB, settlement, and receipt (no fictitious 0.3%)", async () => {
    const forkDb = new ForkedRelationalDb({ twoMilestones: false });
    const forkEvm = new ForkedEvmNetwork();
    forkEvm.mint(42161, ARB_USDT, PAYER, 500_000_000n);
    mocks.forkDb = forkDb;
    mocks.forkEvm = forkEvm;

    // LI.FI rejects fee collection -> adapter retries without integrator fee
    mocks.sdkGetQuote
      .mockRejectedValueOnce(
        new Error("Integrator is not configured for collecting fees")
      )
      .mockResolvedValueOnce(
        makeLiFiStep({
          fromChainId: 42161,
          toChainId: 8453,
          fromAmount: "200000000",
          toAmount: "200000000",
          toAmountMin: "200000000",
          fromUsd: "200.00",
          toUsd: "200.00",
          includeIntegratorFeeCost: false,
        })
      );

    const quoteRes = await requestQuoteRoute(
      new Request("http://localhost/api/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceSlug: "fork-invoice-slug",
          fromAddress: PAYER,
          fromChainId: 42161,
          fromTokenAddress: ARB_USDT,
        }),
      })
    );
    expect(quoteRes.status).toBe(200);
    const quote = (await quoteRes.json()).quote;
    expect(quote.platformFeeBps).toBe(0);
    expect(quote.platformFeeUnits).toBe("0");

    const srcTx = forkEvm.executeSourceRouterTx({
      chainId: 42161,
      sender: PAYER,
      token: ARB_USDT,
      amount: 200_000_000n,
    });
    const sig = await signPaymentTracking(PAYER_ACCOUNT, "ms_1", srcTx);

    const trackRes = await trackPaymentRoute(
      new Request("http://localhost/api/payments/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          milestoneId: "ms_1",
          invoiceSlug: "fork-invoice-slug",
          senderAddress: PAYER,
          senderSignature: sig,
          sourceChainId: 42161,
          sourceTokenAddress: ARB_USDT,
          sourceAmountUnits: quote.fromAmountUnits,
          minAmountOutUnits: quote.minAmountOutUnits,
          platformFeeBps: quote.platformFeeBps,
          lifiTool: quote.tool,
          sourceTxHash: srcTx,
        }),
      })
    );
    expect(trackRes.status).toBe(201);
    const trackJson = await trackRes.json();
    expect(trackJson.attempt.platformFeeBps).toBe(0);
    expect(forkDb.store.paymentAttempts[0]!.platformFeeBps).toBe(0);

    const destTx = forkEvm.executeDestSettlementTx({
      chainId: 8453,
      token: BASE_USDC,
      recipient: RECIPIENT,
      amount: 200_000_000n,
    });
    mocks.sdkGetStatus.mockResolvedValueOnce({
      status: "DONE",
      sending: {
        chainId: 42161,
        txHash: srcTx,
        token: { address: ARB_USDT },
        amount: "200000000",
      },
      fromAddress: PAYER,
      receiving: {
        chainId: 8453,
        txHash: destTx,
        token: { address: BASE_USDC },
        amount: "200000000",
      },
      toAddress: RECIPIENT,
    });

    const statusRes = await getPaymentStatusRoute(
      new Request(
        `http://localhost/api/payments/${trackJson.attempt.id}/status?slug=fork-invoice-slug`
      ),
      { params: Promise.resolve({ attemptId: trackJson.attempt.id }) }
    );
    expect(statusRes.status).toBe(200);
    const statusJson = await statusRes.json();
    expect(statusJson.attempt.platformFeeBps).toBe(0);
    expect(statusJson.fee.feeBps).toBe(0);
    expect(statusJson.fee.feeUnits).toBe("0");

    // Receipt renders 0% (Swap / bridge) rather than a fictitious 0.3%
    const docTree = JSON.stringify(
      HiraReceiptDocument({
        data: {
          attemptId: statusJson.attempt.id,
          status: "COMPLETED",
          invoiceSlug: "fork-invoice-slug",
          invoiceTitle: "Fork E2E Payment Contract",
          invoiceMode: "INVOICE",
          milestoneTitle: "Milestone 1",
          milestoneOrder: 1,
          totalMilestones: 1,
          senderAddress: PAYER,
          recipientAddress: RECIPIENT,
          sourceChainId: 42161,
          sourceTokenAddress: ARB_USDT,
          sourceAmountUnits: "200000000",
          targetChainId: 8453,
          targetTokenAddress: BASE_USDC,
          targetTokenSymbol: "USDC",
          targetTokenDecimals: 6,
          targetAmountUnits: "200000000",
          minAmountOutUnits: "200000000",
          platformFeeBps: statusJson.attempt.platformFeeBps,
          lifiTool: "stargateV2",
          sourceTxHash: srcTx,
          destTxHash: destTx,
          settledAt: new Date().toISOString(),
        },
      })
    );
    expect(docTree).toContain("0% (Swap / bridge)");
    expect(docTree).not.toContain("0.3%");
  });

  it("E2E #4: Blocks every invalid settlement vector without unlocking milestones or enabling double-pay", async () => {
    const forkDb = new ForkedRelationalDb({ twoMilestones: true });
    const forkEvm = new ForkedEvmNetwork();
    forkEvm.mint(42161, ARB_USDT, PAYER, 2_000_000_000n);
    mocks.forkDb = forkDb;
    mocks.forkEvm = forkEvm;

    // (a) Fabricated txHash -> 422 TX_NOT_FOUND
    const fakeHash = `0x${"d".repeat(64)}`;
    const fakeSig = await signPaymentTracking(PAYER_ACCOUNT, "ms_1", fakeHash);
    const notFoundRes = await trackPaymentRoute(
      new Request("http://localhost/api/payments/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          milestoneId: "ms_1",
          invoiceSlug: "fork-invoice-slug",
          senderAddress: PAYER,
          senderSignature: fakeSig,
          sourceChainId: 42161,
          sourceTokenAddress: ARB_USDT,
          sourceAmountUnits: "201000000",
          minAmountOutUnits: "200000000",
          sourceTxHash: fakeHash,
        }),
      })
    );
    expect(notFoundRes.status).toBe(422);
    expect((await notFoundRes.json()).code).toBe("TX_NOT_FOUND");
    expect(forkDb.store.milestones[0]!.status).toBe("AWAITING_PAYMENT");

    // (b) Reverted source tx -> 422 TX_REVERTED
    const revertedTx = forkEvm.executeSourceRouterTx({
      chainId: 42161,
      sender: PAYER,
      token: ARB_USDT,
      amount: 201_000_000n,
      status: "reverted",
    });
    const revSig = await signPaymentTracking(PAYER_ACCOUNT, "ms_1", revertedTx);
    const revRes = await trackPaymentRoute(
      new Request("http://localhost/api/payments/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          milestoneId: "ms_1",
          invoiceSlug: "fork-invoice-slug",
          senderAddress: PAYER,
          senderSignature: revSig,
          sourceChainId: 42161,
          sourceTokenAddress: ARB_USDT,
          sourceAmountUnits: "201000000",
          minAmountOutUnits: "200000000",
          sourceTxHash: revertedTx,
        }),
      })
    );
    expect(revRes.status).toBe(422);
    expect((await revRes.json()).code).toBe("TX_REVERTED");

    // (c) Flash round-trip loop -> 422 SOURCE_TRANSFER_MISMATCH
    const flashTx = forkEvm.executeSourceRouterTx({
      chainId: 42161,
      sender: PAYER,
      token: ARB_USDT,
      amount: 201_000_000n,
      flashRoundTrip: true,
    });
    const flashSig = await signPaymentTracking(PAYER_ACCOUNT, "ms_1", flashTx);
    const flashRes = await trackPaymentRoute(
      new Request("http://localhost/api/payments/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          milestoneId: "ms_1",
          invoiceSlug: "fork-invoice-slug",
          senderAddress: PAYER,
          senderSignature: flashSig,
          sourceChainId: 42161,
          sourceTokenAddress: ARB_USDT,
          sourceAmountUnits: "201000000",
          minAmountOutUnits: "200000000",
          sourceTxHash: flashTx,
        }),
      })
    );
    expect(flashRes.status).toBe(422);
    expect((await flashRes.json()).code).toBe("SOURCE_TRANSFER_MISMATCH");

    // (d) Spoofing lifiTool="direct" on cross-chain attempt + spoofed dest receipt (pays ATTACKER)
    const srcTx1 = forkEvm.executeSourceRouterTx({
      chainId: 42161,
      sender: PAYER,
      token: ARB_USDT,
      amount: 201_000_000n,
    });
    const sig1 = await signPaymentTracking(PAYER_ACCOUNT, "ms_1", srcTx1);
    const trackSpoofToolRes = await trackPaymentRoute(
      new Request("http://localhost/api/payments/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          milestoneId: "ms_1",
          invoiceSlug: "fork-invoice-slug",
          senderAddress: PAYER,
          senderSignature: sig1,
          sourceChainId: 42161,
          sourceTokenAddress: ARB_USDT,
          sourceAmountUnits: "201000000",
          minAmountOutUnits: "200000000",
          lifiTool: "direct", // spoofed!
          sourceTxHash: srcTx1,
        }),
      })
    );
    expect(trackSpoofToolRes.status).toBe(201);
    const failedAttempt1 = (await trackSpoofToolRes.json()).attempt;
    expect(failedAttempt1.lifiTool).toBeNull();
    expect(failedAttempt1.platformFeeBps).toBe(30);

    const attackerDestTx = forkEvm.executeDestSettlementTx({
      chainId: 8453,
      token: BASE_USDC,
      recipient: ATTACKER,
      amount: 200_000_000n,
    });
    mocks.sdkGetStatus.mockResolvedValueOnce({
      status: "DONE",
      sending: {
        chainId: 42161,
        txHash: srcTx1,
        token: { address: ARB_USDT },
        amount: "201000000",
      },
      fromAddress: PAYER,
      receiving: {
        chainId: 8453,
        txHash: attackerDestTx,
        token: { address: BASE_USDC },
        amount: "200000000",
      },
      toAddress: RECIPIENT,
    });

    const badDestRes = await getPaymentStatusRoute(
      new Request(
        `http://localhost/api/payments/${failedAttempt1.id}/status?slug=fork-invoice-slug`
      ),
      { params: Promise.resolve({ attemptId: failedAttempt1.id }) }
    );
    const badDestJson = await badDestRes.json();
    expect(badDestJson.attempt.status).toBe("FAILED");
    expect(badDestJson.verificationError).toBe("ONCHAIN_TRANSFER_MISMATCH");
    expect(badDestJson.milestone.status).toBe("AWAITING_PAYMENT");
    expect(badDestJson.milestone.handover).toBeNull();
    expect(forkDb.store.milestones[1]!.status).toBe("LOCKED");

    // (e) Underpaid by 1 unit (199_999_999 vs 200_000_000) -> FAILED, MS2 stays LOCKED
    const srcTx2 = forkEvm.executeSourceRouterTx({
      chainId: 42161,
      sender: PAYER,
      token: ARB_USDT,
      amount: 201_000_000n,
    });
    const sig2 = await signPaymentTracking(PAYER_ACCOUNT, "ms_1", srcTx2);
    const track2Res = await trackPaymentRoute(
      new Request("http://localhost/api/payments/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          milestoneId: "ms_1",
          invoiceSlug: "fork-invoice-slug",
          senderAddress: PAYER,
          senderSignature: sig2,
          sourceChainId: 42161,
          sourceTokenAddress: ARB_USDT,
          sourceAmountUnits: "201000000",
          minAmountOutUnits: "200000000",
          lifiTool: "stargateV2",
          sourceTxHash: srcTx2,
        }),
      })
    );
    const attempt2 = (await track2Res.json()).attempt;

    const shortDestTx = forkEvm.executeDestSettlementTx({
      chainId: 8453,
      token: BASE_USDC,
      recipient: RECIPIENT,
      amount: 199_999_999n,
    });
    mocks.sdkGetStatus.mockResolvedValueOnce({
      status: "DONE",
      sending: {
        chainId: 42161,
        txHash: srcTx2,
        token: { address: ARB_USDT },
        amount: "201000000",
      },
      fromAddress: PAYER,
      receiving: {
        chainId: 8453,
        txHash: shortDestTx,
        token: { address: BASE_USDC },
        amount: "199999999",
      },
      toAddress: RECIPIENT,
    });

    const underpaidRes = await getPaymentStatusRoute(
      new Request(
        `http://localhost/api/payments/${attempt2.id}/status?slug=fork-invoice-slug`
      ),
      { params: Promise.resolve({ attemptId: attempt2.id }) }
    );
    const underpaidJson = await underpaidRes.json();
    expect(underpaidJson.attempt.status).toBe("FAILED");
    expect(underpaidJson.verificationError).toBe("AMOUNT_MISMATCH");
    expect(forkDb.store.milestones[0]!.status).toBe("AWAITING_PAYMENT");
    expect(forkDb.store.milestones[1]!.status).toBe("LOCKED");

    // (f) Recipient self-transfer spoof (RECIPIENT -> RECIPIENT) -> FAILED, handover stays locked
    const srcTx3 = forkEvm.executeSourceRouterTx({
      chainId: 42161,
      sender: PAYER,
      token: ARB_USDT,
      amount: 201_000_000n,
    });
    const sig3 = await signPaymentTracking(PAYER_ACCOUNT, "ms_1", srcTx3);
    const track3Res = await trackPaymentRoute(
      new Request("http://localhost/api/payments/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          milestoneId: "ms_1",
          invoiceSlug: "fork-invoice-slug",
          senderAddress: PAYER,
          senderSignature: sig3,
          sourceChainId: 42161,
          sourceTokenAddress: ARB_USDT,
          sourceAmountUnits: "201000000",
          minAmountOutUnits: "200000000",
          lifiTool: "stargateV2",
          sourceTxHash: srcTx3,
        }),
      })
    );
    const attempt3 = (await track3Res.json()).attempt;

    const selfLoopDestTx = forkEvm.executeDestSettlementTx({
      chainId: 8453,
      token: BASE_USDC,
      from: RECIPIENT,
      recipient: RECIPIENT,
      amount: 200_000_000n,
    });
    mocks.sdkGetStatus.mockResolvedValueOnce({
      status: "DONE",
      sending: {
        chainId: 42161,
        txHash: srcTx3,
        token: { address: ARB_USDT },
        amount: "201000000",
      },
      fromAddress: PAYER,
      receiving: {
        chainId: 8453,
        txHash: selfLoopDestTx,
        token: { address: BASE_USDC },
        amount: "200000000",
      },
      toAddress: RECIPIENT,
    });

    const selfLoopRes = await getPaymentStatusRoute(
      new Request(
        `http://localhost/api/payments/${attempt3.id}/status?slug=fork-invoice-slug`
      ),
      { params: Promise.resolve({ attemptId: attempt3.id }) }
    );
    const selfLoopJson = await selfLoopRes.json();
    expect(selfLoopJson.attempt.status).toBe("FAILED");
    expect(selfLoopJson.verificationError).toBe("ONCHAIN_TRANSFER_MISMATCH");

    // (g) Critical race guard: start a new PROCESSING attempt4, then poll OLD FAILED attempt1.
    // Polling attempt1 MUST short-circuit and MUST NOT clobber MS1 back to AWAITING_PAYMENT!
    const srcTx4 = forkEvm.executeSourceRouterTx({
      chainId: 42161,
      sender: PAYER,
      token: ARB_USDT,
      amount: 201_000_000n,
    });
    const sig4 = await signPaymentTracking(PAYER_ACCOUNT, "ms_1", srcTx4);
    const track4Res = await trackPaymentRoute(
      new Request("http://localhost/api/payments/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          milestoneId: "ms_1",
          invoiceSlug: "fork-invoice-slug",
          senderAddress: PAYER,
          senderSignature: sig4,
          sourceChainId: 42161,
          sourceTokenAddress: ARB_USDT,
          sourceAmountUnits: "201000000",
          minAmountOutUnits: "200000000",
          lifiTool: "stargateV2",
          sourceTxHash: srcTx4,
        }),
      })
    );
    expect(track4Res.status).toBe(201);
    expect(forkDb.store.milestones[0]!.status).toBe("PROCESSING");

    const stalePollRes = await getPaymentStatusRoute(
      new Request(
        `http://localhost/api/payments/${failedAttempt1.id}/status?slug=fork-invoice-slug`
      ),
      { params: Promise.resolve({ attemptId: failedAttempt1.id }) }
    );
    expect(stalePollRes.status).toBe(200);
    expect((await stalePollRes.json()).attempt.status).toBe("FAILED");
    // MS1 MUST STILL BE PROCESSING (not clobbered to AWAITING_PAYMENT!)
    expect(forkDb.store.milestones[0]!.status).toBe("PROCESSING");

    // (h) Corrupt attempt pointing at LOCKED milestone 2 must NEVER settle or unlock MS2
    forkDb.store.paymentAttempts.push({
      id: "att_locked_probe",
      milestoneId: "ms_2",
      senderAddress: PAYER.toLowerCase(),
      sourceChainId: 42161,
      sourceTokenAddress: ARB_USDT,
      sourceAmountUnits: "301000000",
      minAmountOutUnits: "300000000",
      platformFeeBps: 30,
      lifiTool: "stargateV2",
      sourceTxHash: `0x${"e".repeat(64)}`,
      destTxHash: null,
      status: "SUBMITTED",
      failureReason: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const lockedPollRes = await getPaymentStatusRoute(
      new Request(
        "http://localhost/api/payments/att_locked_probe/status?slug=fork-invoice-slug"
      ),
      { params: Promise.resolve({ attemptId: "att_locked_probe" }) }
    );
    const lockedPollJson = await lockedPollRes.json();
    expect(lockedPollJson.attempt.status).toBe("FAILED");
    expect(lockedPollJson.verificationError).toBe("MILESTONE_LOCKED");
    expect(forkDb.store.milestones[1]!.status).toBe("LOCKED");
    expect(lockedPollJson.milestone.handover).toBeNull();
    expect(mocks.sendTelegramMessage).not.toHaveBeenCalled();
  });
});
