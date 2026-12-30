import { NextResponse } from "next/server";
import { AuthError } from "@/lib/auth";
import {
  requireInternalAccess,
  serializeInternalPrincipal,
} from "@/lib/internal-auth";
import {
  checkDistributedRateLimit,
  getClientIp,
  rateLimitResponse,
} from "@/lib/rate-limit";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  try {
    const rl = await checkDistributedRateLimit({
      key: `internal:me:${getClientIp(request)}`,
      limit: 60,
      windowMs: 60_000,
    });
    if (!rl.allowed) return rateLimitResponse(rl);

    const principal = await requireInternalAccess(request);
    return NextResponse.json(
      { internal: serializeInternalPrincipal(principal) },
      { headers: NO_STORE }
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status, headers: NO_STORE }
      );
    }
    return NextResponse.json(
      { error: "Unable to verify internal access." },
      { status: 500, headers: NO_STORE }
    );
  }
}
