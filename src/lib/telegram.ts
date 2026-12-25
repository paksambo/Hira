import { timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { getChainConfig } from "@/config/chains";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { sha256Hex } from "./crypto";

const START_TOKEN_REGEX = /^\/start(?:@[A-Za-z0-9_]+)?\s+([A-Za-z0-9_-]{8,128})$/;
const COMMAND_REGEX = /^\/([a-z0-9_]+)(?:@[A-Za-z0-9_]+)?(?:\s+([\s\S]*))?$/i;

export const TELEGRAM_LINK_TOKEN_TTL_MS = 15 * 60 * 1000;
export const DEFAULT_TELEGRAM_APP_URL = "https://gethira.vercel.app";

export interface TelegramInlineKeyboardButton {
  readonly text: string;
  readonly url?: string;
  readonly callback_data?: string;
  readonly web_app?: { readonly url: string };
}

export interface TelegramInlineKeyboardMarkup {
  readonly inline_keyboard: ReadonlyArray<
    ReadonlyArray<TelegramInlineKeyboardButton>
  >;
}

export interface TelegramBotCommand {
  readonly command: string;
  readonly description: string;
}

export const TELEGRAM_BOT_COMMANDS: readonly TelegramBotCommand[] = [
  { command: "start", description: "Open Hira menu and Mini App" },
  { command: "menu", description: "Show interactive quick actions" },
  { command: "invoices", description: "Create or manage payment links" },
  { command: "opportunities", description: "Browse remote roles and bounties" },
  { command: "assets", description: "Manage wallet balances and transfers" },
  { command: "status", description: "Check linked Hira account status" },
  { command: "help", description: "Bot commands and connection guide" },
];

export function verifyTelegramWebhookSecret(
  headerValue: string | null,
  expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET
): boolean {
  const expected = expectedSecret?.trim();
  const actual = headerValue?.trim();
  if (!expected || !actual) return false;

  // Compare fixed-length SHA-256 digests so timing never leaks secret length.
  const a = Buffer.from(sha256Hex(actual), "hex");
  const b = Buffer.from(sha256Hex(expected), "hex");
  return timingSafeEqual(a, b);
}

export function extractStartToken(text: string | undefined | null): string | null {
  if (!text) return null;
  const match = text.trim().match(START_TOKEN_REGEX);
  return match?.[1] ?? null;
}

export function parseTelegramCommand(
  text: string | undefined | null
): { command: string; args: string } | null {
  if (!text) return null;
  const match = text.trim().match(COMMAND_REGEX);
  if (!match?.[1]) return null;
  return {
    command: match[1].toLowerCase(),
    args: (match[2] ?? "").trim(),
  };
}

export function resolveTelegramAppUrl(requestUrl?: string): string {
  const candidates = [
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.APP_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : undefined,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : undefined,
  ];

  for (const raw of candidates) {
    const trimmed = raw?.trim();
    if (!trimmed) continue;
    try {
      const normalized = trimmed.startsWith("http")
        ? trimmed
        : `https://${trimmed}`;
      const parsed = new URL(normalized);
      return parsed.origin;
    } catch {
      continue;
    }
  }

  if (requestUrl) {
    try {
      const parsed = new URL(requestUrl);
      if (parsed.protocol === "https:") {
        return parsed.origin;
      }
    } catch {
      // Ignore malformed request URL.
    }
  }

  return DEFAULT_TELEGRAM_APP_URL;
}

function makeAppButton(
  text: string,
  appUrl: string,
  targetPath = ""
): TelegramInlineKeyboardButton {
  const fullUrl = targetPath
    ? `${appUrl}/tg?to=${encodeURIComponent(targetPath)}`
    : `${appUrl}/tg`;

  // Telegram requires HTTPS for web_app buttons.
  if (fullUrl.startsWith("https://")) {
    return { text, web_app: { url: fullUrl } };
  }
  return { text, url: fullUrl };
}

export function buildMainMenuKeyboard(
  appUrl: string,
  options: { readonly linked?: boolean } = {}
): TelegramInlineKeyboardMarkup {
  const rows: TelegramInlineKeyboardButton[][] = [
    [makeAppButton("Open Hira Mini App", appUrl)],
    [
      makeAppButton("Create Invoice", appUrl, "/invoices/new"),
      makeAppButton("Opportunities", appUrl, "/opportunities"),
    ],
    [
      makeAppButton("Manage Assets", appUrl, "/send"),
      makeAppButton("Transactions", appUrl, "/transactions"),
    ],
    [
      {
        text: options.linked ? "Account Status" : "Connect Account",
        callback_data: options.linked ? "menu:status" : "menu:connect",
      },
      { text: "Help", callback_data: "menu:help" },
    ],
  ];

  return { inline_keyboard: rows };
}

export function buildQuickActionKeyboard(
  appUrl: string,
  primaryLabel: string,
  primaryPath: string
): TelegramInlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [makeAppButton(primaryLabel, appUrl, primaryPath)],
      [
        makeAppButton("Open Mini App", appUrl),
        { text: "Main Menu", callback_data: "menu:main" },
      ],
    ],
  };
}

