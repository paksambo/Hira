"use client";

import {
  ArrowLeftRight,
  CheckCircle2,
  Coins,
  DollarSign,
  TrendingUp,
} from "lucide-react";
import {
  BreakdownBars,
  KpiCard,
  TrendBarChart,
} from "@/components/internal/internal-charts";
import type { BusinessMetricsPayload } from "@/lib/internal-metrics";
import { formatTokenAmount } from "@/lib/money";

export function BusinessPanel({ data }: { data: BusinessMetricsPayload }) {
  const settledUsd = formatTokenAmount(data.summary.settledUsdMicroUnits, 6, 2);
  const settledIdrx = formatTokenAmount(data.summary.settledIdrxUnits, 2, 0);
  const pendingUsd = formatTokenAmount(data.summary.pendingUsdMicroUnits, 6, 2);
  const feeUsd = formatTokenAmount(data.summary.estimatedFeeUsdMicroUnits, 6, 2);
  const feeIdrx = formatTokenAmount(data.summary.estimatedFeeIdrxUnits, 2, 0);
  const avgUsd = formatTokenAmount(data.summary.avgSettledUsdMicroUnits, 6, 2);

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          accent
          label="Settled GMV (USD stablecoins)"
          value={`$${settledUsd}`}
          sublabel={`Pending pipeline: $${pendingUsd}`}
          icon={DollarSign}
        />
        <KpiCard
          label="Settled IDRX volume"
          value={`${settledIdrx} IDRX`}
          sublabel={`Est. IDRX fee: ${feeIdrx} IDRX`}
          icon={Coins}
        />
        <KpiCard
          label="Est. fee revenue (0.3%)"
          value={`$${feeUsd}`}
          sublabel={`${data.summary.routedFeeBearingCount} routed · ${data.summary.directZeroFeeCount} direct (0%)`}
          icon={TrendingUp}
        />
        <KpiCard
          label="Invoice completion"
          value={`${data.summary.invoiceCompletionRatePct}%`}
          sublabel={`${data.summary.completedInvoices}/${data.summary.totalInvoices} invoices · avg $${avgUsd}`}
          icon={CheckCircle2}
        />
      </div>

      <TrendBarChart
        title="Daily settled volume (USD)"
        subtitle="Completed USDC, USDT, and DAI settlements aggregated by day"
        points={data.dailySettledUsd}
        valuePrefix="$"
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <BreakdownBars
          title="Volume by settlement network"
          subtitle="Completed settlements grouped by destination chain"
          items={data.byChain}
          showCurrency
        />
        <BreakdownBars
          title="Volume by token"
          subtitle="Completed settlements grouped by target stablecoin"
          items={data.byToken}
          showCurrency
        />
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <BreakdownBars
          title="Invoice statuses"
          items={data.byInvoiceStatus}
        />
        <BreakdownBars
          title="Payment schedule type"
          items={data.byPaymentType}
        />
        <BreakdownBars title="Checkout mode" items={data.byMode} />
      </div>

      <section className="hira-card rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-semibold text-[var(--hira-ink)]">
              Top accounts by settled volume
            </h3>
            <p className="text-xs text-[var(--hira-ink-muted)]">
              Aggregated commercial volume (display labels only, no wallet PII).
            </p>
          </div>
          <ArrowLeftRight
            className="h-4 w-4 text-[var(--hira-ink-muted)]"
            aria-hidden="true"
          />
        </div>

        {data.topCompanies.length === 0 ? (
          <p className="mt-4 text-xs text-[var(--hira-ink-muted)]">
            No completed settlements in this timeframe.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--hira-border)] text-[11px] font-semibold tracking-wider text-[var(--hira-ink-muted)] uppercase">
                  <th className="py-2 pr-4">Account</th>
                  <th className="py-2 pr-4">Settled count</th>
                  <th className="py-2 pr-4">USD settled</th>
                  <th className="py-2">IDRX settled</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--hira-border)]">
                {data.topCompanies.map((c) => (
                  <tr key={c.label}>
                    <td className="py-2.5 pr-4 font-medium text-[var(--hira-ink)]">
                      {c.label}
                    </td>
                    <td className="py-2.5 pr-4 tabular-money text-[var(--hira-ink-secondary)]">
                      {c.invoiceCount}
                    </td>
                    <td className="py-2.5 pr-4 tabular-money font-medium text-[var(--hira-ink)]">
                      ${formatTokenAmount(c.settledUsdMicroUnits, 6, 2)}
                    </td>
                    <td className="py-2.5 tabular-money text-[var(--hira-ink-secondary)]">
                      {formatTokenAmount(c.settledIdrxUnits, 2, 0)} IDRX
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
