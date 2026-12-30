import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { invoices, milestones, paymentAttempts } from "@/db/schema";
import {
  buildMilestoneHandoverAad,
  createHandoverProofToken,
  encryptHandover,
  HANDOVER_PROOF_HEADER,
  verifyHandoverProofToken,
} from "@/lib/crypto";
import { resetRateLimiterForTests } from "@/lib/rate-limit";
import { formatWalletError } from "@/lib/wallet-errors";

const TEST_KEY =
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

const CREATOR_USER = {
  id: "user_creator",
  privyUserId: "privy_creator",
  walletAddress: "0x1111111111111111111111111111111111111111",
};

const OTHER_USER = {
  id: "user_other",
  privyUserId: "privy_other",
  walletAddress: "0x3333333333333333333333333333333333333333",
};

const PAYER_WALLET = "0xAbCdEf0123456789aBcDeF0123456789AbCdEf01";
const SOURCE_TX_HASH = `0x${"a".repeat(64)}`;

let currentAuthUser: typeof CREATOR_USER | null = CREATOR_USER;

vi.mock("@/lib/auth", () => ({
  AuthError: class AuthError extends Error {
    status: number;
    constructor(message: string, status = 401) {
      super(message);
      this.status = status;
    }
  },
  getOrCreateAuthenticatedUser: vi.fn(async () => {
    if (!currentAuthUser) {
      const err = new Error("Unauthorized") as Error & { status: number };
      err.status = 401;
      throw err;
    }
    return currentAuthUser;
  }),
}));

vi.mock("@/app/api/opportunities/_lib", () => ({
  getOptionalUser: vi.fn(async () => null),
}));

type Row = Record<string, unknown>;

let activeStore: {
  invoices: Row[];
  milestones: Row[];
  paymentAttempts: Row[];
};

vi.mock("@/db", () => {
  const mockDb = () => ({
    select: () => ({
      from: (table: unknown) => {
        const list =
          table === invoices
            ? activeStore.invoices
            : table === milestones
              ? activeStore.milestones
              : table === paymentAttempts
                ? activeStore.paymentAttempts
                : [];
        const chain = {
          where: () => chain,
          orderBy: () => chain,
          limit: (n: number) => Promise.resolve(list.slice(0, n)),
          then: (resolve: (rows: Row[]) => void) => resolve([...list]),
        };
        return chain;
      },
    }),
    update: (table: unknown) => ({
      set: (values: Row) => ({
        where: () => ({
          returning: () => {
            if (table === invoices && activeStore.invoices[0]) {
              activeStore.invoices[0] = {
                ...activeStore.invoices[0],
                ...values,
              };
              return Promise.resolve([activeStore.invoices[0]]);
            }
            return Promise.resolve([]);
          },
        }),
      }),
    }),
  });
  return {
    withRlsContext: async (
      _ctx: unknown,
      cb: (tx: unknown) => Promise<unknown>
    ) => cb(mockDb()),
  };
});

describe("formatWalletError (Task 3.1)", () => {
  it("maps wallet user rejection cleanly by context", () => {
    const err = Object.assign(
      new Error(
        "User rejected the request. Details: MetaMask Tx Signature: User denied transaction signature. Version: viem@2.21.0"
      ),
      { name: "UserRejectedRequestError", code: 4001 }
    );

    expect(formatWalletError(err, "approve")).toContain("approval was cancelled");
    expect(formatWalletError(err, "pay")).toContain("Payment was cancelled");
    expect(formatWalletError(err, "sign")).toContain(
      "Verification signature was cancelled"
    );
    expect(formatWalletError(err, "switch_chain")).toContain(
      "Network switch was cancelled"
    );
    expect(formatWalletError(err, "pay")).not.toContain("viem@");
  });

  it("maps insufficient native gas errors into actionable guidance", () => {
    const err = Object.assign(
      new Error(
        "insufficient funds for gas * price + value: have 0 want 21000000000000"
      ),
      { name: "InsufficientFundsError" }
    );
    const msg = formatWalletError(err, "pay");
    expect(msg).toContain("Not enough native gas token");
    expect(msg).not.toContain("21000000000000");
  });

  it("maps ERC-20 insufficient balance errors", () => {
    const err = new Error(
      "Execution reverted: ERC20: transfer amount exceeds balance"
    );
    expect(formatWalletError(err, "pay")).toContain(
      "does not hold enough of this token"
    );
  });

  it("strips verbose viem calldata/request arguments and returns a clean fallback", () => {
    const rawViemErr = new Error(
      "Unknown RPC error\nRequest Arguments:\n  from: 0x1234567890abcdef1234567890abcdef12345678\n  data: 0xa9059cbb0000000000000000000000002222222222222222222222222222222222222222\nDocs: https://viem.sh/docs\nVersion: viem@2.21.0"
    );
    const msg = formatWalletError(rawViemErr, "pay");
    expect(msg).not.toContain("Request Arguments");
    expect(msg).not.toContain("0xa9059cbb");
    expect(msg).not.toContain("viem@");
  });

  it("preserves clean application-level error messages", () => {
    const appErr = new Error("Session expired. Sign in again before sending.");
    expect(formatWalletError(appErr, "pay")).toBe(
      "Session expired. Sign in again before sending."
    );
  });
});