export interface SendTelegramOptions {
  readonly botToken?: string;
  readonly fetcher?: typeof fetch;
  readonly replyMarkup?: TelegramInlineKeyboardMarkup;
  readonly parseMode?: "HTML" | "Markdown";
}

export async function sendTelegramMessage(
  chatId: string | number,
  text: string,
  options: SendTelegramOptions = {}
): Promise<{ ok: boolean; skipped?: boolean; status?: number; description?: string }> {
  const token = (options.botToken ?? process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
  if (!token) {
    console.warn("[telegram] sendMessage skipped: TELEGRAM_BOT_TOKEN is not configured.");
    return { ok: false, skipped: true };
  }

  const fetcher = options.fetcher ?? fetch;
  try {
    const payload: Record<string, unknown> = {
      chat_id: String(chatId),
      text,
      disable_web_page_preview: true,
    };
    if (options.replyMarkup) {
      payload.reply_markup = options.replyMarkup;
    }
    if (options.parseMode) {
      payload.parse_mode = options.parseMode;
    }

    const response = await fetcher(
      `https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(8_000),
      }
    );
    if (!response.ok) {
      const errBody = await response.text().catch(() => "");
      console.error(
        `[telegram] sendMessage failed (HTTP ${response.status}):`,
        errBody.slice(0, 300)
      );
      return { ok: false, status: response.status, description: errBody.slice(0, 300) };
    }
    return { ok: true };
  } catch (error) {
    console.error(
      "[telegram] sendMessage network error:",
      error instanceof Error ? error.message : String(error)
    );
    return { ok: false };
  }
}

export async function answerTelegramCallbackQuery(
  callbackQueryId: string,
  text?: string,
  options: Pick<SendTelegramOptions, "botToken" | "fetcher"> = {}
): Promise<{ ok: boolean; skipped?: boolean }> {
  const token = (options.botToken ?? process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
  if (!token) {
    console.warn("[telegram] answerCallbackQuery skipped: TELEGRAM_BOT_TOKEN is not configured.");
    return { ok: false, skipped: true };
  }

  const fetcher = options.fetcher ?? fetch;
  try {
    const response = await fetcher(
      `https://api.telegram.org/bot${encodeURIComponent(token)}/answerCallbackQuery`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          callback_query_id: callbackQueryId,
          ...(text ? { text } : {}),
        }),
        signal: AbortSignal.timeout(8_000),
      }
    );
    if (!response.ok) {
      const errBody = await response.text().catch(() => "");
      console.error(
        `[telegram] answerCallbackQuery failed (HTTP ${response.status}):`,
        errBody.slice(0, 300)
      );
    }
    return { ok: response.ok };
  } catch (error) {
    console.error(
      "[telegram] answerCallbackQuery network error:",
      error instanceof Error ? error.message : String(error)
    );
    return { ok: false };
  }
}

export interface TelegramWebhookInfo {
  readonly ok: boolean;
  readonly url: string | null;
  readonly pendingUpdateCount: number;
  readonly lastErrorMessage: string | null;
}

