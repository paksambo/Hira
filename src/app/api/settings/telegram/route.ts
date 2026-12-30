import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { NextResponse } from "next/server";
import { withRlsContext } from "@/db";
import { users } from "@/db/schema";
import { AuthError, getOrCreateAuthenticatedUser } from "@/lib/auth";
import { checkDistributedRateLimit, rateLimitResponse } from "@/lib/rate-limit";
import { TELEGRAM_LINK_TOKEN_TTL_MS } from "@/lib/telegram";

export async function POST(request: Request) {
  try {
    const user = await getOrCreateAuthenticatedUser(request);
    const rate = await checkDistributedRateLimit({
      key: `settings-telegram:${user.id}`,
      limit: 10,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      return rateLimitResponse(rate);
    }
    const token = nanoid(24);
    const expiresAt = new Date(Date.now() + TELEGRAM_LINK_TOKEN_TTL_MS);

    await withRlsContext(
      { userId: user.id, walletAddress: user.walletAddress },
      async (tx) => {
        await tx
          .update(users)
          .set({
            telegramLinkToken: token,
            telegramLinkTokenExpiresAt: expiresAt,
          })
          .where(eq(users.id, user.id));
      }
    );

    const botUsername =
      (
        process.env.TELEGRAM_BOT_USERNAME ||
        process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME ||
        "HiraWorkspaceBot"
      )
        .trim()
        .replace(/^@+/, "") || "HiraWorkspaceBot";

    const deepLink = `https://t.me/${encodeURIComponent(botUsername)}?start=${encodeURIComponent(token)}`;
    const command = `/start ${token}`;

    return NextResponse.json(
      {
        token,
        botUsername,
        deepLink,
        command,
        expiresAt: expiresAt.toISOString(),
        connected: Boolean(user.telegramChatId),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status, headers: { "Cache-Control": "no-store" } }
      );
    }
    return NextResponse.json(
      { error: "Unable to generate Telegram connection link." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await getOrCreateAuthenticatedUser(request);
    const rate = await checkDistributedRateLimit({
      key: `settings-telegram-disconnect:${user.id}`,
      limit: 10,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      return rateLimitResponse(rate);
    }

    await withRlsContext(
      { userId: user.id, walletAddress: user.walletAddress },
      async (tx) => {
        await tx
          .update(users)
          .set({
            telegramChatId: null,
            telegramLinkToken: null,
            telegramLinkTokenExpiresAt: null,
          })
          .where(eq(users.id, user.id));
      }
    );

    return NextResponse.json(
      { connected: false },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status, headers: { "Cache-Control": "no-store" } }
      );
    }
    return NextResponse.json(
      { error: "Unable to disconnect Telegram notifications." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
