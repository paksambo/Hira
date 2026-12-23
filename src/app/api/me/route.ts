import { NextResponse } from "next/server";
import {
  AuthError,
  getOrCreateAuthenticatedUser,
  serializePublicUser,
} from "@/lib/auth";
import { resolvePostAuthRoute } from "@/lib/onboarding-schema";

export async function GET(request: Request) {
  try {
    const user = await getOrCreateAuthenticatedUser(request, {
      forceWalletSync: true,
    });
    const { searchParams } = new URL(request.url);
    const returnTo = searchParams.get("returnTo");

    return NextResponse.json(
      {
        user: serializePublicUser(user),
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