export async function getTelegramWebhookInfo(
  options: Pick<SendTelegramOptions, "botToken" | "fetcher"> = {}
): Promise<TelegramWebhookInfo> {
  const token = (options.botToken ?? process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
  if (!token) {
    return { ok: false, url: null, pendingUpdateCount: 0, lastErrorMessage: "TELEGRAM_BOT_TOKEN not set" };
  }

  const fetcher = options.fetcher ?? fetch;
  try {
    const response = await fetcher(
      `https://api.telegram.org/bot${encodeURIComponent(token)}/getWebhookInfo`,
      {
        method: "GET",
        signal: AbortSignal.timeout(8_000),
      }
    );
    const json = (await response.json().catch(() => ({}))) as {
      ok?: boolean;
      result?: {
        url?: string;
        pending_update_count?: number;
        last_error_message?: string;
      };
    };
    return {
      ok: response.ok && Boolean(json.ok),
      url: json.result?.url ?? null,
      pendingUpdateCount: json.result?.pending_update_count ?? 0,
      lastErrorMessage: json.result?.last_error_message ?? null,
    };
  } catch (error) {
    return {
      ok: false,
      url: null,
      pendingUpdateCount: 0,
      lastErrorMessage: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function configureTelegramBot(params: {
  readonly appUrl: string;
  readonly webhookSecret: string;
  readonly botToken?: string;
  readonly fetcher?: typeof fetch;
}): Promise<{
  readonly webhookOk: boolean;
  readonly commandsOk: boolean;
  readonly menuButtonOk: boolean;
  readonly details: Record<string, unknown>;
}> {
  const token = (params.botToken ?? process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
  if (!token) {
    throw new Error("TELEGRAM_BOT_TOKEN is required to configure the Telegram bot.");
  }
  const secret = params.webhookSecret.trim();
  if (!secret) {
    throw new Error("TELEGRAM_WEBHOOK_SECRET is required to register the webhook.");
  }

  const origin = new URL(params.appUrl).origin;
  const fetcher = params.fetcher ?? fetch;
  const apiBase = `https://api.telegram.org/bot${encodeURIComponent(token)}`;

  const [webhookRes, commandsRes, menuButtonRes] = await Promise.all([
    fetcher(`${apiBase}/setWebhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: `${origin}/api/webhooks/telegram`,
        secret_token: secret,
        allowed_updates: ["message", "callback_query"],
      }),
      signal: AbortSignal.timeout(10_000),
    }),
    fetcher(`${apiBase}/setMyCommands`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        commands: TELEGRAM_BOT_COMMANDS,
      }),
      signal: AbortSignal.timeout(10_000),
    }),
    fetcher(`${apiBase}/setChatMenuButton`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        menu_button: {
          type: "web_app",
          text: "Open Hira",
          web_app: { url: `${origin}/tg` },
        },
      }),
      signal: AbortSignal.timeout(10_000),
    }),
  ]);

  const [webhookJson, commandsJson, menuJson] = await Promise.all([
    webhookRes.json().catch(() => ({})),
    commandsRes.json().catch(() => ({})),
    menuButtonRes.json().catch(() => ({})),
  ]);

  return {
    webhookOk: webhookRes.ok && Boolean((webhookJson as { ok?: boolean }).ok),
    commandsOk: commandsRes.ok && Boolean((commandsJson as { ok?: boolean }).ok),
    menuButtonOk:
      menuButtonRes.ok && Boolean((menuJson as { ok?: boolean }).ok),
    details: {
      webhook: webhookJson,
      commands: commandsJson,
      menuButton: menuJson,
    },
  };
}

export interface LinkedTelegramProfile {
  readonly id: string;
  readonly displayName: string | null;
  readonly defaultMode: string;
  readonly defaultPayoutChainId: number | null;
  readonly defaultPayoutToken: string | null;
}

export async function findLinkedUserByChatId(
  chatId: string
): Promise<LinkedTelegramProfile | null> {
  try {
    const db = getDb();
    const [user] = await db
      .select({
        id: users.id,
        displayName: users.displayName,
        defaultMode: users.defaultMode,
        defaultPayoutChainId: users.defaultPayoutChainId,
        defaultPayoutToken: users.defaultPayoutToken,
      })
      .from(users)
      .where(eq(users.telegramChatId, chatId))
      .limit(1);

    return user ?? null;
  } catch {
    return null;
  }
}

export function formatLinkedAccountSummary(
  profile: LinkedTelegramProfile | null
): string {
  if (!profile) {
    return [
      "Your Telegram chat is not linked to a Hira workspace yet.",
      "",
      "To receive instant payment and hiring alerts:",
      "1. Open Hira Mini App -> Settings -> Telegram Alerts",
      "2. Tap Generate Telegram Link and open the link.",
    ].join("\n");
  }

  const chain = profile.defaultPayoutChainId
    ? getChainConfig(profile.defaultPayoutChainId)?.shortName ??
      `Chain ${profile.defaultPayoutChainId}`
    : "Base";
  const asset = profile.defaultPayoutToken ?? "USDC";

  return [
    `Connected Hira Workspace: ${profile.displayName ?? "Workspace Member"}`,
    `Mode: ${profile.defaultMode === "COMPANY" ? "Company" : "Talent"}`,
    `Default Payout: ${asset} on ${chain}`,
    "",
    "You will receive automatic alerts when invoices settle or milestones unlock.",
  ].join("\n");
}

export interface TelegramLinkResult {
  readonly linked: boolean;
  readonly expired?: boolean;
  readonly userId?: string;
}

export async function linkTelegramChatByToken(params: {
  readonly token: string;
  readonly chatId: string;
  readonly username?: string | null;
  readonly now?: Date;
}): Promise<TelegramLinkResult> {
  const db = getDb();
  const [user] = await db
    .select({
      id: users.id,
      telegramHandle: users.telegramHandle,
      telegramLinkTokenExpiresAt: users.telegramLinkTokenExpiresAt,
    })
    .from(users)
    .where(eq(users.telegramLinkToken, params.token))
    .limit(1);

  if (!user) {
    return { linked: false };
  }

  const now = params.now ?? new Date();
  if (
    user.telegramLinkTokenExpiresAt &&
    user.telegramLinkTokenExpiresAt.getTime() <= now.getTime()
  ) {
    await db
      .update(users)
      .set({
        telegramLinkToken: null,
        telegramLinkTokenExpiresAt: null,
      })
      .where(eq(users.id, user.id));
    return { linked: false, expired: true };
  }

  const cleanUsername = params.username?.replace(/^@/, "").trim() || null;

  await db
    .update(users)
    .set({
      telegramChatId: params.chatId,
      telegramLinkToken: null,
      telegramLinkTokenExpiresAt: null,
      telegramHandle: user.telegramHandle ?? cleanUsername,
    })
    .where(eq(users.id, user.id));

  return { linked: true, userId: user.id };
}
