import { NextResponse } from "next/server";
import { z } from "zod";
import {
  checkDistributedRateLimit,
  getClientIp,
  rateLimitResponse,
} from "@/lib/rate-limit";
import {
  answerTelegramCallbackQuery,
  buildMainMenuKeyboard,
  buildQuickActionKeyboard,
  extractStartToken,
  findLinkedUserByChatId,
  formatLinkedAccountSummary,
  linkTelegramChatByToken,
  parseTelegramCommand,
  resolveTelegramAppUrl,
  sendTelegramMessage,
  verifyTelegramWebhookSecret,
} from "@/lib/telegram";

const telegramChatSchema = z.object({
  id: z.union([z.number(), z.string()]),
});

const telegramUserSchema = z.object({
  username: z.string().optional(),
  first_name: z.string().optional(),
});

const telegramUpdateSchema = z.object({
  update_id: z.number().optional(),
  message: z
    .object({
      text: z.string().optional(),
      chat: telegramChatSchema,
      from: telegramUserSchema.optional(),
    })
    .optional(),
  callback_query: z
    .object({
      id: z.string(),
      data: z.string().optional(),
      from: telegramUserSchema.optional(),
      message: z
        .object({
          chat: telegramChatSchema,
        })
        .optional(),
    })
    .optional(),
});

function buildWelcomeText(firstName?: string, linked?: boolean): string {
  const greeting = firstName ? `Hi ${firstName}, welcome to Hira.` : "Welcome to Hira.";
  const statusLine = linked
    ? "Your workspace alerts are active in this chat."
    : "Launch the Hira Mini App below or connect your account in Settings for automatic settlement alerts.";
  return [
    greeting,
    "",
    "Manage remote opportunities, create cross-border payment links, and settle stablecoins directly from Telegram.",
    "",
    statusLine,
  ].join("\n");
}

function buildHelpText(): string {
  return [
    "Hira Bot Commands:",
    "/start - Open Hira menu and Mini App",
    "/menu - Show quick action buttons",
    "/invoices - Create or view payment links",
    "/opportunities - Browse global roles and bounties",
    "/assets - Manage balances and transfers",
    "/status - Check your linked Hira account",
    "/help - Show this guide",
    "",
    "Tip: Use the Open Hira button below to launch the full workspace inside Telegram.",
  ].join("\n");
}

