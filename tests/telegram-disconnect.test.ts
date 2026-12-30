import { beforeEach, describe, expect, it, vi } from "vitest";

const updateCalls: Array<Record<string, unknown>> = [];

vi.mock("@/lib/auth", () => ({
  AuthError: class AuthError extends Error {
    status: number;
    constructor(message: string, status = 401) {
      super(message);
      this.status = status;
    }
  },
  getOrCreateAuthenticatedUser: vi.fn(async () => ({
    id: "user_tg_1",
    telegramChatId: "998877",
  })),
}));

vi.mock("@/lib/rate-limit", () => ({
  checkDistributedRateLimit: vi.fn(async () => ({
    allowed: true,
    remaining: 9,
    resetAt: Date.now() + 60_000,
  })),
  rateLimitResponse: vi.fn(() => new Response("rate limited", { status: 429 })),
}));

vi.mock("@/db", () => ({
  withRlsContext: async (
    _ctx: unknown,
    cb: (tx: unknown) => Promise<unknown>
  ) =>
    cb({
      update: () => ({
        set: (values: Record<string, unknown>) => {
          updateCalls.push(values);
          return {
            where: async () => [],
          };
        },
      }),
    }),
}));

describe("DELETE /api/settings/telegram", () => {
  beforeEach(() => {
    updateCalls.length = 0;
  });

  it("clears telegramChatId and pending link tokens for the authenticated user", async () => {
    const { DELETE } = await import("@/app/api/settings/telegram/route");

    const res = await DELETE(
      new Request("https://hira.app/api/settings/telegram", {
        method: "DELETE",
        headers: { Authorization: "Bearer test-token" },
      })
    );

    expect(res.status).toBe(200);
    const json = (await res.json()) as { connected: boolean };
    expect(json.connected).toBe(false);
    expect(updateCalls).toHaveLength(1);
    expect(updateCalls[0]).toEqual({
      telegramChatId: null,
      telegramLinkToken: null,
      telegramLinkTokenExpiresAt: null,
    });
  });
});