describe("guest handover proof tokens & invoice slug routes (Tasks 3.1 & 3.2)", () => {
  const originalKey = process.env.HANDOVER_ENCRYPTION_KEY;

  beforeEach(() => {
    process.env.HANDOVER_ENCRYPTION_KEY = TEST_KEY;
    resetRateLimiterForTests();
    currentAuthUser = CREATOR_USER;

    const encrypted = encryptHandover(
      JSON.stringify({
        url: "https://github.com/hira/master-deliverable",
        note: "access-code-99",
      }),
      { keyHex: TEST_KEY, aad: buildMilestoneHandoverAad("ms_1") }
    );

    activeStore = {
      invoices: [
        {
          id: "inv_1",
          slug: "inv_slug_1",
          creatorId: CREATOR_USER.id,
          opportunityId: "opp_1",
          mode: "INVOICE",
          paymentType: "FULL",
          title: "Bounty Winner Payout",
          description: null,
          recipientAddress: "0x2222222222222222222222222222222222222222",
          targetChainId: 8453,
          targetTokenAddress: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
          targetTokenSymbol: "USDC",
          targetTokenDecimals: 6,
          totalAmountUnits: "500000000",
          status: "COMPLETED",
          createdAt: new Date(Date.now() - 60_000),
          expiresAt: new Date(Date.now() + 86_400_000),
        },
      ],
      milestones: [
        {
          id: "ms_1",
          invoiceId: "inv_1",
          sequenceOrder: 1,
          title: "Winner Settlement",
          amountUnits: "500000000",
          status: "COMPLETED",
          handoverCiphertext: encrypted.ciphertext,
          handoverIv: encrypted.iv,
          handoverAuthTag: encrypted.authTag,
          unlockedAt: new Date(),
        },
      ],
      paymentAttempts: [
        {
          id: "att_1",
          milestoneId: "ms_1",
          senderAddress: PAYER_WALLET.toLowerCase(),
          sourceChainId: 8453,
          sourceTokenAddress: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
          sourceAmountUnits: "500000000",
          minAmountOutUnits: "500000000",
          platformFeeBps: 0,
          lifiTool: "direct",
          sourceTxHash: SOURCE_TX_HASH,
          destTxHash: SOURCE_TX_HASH,
          status: "COMPLETED",
          failureReason: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
    };
  });

  afterEach(() => {
    if (originalKey === undefined) {
      delete process.env.HANDOVER_ENCRYPTION_KEY;
    } else {
      process.env.HANDOVER_ENCRYPTION_KEY = originalKey;
    }
  });

  it("verifies a valid handover proof token and rejects mismatches or tampering", () => {
    const claims = {
      slug: "inv_slug_1",
      milestoneId: "ms_1",
      senderAddress: PAYER_WALLET,
      sourceTxHash: SOURCE_TX_HASH,
    };
    const token = createHandoverProofToken(claims, { keyHex: TEST_KEY });

    expect(
      verifyHandoverProofToken(
        token,
        {
          ...claims,
          senderAddress: claims.senderAddress.toLowerCase(),
          sourceTxHash: claims.sourceTxHash.toUpperCase(),
        },
        { keyHex: TEST_KEY }
      )
    ).toBe(true);

    expect(
      verifyHandoverProofToken(
        token,
        { ...claims, milestoneId: "ms_2" },
        { keyHex: TEST_KEY }
      )
    ).toBe(false);

    const tampered = `${token.slice(0, -1)}${token.endsWith("0") ? "1" : "0"}`;
    expect(
      verifyHandoverProofToken(tampered, claims, { keyHex: TEST_KEY })
    ).toBe(false);
  });

  it("unlocks opportunity handover on GET /api/invoices/[slug] for verified guest payer proof while blocking strangers", async () => {
    const { GET } = await import("@/app/api/invoices/[slug]/route");

    // 1. Stranger without proof cannot decrypt opportunity-linked handover
    const strangerRes = await GET(
      new Request("https://hira.app/api/invoices/inv_slug_1"),
      { params: Promise.resolve({ slug: "inv_slug_1" }) }
    );
    expect(strangerRes.status).toBe(200);
    const strangerJson = (await strangerRes.json()) as {
      milestones: Array<{ handover: unknown; handoverRequiresAuth: boolean }>;
    };
    expect(strangerJson.milestones[0]?.handover).toBeNull();
    expect(strangerJson.milestones[0]?.handoverRequiresAuth).toBe(true);

    // 2. Guest payer with valid proof unlocks deliverable immediately without login
    const proof = createHandoverProofToken(
      {
        slug: "inv_slug_1",
        milestoneId: "ms_1",
        senderAddress: PAYER_WALLET,
        sourceTxHash: SOURCE_TX_HASH,
      },
      { keyHex: TEST_KEY }
    );
    const guestRes = await GET(
      new Request("https://hira.app/api/invoices/inv_slug_1", {
        headers: { [HANDOVER_PROOF_HEADER]: proof },
      }),
      { params: Promise.resolve({ slug: "inv_slug_1" }) }
    );
    expect(guestRes.status).toBe(200);
    const guestJson = (await guestRes.json()) as {
      milestones: Array<{
        handover: { url: string; note: string } | null;
        handoverRequiresAuth: boolean;
      }>;
    };
    expect(guestJson.milestones[0]?.handoverRequiresAuth).toBe(false);
    expect(guestJson.milestones[0]?.handover?.url).toBe(
      "https://github.com/hira/master-deliverable"
    );
    expect(guestJson.milestones[0]?.handover?.note).toBe("access-code-99");
  });

  it("allows creator to cancel unpaid invoice via PATCH and rejects non-creators or active payments", async () => {
    const { PATCH } = await import("@/app/api/invoices/[slug]/route");

    activeStore.invoices[0]!.status = "AWAITING_PAYMENT";
    activeStore.milestones[0]!.status = "AWAITING_PAYMENT";

    // Non-creator rejected with 403
    currentAuthUser = OTHER_USER;
    const forbiddenRes = await PATCH(
      new Request("https://hira.app/api/invoices/inv_slug_1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "CANCEL" }),
      }),
      { params: Promise.resolve({ slug: "inv_slug_1" }) }
    );
    expect(forbiddenRes.status).toBe(403);

    // Creator blocked with 409 if a milestone is currently PROCESSING
    currentAuthUser = CREATOR_USER;
    activeStore.milestones[0]!.status = "PROCESSING";
    const conflictRes = await PATCH(
      new Request("https://hira.app/api/invoices/inv_slug_1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "CANCEL" }),
      }),
      { params: Promise.resolve({ slug: "inv_slug_1" }) }
    );
    expect(conflictRes.status).toBe(409);

    // Creator succeeds when unpaid & awaiting payment
    activeStore.milestones[0]!.status = "AWAITING_PAYMENT";
    const okRes = await PATCH(
      new Request("https://hira.app/api/invoices/inv_slug_1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "CANCEL" }),
      }),
      { params: Promise.resolve({ slug: "inv_slug_1" }) }
    );
    expect(okRes.status).toBe(200);
    const okJson = (await okRes.json()) as { invoice: { status: string } };
    expect(okJson.invoice.status).toBe("CANCELLED");
  });
});
