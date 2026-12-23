import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as dbModule from "@/db";
import {
  extractStartToken,
  linkTelegramChatByToken,
  sendTelegramMessage,
  verifyTelegramWebhookSecret,
} from "@/lib/telegram";
import * as telegramLib from "@/lib/telegram";
import { POST } from "@/app/api/webhooks/telegram/route";

describe("Telegram bot helper & webhook (T-09)", () => {
  const prevSecret = process.env.TELEGRAM_WEBHOOK_SECRET;

  beforeEach(() => {
    process.env.TELEGRAM_WEBHOOK_SECRET = "hira-tg-webhook-secret-123";
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (prevSecret === undefined) {
      delete process.env.TELEGRAM_WEBHOOK_SECRET;
    } else {
      process.env.TELEGRAM_WEBHOOK_SECRET = prevSecret;
    }
  });

  it("validates webhook secret header and parses /start tokens", () => {
    expect(verifyTelegramWebhookSecret("hira-tg-webhook-secret-123")).toBe(true);
    expect(verifyTelegramWebhookSecret("wrong-secret")).toBe(false);
    expect(verifyTelegramWebhookSecret(null)).toBe(false);

    expect(extractStartToken("/start token_12345678")).toBe("token_12345678");
    expect(extractStartToken("/start@HiraWorkspaceBot abcdefgh_99")).toBe(
      "abcdefgh_99"
    );
    expect(extractStartToken("/start")).toBeNull();
    expect(extractStartToken("hello")).toBeNull();
  });

  it("rejects missing or invalid secret header with 401 and unconfigured secret with 503", async () => {
    const unauthorizedReq = new Request("http://localhost/api/webhooks/telegram", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-telegram-bot-api-secret-token": "wrong",
      },
      body: JSON.stringify({ message: { chat: { id: 123 }, text: "/start abcdefgh" } }),
    });
    const res401 = await POST(unauthorizedReq);
    expect(res401.status).toBe(401);

    delete process.env.TELEGRAM_WEBHOOK_SECRET;
    const res503 = await POST(unauthorizedReq);
    expect(res503.status).toBe(503);
  });

  it("links telegram_chat_id on valid /start <token> webhook call", async () => {
    const linkSpy = vi
      .spyOn(telegramLib, "linkTelegramChatByToken")
      .mockResolvedValue({ linked: true, userId: "user_1" });
    const sendSpy = vi
      .spyOn(telegramLib, "sendTelegramMessage")
      .mockResolvedValue({ ok: true });

    const req = new Request("http://localhost/api/webhooks/telegram", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-telegram-bot-api-secret-token": "hira-tg-webhook-secret-123",
      },
      body: JSON.stringify({
        update_id: 1,
        message: {
          chat: { id: 987654321 },
          from: { username: "raka_dev" },
          text: "/start link_token_abcdef12",
        },
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ ok: true, linked: true });
    expect(linkSpy).toHaveBeenCalledWith({
      token: "link_token_abcdef12",
      chatId: "987654321",
      username: "raka_dev",
    });
    expect(sendSpy).toHaveBeenCalledWith(
      "987654321",
      expect.stringContaining("Connected to Hira")
    );
  });

  it("sends message via Telegram Bot API and skips cleanly when token is unset", async () => {
    const skipped = await sendTelegramMessage("123", "Hello", { botToken: "" });
    expect(skipped).toEqual({ ok: false, skipped: true });

    const fetcher = vi.fn(async () => new Response("{}", { status: 200 }));
    const sent = await sendTelegramMessage("123", "Payment completed", {
      botToken: "bot-token-1",
      fetcher: fetcher as unknown as typeof fetch,
    });
    expect(sent).toEqual({ ok: true });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("rejects and clears expired telegramLinkToken (OUT-04)", async () => {
    const expiredAt = new Date(Date.now() - 60_000);
    const updateWhere = vi.fn(async () => []);
    const updateSet = vi.fn(() => ({ where: updateWhere }));

    vi.spyOn(dbModule, "getDb").mockReturnValue({
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [
              {
                id: "user_tg_1",
                telegramHandle: null,
                telegramLinkTokenExpiresAt: expiredAt,
              },
            ],
          }),
        }),
      }),
      update: () => ({ set: updateSet }),
    } as unknown as ReturnType<typeof dbModule.getDb>);

    const result = await linkTelegramChatByToken({
      token: "expired_token_1234",
      chatId: "999111",
      username: "late_user",
    });

    expect(result).toEqual({ linked: false, expired: true });
    expect(updateSet).toHaveBeenCalledWith({
      telegramLinkToken: null,
      telegramLinkTokenExpiresAt: null,
    });
  });
});
