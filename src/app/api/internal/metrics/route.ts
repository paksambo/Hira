import { NextResponse } from "next/server";
import { AuthError } from "@/lib/auth";
import { requireInternalAccess } from "@/lib/internal-auth";
import { loadScopedDomainMetrics } from "@/lib/internal-metrics";
import {
  DOMAIN_REQUIRED_SCOPE,
  parseMetricsDomain,
  parseTimeRange,
} from "@/lib/internal-rbac";
import {
  checkDistributedRateLimit,
  getClientIp,
  rateLimitResponse,
} from "@/lib/rate-limit";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  try {
    const rl = await checkDistributedRateLimit({
      key: `internal:metrics:${getClientIp(request)}`,
      limit: 90,
      windowMs: 60_000,
    });
    if (!rl.allowed) return rateLimitResponse(rl);

    const { searchParams } = new URL(request.url);
    const domain = parseMetricsDomain(searchParams.get("domain"));
    if (!domain) {
      return NextResponse.json(
        {
          error:
            "Invalid or missing domain. Allowed: overview, operations, business, growth, marketing.",
        },
        { status: 400, headers: NO_STORE }
      );
    }

    const principal = await requireInternalAccess(request, {
      requiredScope: DOMAIN_REQUIRED_SCOPE[domain],
    });

    const range = parseTimeRange(searchParams.get("range"));
    const search = searchParams.get("search") ?? undefined;
    const statusFilter = searchParams.get("status") ?? undefined;
    const originFilter = searchParams.get("origin") ?? undefined;

    const payload = await loadScopedDomainMetrics(principal, domain, {
      range,
      search,
      statusFilter,
      originFilter,
    });

    return NextResponse.json(payload, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status, headers: NO_STORE }
      );
    }
    return NextResponse.json(
      { error: "Unable to load internal monitoring metrics." },
      { status: 500, headers: NO_STORE }
    );
  }
}
