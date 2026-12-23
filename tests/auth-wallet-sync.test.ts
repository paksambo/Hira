import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { User as PrivyUser } from "@privy-io/node";
import type { User } from "@/db/schema";

const mocks = vi.hoisted(() => ({
  verifyAccessToken: vi.fn(),
  getPrivyUser: vi.fn(),
  dbSelectResult: [] as User[],
  dbUpdateCalls: [] as Array<{ set: Record<string, unknown> }>,
}));

vi.mock("@privy-io/node", () => {
  class MockPrivyClient {
    utils() {
      return {
        auth: () => ({
          verifyAccessToken: mocks.verifyAccessToken,
        }),
      };
    }
    users() {
      return {
        _get: mocks.getPrivyUser,
      };
    }
  }
  return { PrivyClient: MockPrivyClient };
});

vi.mock("@/db", () => ({
  getDb: () => ({
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => mocks.dbSelectResult,
        }),
      }),
    }),
    update: () => ({
      set: (values: Record<string, unknown>) => {
        mocks.dbUpdateCalls.push({ set: values });
        return {
          where: () => ({
            returning: async () => {
              const current = mocks.dbSelectResult[0];
              if (!current) return [];
              const updated = { ...current, ...values } as User;
              mocks.dbSelectResult = [updated];
              return [updated];
            },
          }),
        };
      },
    }),
  }),
}));

import {
  AuthError,
  extractPrimaryEvmWallet,
  getOrCreateAuthenticatedUser,
  resetWalletSyncCacheForTests,
} from "@/lib/auth";

function makeDbUser(walletAddress: string): User {
  return {
    id: "usr_sync_1",
    privyUserId: "did:privy:user_sync_1",
    walletAddress,
    displayName: "Raka",
    defaultMode: "TALENT",
    onboardingCompleted: true,
    defaultPayoutChainId: 8453,
    defaultPayoutToken: "USDC",
    email: "raka@example.com",
    telegramHandle: null,
    telegramChatId: null,
    telegramLinkToken: null,
    telegramLinkTokenExpiresAt: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
  };
}

function makePrivyUser(
  wallets: Array<{ address: string; latest_verified_at?: number; verified_at?: number }>
): PrivyUser {
  return {
    id: "did:privy:user_sync_1",
    created_at: 1700000000,
    has_accepted_terms: true,
    is_guest: false,
    linked_accounts: wallets.map((w) => ({
      type: "wallet",
      chain_type: "ethereum",
      address: w.address,
      verified_at: w.verified_at ?? 1000,
      first_verified_at: w.verified_at ?? 1000,
      latest_verified_at: w.latest_verified_at ?? w.verified_at ?? 1000,
      wallet_client: "unknown",
    })),
    mfa_methods: [],
  } as unknown as PrivyUser;
}

