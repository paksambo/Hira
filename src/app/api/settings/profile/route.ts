import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { isSupportedChainId } from "@/config/chains";
import { getTokenBySymbol, SUPPORTED_TOKEN_SYMBOLS } from "@/config/tokens";
import { withRlsContext } from "@/db";
import { USER_MODES, users } from "@/db/schema";
import {
  AuthError,
  getOrCreateAuthenticatedUser,
  serializePublicUser,
} from "@/lib/auth";
import { checkDistributedRateLimit, rateLimitResponse } from "@/lib/rate-limit";

const optionalEmailSchema = z
  .string()
  .trim()
  .refine(
    (val) => val === "" || z.email().safeParse(val).success,
    "Enter a valid email address."
  )
  .transform((val) => (val === "" ? null : val.toLowerCase()));

const optionalTelegramSchema = z
  .string()
  .trim()
  .transform((val) => val.replace(/^@+/, ""))
  .refine(
    (val) => val === "" || /^[a-zA-Z0-9_]{3,32}$/.test(val),
    "Telegram handle must be 3 to 32 letters, numbers, or underscores."
  )
  .transform((val) => (val === "" ? null : val));

const profilePatchSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(2, "Display name must be at least 2 characters.")
    .max(80, "Display name must be 80 characters or fewer.")
    .optional(),
  defaultMode: z.enum(USER_MODES).optional(),
  email: optionalEmailSchema.nullable().optional(),
  telegramHandle: optionalTelegramSchema.nullable().optional(),
  defaultPayoutChainId: z
    .number()
    .int()
    .refine((id) => isSupportedChainId(id), "Select a supported payout network.")
    .nullable()
    .optional(),
  defaultPayoutToken: z.enum(SUPPORTED_TOKEN_SYMBOLS).nullable().optional(),
});

export async function PATCH(request: Request) {
  try {
    const user = await getOrCreateAuthenticatedUser(request);
    const rate = await checkDistributedRateLimit({
      key: `settings-profile:${user.id}`,
      limit: 20,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      return rateLimitResponse(rate);
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON payload." },
        { status: 400 }
      );
    }

    const parsed = profilePatchSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Please review the highlighted fields.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const nextChainId =
      data.defaultPayoutChainId !== undefined
        ? data.defaultPayoutChainId
        : user.defaultPayoutChainId;
    const nextToken =
      data.defaultPayoutToken !== undefined
        ? data.defaultPayoutToken
        : user.defaultPayoutToken;

    const hasChain = nextChainId != null;
    const hasToken = nextToken != null;

    if (hasChain !== hasToken) {
      return NextResponse.json(
        {
          error: "Select both a default payout network and asset.",
          fieldErrors: {
            [hasChain ? "defaultPayoutToken" : "defaultPayoutChainId"]: [
              "Select both a default payout network and asset.",
            ],
          },
        },
        { status: 400 }
      );
    }

    if (hasChain && hasToken && !getTokenBySymbol(nextChainId, nextToken)) {
      return NextResponse.json(
        {
          error: `${nextToken} is not supported on the selected network.`,
          fieldErrors: {
            defaultPayoutToken: [
              `${nextToken} is not supported on the selected network.`,
            ],
          },
        },
        { status: 400 }
      );
    }

    const updated = await withRlsContext(
      { userId: user.id, walletAddress: user.walletAddress },
      async (tx) => {
        const [row] = await tx
          .update(users)
          .set({
            displayName:
              data.displayName !== undefined
                ? data.displayName
                : user.displayName,
            defaultMode:
              data.defaultMode !== undefined
                ? data.defaultMode
                : user.defaultMode,
            email: data.email !== undefined ? data.email : user.email,
            telegramHandle:
              data.telegramHandle !== undefined
                ? data.telegramHandle
                : user.telegramHandle,
            defaultPayoutChainId: nextChainId,
            defaultPayoutToken: nextToken,
          })
          .where(eq(users.id, user.id))
          .returning();
        return row;
      }
    );

    if (!updated) {
      return NextResponse.json(
        { error: "Unable to update profile." },
        { status: 500 }
      );
    }

    return NextResponse.json(
      { user: serializePublicUser(updated) },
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
      { error: "Unable to update profile." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
