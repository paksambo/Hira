import { NextResponse } from "next/server";
import { z } from "zod";
import {
  checkDistributedRateLimit,
  getClientIp,
  rateLimitResponse,
} from "@/lib/rate-limit";
import {
  extractStartToken,
  linkTelegramChatByToken,
  sendTelegramMessage,
  verifyTelegramWebhookSecret,
} from "@/lib/telegram";

const telegramUpdateSchema = z.object({
  update_id: z.number().optional(),
  message: z
    .object({
      text: z.string().optional(),
      chat: z.object({
        id: z.union([z.number(), z.string()]),
      }),
      from: z
        .object({
          username: z.string().optional(),
        })
        .optional(),
    })
    .optional(),
});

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
    return NextResponse.json(
      { error: "Telegram webhook is not configured." },
      { status: 503 }
    );
  }

  const secretHeader = request.headers.get("x-telegram-bot-api-secret-token");
  if (!verifyTelegramWebhookSecret(secretHeader)) {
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

  const message = parsed.data.message;
  if (!message) {
    return NextResponse.json({ ok: true, linked: false });
  }

  const chatId = String(message.chat.id);
  const token = extractStartToken(message.text);
  if (!token) {
    return NextResponse.json({ ok: true, linked: false });
  }

  const result = await linkTelegramChatByToken({
    token,
    chatId,
    username: message.from?.username ?? null,
  });

  if (result.linked) {
    await sendTelegramMessage(
      chatId,
      "Connected to Hira. You will now receive payment updates and project alerts here."
    );
  } else {
    await sendTelegramMessage(
      chatId,
      "This connection link is invalid or expired. Generate a new Telegram link from your Hira Settings."
    );
  }

  return NextResponse.json({ ok: true, linked: result.linked });
}
