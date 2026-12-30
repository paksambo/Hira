import { NextResponse } from "next/server";
import {
  AuthError,
  getOrCreateAuthenticatedUser,
  serializePublicUser,
} from "@/lib/auth";
import { resolveInternalAccess } from "@/lib/internal-auth";
import { resolvePostAuthRoute } from "@/lib/onboarding-schema";

export async function GET(request: Request) {
  try {
    const user = await getOrCreateAuthenticatedUser(request, {
      forceWalletSync: true,
    });
    const internalPrincipal = await resolveInternalAccess(user).catch(() => null);
    const { searchParams } = new URL(request.url);
    const returnTo = searchParams.get("returnTo");

    return NextResponse.json(
      {
        user: {
          ...serializePublicUser(user),
          internalRole: internalPrincipal?.role ?? null,
        },
        redirectTo: resolvePostAuthRoute(user.onboardingCompleted, returnTo),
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
      { error: "Unable to load account profile." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
