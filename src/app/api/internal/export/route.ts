import { NextResponse } from "next/server";
import { AuthError } from "@/lib/auth";
import {
  recordInternalAuditLog,
  requireInternalAccess,
} from "@/lib/internal-auth";
import {
  loadScopedDomainMetrics,
  type InternalMetricsPayload,
} from "@/lib/internal-metrics";
import {
  buildCsvDocument,
  DOMAIN_REQUIRED_SCOPE,
  hasInternalScope,
  parseMetricsDomain,
  parseTimeRange,
} from "@/lib/internal-rbac";
import { formatTokenAmount } from "@/lib/money";
import {
  checkDistributedRateLimit,
  getClientIp,
  rateLimitResponse,
} from "@/lib/rate-limit";

const NO_STORE = { "Cache-Control": "no-store" };

function payloadToCsv(payload: InternalMetricsPayload): string {
  switch (payload.domain) {
    case "overview":
      return buildCsvDocument(
        ["metric", "value"],
        [
          ["range", payload.range],
          ["gmv_usd", formatTokenAmount(payload.kpis.gmvUsdMicroUnits, 6, 2)],
          ["gmv_idrx", formatTokenAmount(payload.kpis.gmvIdrxUnits, 2, 0)],
          [
            "fee_revenue_usd",
            formatTokenAmount(payload.kpis.feeRevenueUsdMicroUnits, 6, 2),
          ],
          [
            "fee_revenue_idrx",
            formatTokenAmount(payload.kpis.feeRevenueIdrxUnits, 2, 0),
          ],
          ["total_users", payload.kpis.totalUsers],
          ["new_users_in_range", payload.kpis.newUsersInRange],
          ["onboarding_rate_pct", payload.kpis.onboardingRatePct],
          ["payment_success_rate_pct", payload.kpis.paymentSuccessRatePct],
          ["completed_payments_in_range", payload.kpis.completedPaymentsInRange],
          ["active_opportunities", payload.kpis.activeOpportunities],
          ["native_opportunities", payload.kpis.nativeOpportunities],
          ["active_agent_keys", payload.kpis.activeAgentKeys],
          ["telegram_connected_users", payload.kpis.telegramConnectedUsers],
        ]
      );
    case "operations":
      return buildCsvDocument(
        [
          "payment_id",
          "invoice_slug",
          "status",
          "source_chain",
          "target_chain",
          "token",
          "fee_bps",
          "lifi_tool",
          "source_tx_hash",
          "failure_reason",
          "created_at",
        ],
        payload.recentPayments.map((p) => [
          p.id,
          p.invoiceSlug ?? "",
          p.status,
          p.sourceChainName,
          p.targetChainName ?? "",
          p.targetTokenSymbol ?? "",
          p.platformFeeBps,
          p.lifiTool ?? "",
          p.sourceTxHash,
          p.failureReason ?? "",
          p.createdAt,
        ])
      );
    case "business":
      return buildCsvDocument(
        ["dimension", "label", "count", "usd_settled", "idrx_settled", "share_pct"],
        [
          ...payload.byChain.map((item) => [
            "chain",
            item.label,
            item.count,
            formatTokenAmount(item.usdMicroUnits ?? "0", 6, 2),
            formatTokenAmount(item.idrxUnits ?? "0", 2, 0),
            item.sharePct,
          ]),
          ...payload.byToken.map((item) => [
            "token",
            item.label,
            item.count,
            formatTokenAmount(item.usdMicroUnits ?? "0", 6, 2),
            formatTokenAmount(item.idrxUnits ?? "0", 2, 0),
            item.sharePct,
          ]),
        ]
      );
    case "growth":
      return buildCsvDocument(
        ["week", "signups", "onboarded", "activated", "activation_pct"],
        payload.weeklyCohorts.map((c) => [
          c.week,
          c.signups,
          c.onboarded,
          c.activated,
          c.activationPct,
        ])
      );
    case "marketing":
      return buildCsvDocument(
        ["source_name", "origin", "total_count", "active_count", "last_scraped_at"],
        payload.sources.map((s) => [
          s.sourceName,
          s.origin,
          s.totalCount,
          s.activeCount,
          s.lastScrapedAt ?? "",
        ])
      );
  }
}

export async function GET(request: Request) {
  try {
    const rl = await checkDistributedRateLimit({
      key: `internal:export:${getClientIp(request)}`,
      limit: 20,
      windowMs: 60_000,
    });
    if (!rl.allowed) return rateLimitResponse(rl);

    const { searchParams } = new URL(request.url);
    const domain = parseMetricsDomain(searchParams.get("domain"));
    if (!domain) {
      return NextResponse.json(
        { error: "Invalid export domain." },
        { status: 400, headers: NO_STORE }
      );
    }

    const principal = await requireInternalAccess(request, {
      requiredScope: DOMAIN_REQUIRED_SCOPE[domain],
    });
    if (!hasInternalScope(principal.role, "action:export.csv")) {
      return NextResponse.json(
        { error: "Your role does not have permission to export CSV reports." },
        { status: 403, headers: NO_STORE }
      );
    }

    const range = parseTimeRange(searchParams.get("range"));
    const payload = await loadScopedDomainMetrics(principal, domain, { range });
    const csv = payloadToCsv(payload);

    await recordInternalAuditLog({
      principal,
      action: "export.csv",
      targetType: "export",
      targetId: `${domain}:${range}`,
      summary: `Exported ${domain} CSV report (range: ${range})`,
      metadata: { domain, range },
      request,
    });

    const filename = `hira-internal-${domain}-${range}-${new Date().toISOString().slice(0, 10)}.csv`;
    return new Response(csv, {
      status: 200,
      headers: {
        ...NO_STORE,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status, headers: NO_STORE }
      );
    }
    return NextResponse.json(
      { error: "Unable to export report." },
      { status: 500, headers: NO_STORE }
    );
  }
}
