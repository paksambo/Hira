import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as dbModule from "@/db";
import {
  DEFAULT_TELEGRAM_APP_URL,
  buildMainMenuKeyboard,
  configureTelegramBot,
  extractStartToken,
  getTelegramWebhookInfo,
  linkTelegramChatByToken,
  resolveTelegramAppUrl,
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
      expect.stringContaining("Connected to Hira"),
      expect.objectContaining({
        replyMarkup: expect.objectContaining({
          inline_keyboard: expect.any(Array),
        }),
      })
    );
  });

  it("responds to bare /start and callback_query with interactive menu buttons and Mini App", async () => {
    vi.spyOn(telegramLib, "findLinkedUserByChatId").mockResolvedValue(null);
    const sendSpy = vi
      .spyOn(telegramLib, "sendTelegramMessage")
      .mockResolvedValue({ ok: true });
    const answerSpy = vi
      .spyOn(telegramLib, "answerTelegramCallbackQuery")
      .mockResolvedValue({ ok: true });

    const startReq = new Request("https://hira.work/api/webhooks/telegram", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-telegram-bot-api-secret-token": "hira-tg-webhook-secret-123",
      },
      body: JSON.stringify({
        update_id: 2,
        message: {
          chat: { id: 112233 },
          from: { first_name: "Raka" },
          text: "/start",
        },
      }),
    });

    const startRes = await POST(startReq);
    expect(startRes.status).toBe(200);
    expect(sendSpy).toHaveBeenCalledWith(
      "112233",
      expect.stringContaining("Hi Raka, welcome to Hira"),
      expect.objectContaining({
        replyMarkup: expect.objectContaining({
          inline_keyboard: expect.arrayContaining([
            expect.arrayContaining([
              expect.objectContaining({
                text: "Open Hira Mini App",
                web_app: { url: expect.stringContaining("/tg") },
              }),
            ]),
          ]),
        }),
      })
    );

    const callbackReq = new Request("https://hira.work/api/webhooks/telegram", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-telegram-bot-api-secret-token": "hira-tg-webhook-secret-123",
      },
      body: JSON.stringify({
        update_id: 3,
        callback_query: {
          id: "cb_123",
          data: "menu:help",
          from: { first_name: "Raka" },
          message: { chat: { id: 112233 } },
        },
      }),
    });

    const cbRes = await POST(callbackReq);
    expect(cbRes.status).toBe(200);
    expect(answerSpy).toHaveBeenCalledWith("cb_123");
    expect(sendSpy).toHaveBeenCalledWith(
      "112233",
      expect.stringContaining("Hira Bot Commands"),
      expect.any(Object)
    );
  });

  it("configures Telegram webhook, slash commands, and Mini App menu button", async () => {
    const menu = buildMainMenuKeyboard("https://app.hira.work");
    expect(menu.inline_keyboard[0]?.[0]).toEqual({
      text: "Open Hira Mini App",
      web_app: { url: "https://app.hira.work/tg" },
    });

    const fetcher = vi.fn(
      async () => new Response(JSON.stringify({ ok: true }), { status: 200 })
    );
    const res = await configureTelegramBot({
      appUrl: "https://app.hira.work",
      webhookSecret: "sec_123",
      botToken: "bot_tok",
      fetcher: fetcher as unknown as typeof fetch,
    });

    expect(res.webhookOk).toBe(true);
    expect(res.commandsOk).toBe(true);
    expect(res.menuButtonOk).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(3);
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

    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const failFetcher = vi.fn(
      async () =>
        new Response(JSON.stringify({ ok: false, description: "Bad Request: chat not found" }), {
          status: 400,
        })
    );
    const failed = await sendTelegramMessage("123", "Hello", {
      botToken: "bot-token-1",
      fetcher: failFetcher as unknown as typeof fetch,
    });
    expect(failed.ok).toBe(false);
    expect(failed.status).toBe(400);
    expect(errSpy).toHaveBeenCalled();
  });

  it("resolves production app URL without falling back to external hira.work domain and reads webhook info", async () => {
    const prevNextPublic = process.env.NEXT_PUBLIC_APP_URL;
    const prevAppUrl = process.env.APP_URL;
    const prevVercelProd = process.env.VERCEL_PROJECT_PRODUCTION_URL;
    const prevVercel = process.env.VERCEL_URL;

    try {
      delete process.env.NEXT_PUBLIC_APP_URL;
      delete process.env.APP_URL;
      delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
      delete process.env.VERCEL_URL;

      expect(resolveTelegramAppUrl()).toBe(DEFAULT_TELEGRAM_APP_URL);
      expect(resolveTelegramAppUrl()).toBe("https://gethira.vercel.app");

      process.env.NEXT_PUBLIC_APP_URL = "https://gethira.vercel.app/settings";
      expect(resolveTelegramAppUrl()).toBe("https://gethira.vercel.app");
    } finally {
      if (prevNextPublic === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
      else process.env.NEXT_PUBLIC_APP_URL = prevNextPublic;
      if (prevAppUrl === undefined) delete process.env.APP_URL;
      else process.env.APP_URL = prevAppUrl;
      if (prevVercelProd === undefined) delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
      else process.env.VERCEL_PROJECT_PRODUCTION_URL = prevVercelProd;
      if (prevVercel === undefined) delete process.env.VERCEL_URL;
      else process.env.VERCEL_URL = prevVercel;
    }

    const infoFetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            ok: true,
            result: {
              url: "https://gethira.vercel.app/api/webhooks/telegram",
              pending_update_count: 2,
              last_error_message: "",
            },
          }),
          { status: 200 }
        )
    );
    const info = await getTelegramWebhookInfo({
      botToken: "bot-token-1",
      fetcher: infoFetcher as unknown as typeof fetch,
    });
    expect(info).toEqual({
      ok: true,
      url: "https://gethira.vercel.app/api/webhooks/telegram",
      pendingUpdateCount: 2,
      lastErrorMessage: "",
    });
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
