import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { syncOpportunities } from "../../../../../scripts/sync-opportunities";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function verifyCronSecret(request: Request): { ok: true } | { ok: false; status: 401 | 503; error: string } {
  const configuredSecret = process.env.CRON_SECRET?.trim();
  if (!configuredSecret) {
    return {
      ok: false,
      status: 503,
      error: "CRON_SECRET is not configured.",
    };
  }

  const authHeader = request.headers.get("authorization") ?? "";
  const prefix = "Bearer ";
  if (!authHeader.startsWith(prefix)) {
    return {
      ok: false,
      status: 401,
      error: "Missing or invalid authorization token.",
    };
  }

  const supplied = authHeader.slice(prefix.length).trim();
  const expectedBuf = Buffer.from(configuredSecret, "utf8");
  const suppliedBuf = Buffer.from(supplied, "utf8");

  if (
    expectedBuf.length !== suppliedBuf.length ||
    !timingSafeEqual(expectedBuf, suppliedBuf)
  ) {
    return {
      ok: false,
      status: 401,
      error: "Invalid authorization token.",
    };
  }

  return { ok: true };
}

async function handleSync(request: Request) {
  const auth = verifyCronSecret(request);
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.error },
      { status: auth.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const summary = await syncOpportunities();
    const status = summary.errors.length > 0 && summary.fetched === 0 ? 502 : 200;
    return NextResponse.json(summary, {
      status,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("[cron/sync-opportunities] failed:", error);
    return NextResponse.json(
      { error: "Opportunity sync failed." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function GET(request: Request) {
  return handleSync(request);
}

export async function POST(request: Request) {
  return handleSync(request);
}