describe("Privy walletAddress sync on unlink & rotation (Sec 3 #4)", () => {
  const prevAppId = process.env.NEXT_PUBLIC_PRIVY_APP_ID;
  const prevSecret = process.env.PRIVY_APP_SECRET;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_PRIVY_APP_ID = "app_test";
    process.env.PRIVY_APP_SECRET = "secret_test";
    resetWalletSyncCacheForTests();
    mocks.verifyAccessToken.mockReset();
    mocks.getPrivyUser.mockReset();
    mocks.dbUpdateCalls = [];
    mocks.verifyAccessToken.mockResolvedValue({
      user_id: "did:privy:user_sync_1",
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (prevAppId === undefined) delete process.env.NEXT_PUBLIC_PRIVY_APP_ID;
    else process.env.NEXT_PUBLIC_PRIVY_APP_ID = prevAppId;
    if (prevSecret === undefined) delete process.env.PRIVY_APP_SECRET;
    else process.env.PRIVY_APP_SECRET = prevSecret;
  });

  it("extractPrimaryEvmWallet selects the most recently verified Ethereum wallet or empty when unlinked", () => {
    expect(extractPrimaryEvmWallet(makePrivyUser([]))).toBe("");
    expect(
      extractPrimaryEvmWallet(
        makePrivyUser([
          { address: "0xOldWallet00000000000000000000000000000001", latest_verified_at: 100 },
          { address: "0xNewWallet00000000000000000000000000000002", latest_verified_at: 250 },
        ])
      )
    ).toBe("0xnewwallet00000000000000000000000000000002");
  });

  it("updates DB walletAddress when user rotates wallet in Privy", async () => {
    const oldWallet = "0x1111111111111111111111111111111111111111";
    const newWallet = "0x2222222222222222222222222222222222222222";
    mocks.dbSelectResult = [makeDbUser(oldWallet)];
    mocks.getPrivyUser.mockResolvedValue(
      makePrivyUser([{ address: newWallet.toUpperCase(), latest_verified_at: 200 }])
    );

    const user = await getOrCreateAuthenticatedUser(
      new Request("https://app.hira.work/api/me", {
        headers: { Authorization: "Bearer valid_token" },
      }),
      { forceWalletSync: true }
    );

    expect(user.walletAddress).toBe(newWallet);
    expect(mocks.dbUpdateCalls).toEqual([{ set: { walletAddress: newWallet } }]);
  });

  it("clears DB walletAddress to empty string when user unlinks all Ethereum wallets in Privy", async () => {
    const oldWallet = "0x1111111111111111111111111111111111111111";
    mocks.dbSelectResult = [makeDbUser(oldWallet)];
    mocks.getPrivyUser.mockResolvedValue(makePrivyUser([]));

    const user = await getOrCreateAuthenticatedUser(
      new Request("https://app.hira.work/api/opportunities/opp_1/verify-funds", {
        method: "POST",
        headers: { Authorization: "Bearer valid_token" },
      })
    );

    expect(user.walletAddress).toBe("");
    expect(mocks.dbUpdateCalls).toEqual([{ set: { walletAddress: "" } }]);
  });

  it("caches GET wallet sync within TTL but immediately re-syncs on mutations and forceWalletSync", async () => {
    const wallet1 = "0x1111111111111111111111111111111111111111";
    const wallet2 = "0x3333333333333333333333333333333333333333";
    mocks.dbSelectResult = [makeDbUser(wallet1)];
    mocks.getPrivyUser.mockResolvedValueOnce(
      makePrivyUser([{ address: wallet1, latest_verified_at: 100 }])
    );

    // First GET populates sync cache
    await getOrCreateAuthenticatedUser(
      new Request("https://app.hira.work/api/invoices", {
        method: "GET",
        headers: { Authorization: "Bearer valid_token" },
      })
    );
    expect(mocks.getPrivyUser).toHaveBeenCalledTimes(1);

    // Immediate second GET uses sync cache (no redundant Privy lookup)
    await getOrCreateAuthenticatedUser(
      new Request("https://app.hira.work/api/transactions", {
        method: "GET",
        headers: { Authorization: "Bearer valid_token" },
      })
    );
    expect(mocks.getPrivyUser).toHaveBeenCalledTimes(1);

    // State-changing POST bypasses cache and syncs rotated wallet immediately
    mocks.getPrivyUser.mockResolvedValueOnce(
      makePrivyUser([{ address: wallet2, latest_verified_at: 300 }])
    );
    const syncedOnPost = await getOrCreateAuthenticatedUser(
      new Request("https://app.hira.work/api/invoices", {
        method: "POST",
        headers: { Authorization: "Bearer valid_token" },
      })
    );
    expect(mocks.getPrivyUser).toHaveBeenCalledTimes(2);
    expect(syncedOnPost.walletAddress).toBe(wallet2);
  });

  it("fails closed on mutation sync outage and throws 401 when Privy user is deleted", async () => {
    const wallet1 = "0x1111111111111111111111111111111111111111";
    mocks.dbSelectResult = [makeDbUser(wallet1)];

    // Transient 500 during POST -> 503 AuthError
    mocks.getPrivyUser.mockRejectedValueOnce(new Error("Privy API timeout"));
    await expect(
      getOrCreateAuthenticatedUser(
        new Request("https://app.hira.work/api/invoices", {
          method: "POST",
          headers: { Authorization: "Bearer valid_token" },
        })
      )
    ).rejects.toMatchObject({ name: "AuthError", status: 503 });

    // 404 from Privy -> 401 AuthError
    mocks.getPrivyUser.mockRejectedValueOnce(
      Object.assign(new Error("Not found"), { status: 404 })
    );
    await expect(
      getOrCreateAuthenticatedUser(
        new Request("https://app.hira.work/api/me", {
          method: "GET",
          headers: { Authorization: "Bearer valid_token" },
        }),
        { forceWalletSync: true }
      )
    ).rejects.toBeInstanceOf(AuthError);
  });
});
