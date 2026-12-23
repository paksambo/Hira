import { timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { sha256Hex } from "./crypto";

const START_TOKEN_REGEX = /^\/start(?:@[A-Za-z0-9_]+)?\s+([A-Za-z0-9_-]{8,128})$/;

export const TELEGRAM_LINK_TOKEN_TTL_MS = 15 * 60 * 1000;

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

export interface SendTelegramOptions {
  readonly botToken?: string;
  readonly fetcher?: typeof fetch;
}

export async function sendTelegramMessage(
  chatId: string | number,
  text: string,
  options: SendTelegramOptions = {}
): Promise<{ ok: boolean; skipped?: boolean }> {
  const token = (options.botToken ?? process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
  if (!token) {
    return { ok: false, skipped: true };
  }

  const fetcher = options.fetcher ?? fetch;
  try {
    const response = await fetcher(
      `https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: String(chatId),
          text,
          disable_web_page_preview: true,
        }),
        signal: AbortSignal.timeout(8_000),
      }
    );
    return { ok: response.ok };
  } catch {
    return { ok: false };
  }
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
