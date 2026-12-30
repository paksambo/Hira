import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { withRlsContext } from "@/db";
import { users } from "@/db/schema";
import {
  AuthError,
  getOrCreateAuthenticatedUser,
  serializePublicUser,
} from "@/lib/auth";
import {
  onboardingSchema,
  resolvePostAuthRoute,
} from "@/lib/onboarding-schema";
import { checkDistributedRateLimit, rateLimitResponse } from "@/lib/rate-limit";

export async function POST(request: Request) {
  try {
    const user = await getOrCreateAuthenticatedUser(request);
    const rate = await checkDistributedRateLimit({
      key: `onboarding:${user.id}`,
      limit: 10,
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

    const parsed = onboardingSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Please review the highlighted fields.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const {
      defaultMode,
      displayName,
      email,
      telegramHandle,
      defaultPayoutChainId,
      defaultPayoutToken,
    } = parsed.data;

    const updated = await withRlsContext(
      { userId: user.id, walletAddress: user.walletAddress },
      async (tx) => {
        const [row] = await tx
          .update(users)
          .set({
            defaultMode,
            displayName,
            email: email !== undefined ? email : user.email,
            telegramHandle: telegramHandle ?? null,
            defaultPayoutChainId:
              defaultMode === "TALENT" ? (defaultPayoutChainId ?? null) : null,
            defaultPayoutToken:
              defaultMode === "TALENT" ? (defaultPayoutToken ?? null) : null,
            onboardingCompleted: true,
          })
          .where(eq(users.id, user.id))
          .returning();
        return row;
      }
    );

    if (!updated) {
      return NextResponse.json(
        { error: "Unable to save onboarding profile." },
        { status: 500 }
      );
    }

    const { searchParams } = new URL(request.url);
    const returnTo = searchParams.get("returnTo");

    return NextResponse.json(
      {
        user: serializePublicUser(updated),
        redirectTo: resolvePostAuthRoute(true, returnTo),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { error: "Unable to complete onboarding." },
      { status: 500 }
    );
  }
}