export async function POST(request: Request) {
  const rate = await checkDistributedRateLimit({
    key: `telegram-webhook:${getClientIp(request)}`,
    limit: 60,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return rateLimitResponse(rate);
  }

  if (!process.env.TELEGRAM_WEBHOOK_SECRET?.trim()) {
    console.warn("[telegram-webhook] Rejected request: TELEGRAM_WEBHOOK_SECRET is not configured.");
    return NextResponse.json(
      { error: "Telegram webhook is not configured." },
      { status: 503 }
    );
  }

  const secretHeader = request.headers.get("x-telegram-bot-api-secret-token");
  if (!verifyTelegramWebhookSecret(secretHeader)) {
    console.warn(
      "[telegram-webhook] Unauthorized request: invalid or missing x-telegram-bot-api-secret-token header."
    );
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = telegramUpdateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid Telegram update." }, { status: 400 });
  }

  const appUrl = resolveTelegramAppUrl(request.url);

  // Handle interactive inline button clicks
  const callbackQuery = parsed.data.callback_query;
  if (callbackQuery) {
    const chatId = callbackQuery.message?.chat.id
      ? String(callbackQuery.message.chat.id)
      : null;

    await answerTelegramCallbackQuery(callbackQuery.id);

    if (!chatId) {
      return NextResponse.json({ ok: true, handled: "callback_query" });
    }

    const action = callbackQuery.data ?? "menu:main";
    if (action === "menu:status") {
      const profile = await findLinkedUserByChatId(chatId);
      await sendTelegramMessage(chatId, formatLinkedAccountSummary(profile), {
        replyMarkup: buildMainMenuKeyboard(appUrl, { linked: Boolean(profile) }),
      });
    } else if (action === "menu:connect") {
      await sendTelegramMessage(
        chatId,
        [
          "Connect your Hira workspace for real-time settlement alerts:",
          "1. Open Telegram Settings in the Mini App below",
          "2. Tap Generate Telegram Link",
          "3. Return here and press Start",
        ].join("\n"),
        {
          replyMarkup: buildQuickActionKeyboard(
            appUrl,
            "Open Telegram Settings",
            "/settings?tab=telegram"
          ),
        }
      );
    } else if (action === "menu:help") {
      await sendTelegramMessage(chatId, buildHelpText(), {
        replyMarkup: buildMainMenuKeyboard(appUrl),
      });
    } else {
      const profile = await findLinkedUserByChatId(chatId);
      await sendTelegramMessage(
        chatId,
        buildWelcomeText(callbackQuery.from?.first_name, Boolean(profile)),
        {
          replyMarkup: buildMainMenuKeyboard(appUrl, { linked: Boolean(profile) }),
        }
      );
    }

    return NextResponse.json({ ok: true, handled: action });
  }

  const message = parsed.data.message;
  if (!message) {
    return NextResponse.json({ ok: true, linked: false });
  }

  const chatId = String(message.chat.id);

  // 1. Deep-link token binding: /start <token>
  const token = extractStartToken(message.text);
  if (token) {
    const result = await linkTelegramChatByToken({
      token,
      chatId,
      username: message.from?.username ?? null,
    });

    if (result.linked) {
      await sendTelegramMessage(
        chatId,
        "Connected to Hira. You will receive settlement alerts for your invoices and milestones here.",
        {
          replyMarkup: buildMainMenuKeyboard(appUrl, { linked: true }),
        }
      );
    } else {
      await sendTelegramMessage(
        chatId,
        "This connection link is invalid or expired. Generate a new Telegram link from your Hira Settings.",
        {
          replyMarkup: buildQuickActionKeyboard(
            appUrl,
            "Open Telegram Settings",
            "/settings?tab=telegram"
          ),
        }
      );
    }

    return NextResponse.json({ ok: true, linked: result.linked });
  }

  // 2. Interactive commands (/start, /menu, /status, /invoices, /opportunities, /assets, /help)
  const cmd = parseTelegramCommand(message.text);
  const commandName = cmd?.command ?? "menu";

  if (commandName === "status") {
    const profile = await findLinkedUserByChatId(chatId);
    await sendTelegramMessage(chatId, formatLinkedAccountSummary(profile), {
      replyMarkup: buildMainMenuKeyboard(appUrl, { linked: Boolean(profile) }),
    });
    return NextResponse.json({ ok: true, linked: Boolean(profile), handled: "status" });
  }

  if (commandName === "invoices") {
    await sendTelegramMessage(
      chatId,
      "Create a full or sequential milestone payment link, or review open payables directly in Hira.",
      {
        replyMarkup: buildQuickActionKeyboard(
          appUrl,
          "Create Payment Link",
          "/invoices/new"
        ),
      }
    );
    return NextResponse.json({ ok: true, linked: false, handled: "invoices" });
  }

  if (commandName === "opportunities") {
    await sendTelegramMessage(
      chatId,
      "Browse Hira bounties, milestone contracts, and remote roles from partner job boards.",
      {
        replyMarkup: buildQuickActionKeyboard(
          appUrl,
          "Browse Opportunities",
          "/opportunities"
        ),
      }
    );
    return NextResponse.json({ ok: true, linked: false, handled: "opportunities" });
  }

  if (commandName === "assets" || commandName === "send") {
    await sendTelegramMessage(
      chatId,
      "View your multi-network stablecoin balances, deposit funds, or send direct payouts.",
      {
        replyMarkup: buildQuickActionKeyboard(appUrl, "Manage Assets", "/send"),
      }
    );
    return NextResponse.json({ ok: true, linked: false, handled: "assets" });
  }

  if (commandName === "help") {
    await sendTelegramMessage(chatId, buildHelpText(), {
      replyMarkup: buildMainMenuKeyboard(appUrl),
    });
    return NextResponse.json({ ok: true, linked: false, handled: "help" });
  }

  // Default: bare /start, /menu, or freeform text -> always respond with menu + Mini App button!
  const profile = await findLinkedUserByChatId(chatId);
  await sendTelegramMessage(
    chatId,
    buildWelcomeText(message.from?.first_name, Boolean(profile)),
    {
      replyMarkup: buildMainMenuKeyboard(appUrl, { linked: Boolean(profile) }),
    }
  );

  return NextResponse.json({
    ok: true,
    linked: Boolean(profile),
    handled: commandName === "start" ? "start" : "menu",
  });
}
