"use client";

import {
  Activity,
  AlertTriangle,
  Bot,
  Briefcase,
  DollarSign,
  ShieldCheck,
  TrendingUp,
  Users,
} from "lucide-react";
import { StatusBadge } from "@/components/ui/badge";
import {
  KpiCard,
  RoleBadge,
  TrendBarChart,
} from "@/components/internal/internal-charts";
import type { InternalRole } from "@/db/schema";
import type { OverviewMetricsPayload } from "@/lib/internal-metrics";
import type { InternalTab } from "@/lib/internal-rbac";
import { formatTokenAmount } from "@/lib/money";

export function OverviewPanel({
  data,
  onNavigateTab,
}: {
  data: OverviewMetricsPayload;
  onNavigateTab: (tab: InternalTab) => void;
}) {
  const gmvUsd = formatTokenAmount(data.kpis.gmvUsdMicroUnits, 6, 2);
  const gmvIdrx = formatTokenAmount(data.kpis.gmvIdrxUnits, 2, 0);
  const feeUsd = formatTokenAmount(data.kpis.feeRevenueUsdMicroUnits, 6, 2);
  const feeIdrx = formatTokenAmount(data.kpis.feeRevenueIdrxUnits, 2, 0);

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          accent
          label="Settled GMV (USD)"
          value={`$${gmvUsd}`}
          sublabel={
            data.kpis.gmvIdrxUnits !== "0"
              ? `+ ${gmvIdrx} IDRX settled`
              : `${data.kpis.completedPaymentsInRange} completed settlements`
          }
          icon={DollarSign}
        />
        <KpiCard
          label="Est. fee revenue (0.3%)"
          value={`$${feeUsd}`}
          sublabel={
            data.kpis.feeRevenueIdrxUnits !== "0"
              ? `+ ${feeIdrx} IDRX · direct transfers 0%`
              : "Swap & bridge routes only"
          }
          icon={TrendingUp}
        />
        <KpiCard
          label="Total accounts"
          value={data.kpis.totalUsers.toLocaleString()}
          sublabel={`+${data.kpis.newUsersInRange} in range · ${data.kpis.onboardingRatePct}% onboarded`}
          icon={Users}
        />
        <KpiCard
          label="Payment success rate"
          value={`${data.kpis.paymentSuccessRatePct}%`}
          sublabel={`${data.kpis.activeOpportunities} active listings (${data.kpis.nativeOpportunities} native)`}
          icon={Activity}
        />
      </div>

      {data.alerts.length > 0 ? (
        <section className="hira-card rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-4">
          <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-[var(--hira-ink-muted)] uppercase">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            Operational alerts
          </div>
          <div className="mt-3 grid gap-3 md:grid-cols-3">
            {data.alerts.map((alert) => (
              <div
                key={alert.title}
                className="flex items-start justify-between gap-3 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-3"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[var(--hira-ink)]">
                    {alert.title}
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--hira-ink-secondary)]">
                    {alert.detail}
                  </p>
                </div>
                <StatusBadge tone={alert.severity}>{alert.count}</StatusBadge>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <TrendBarChart
          title="Daily account signups"
          subtitle="New Privy accounts initialized in Hira"
          points={data.dailySignups}
        />
        <TrendBarChart
          title="Daily completed settlements"
          subtitle="On-chain verified milestone payments"
          points={data.dailyCompletedPayments}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <button
          type="button"
          onClick={() => onNavigateTab("operations")}
          className="hira-card hira-card-interactive rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-4 text-left"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--hira-ink-muted)] uppercase">
              Operations
            </span>
            <Briefcase className="h-4 w-4 text-[var(--hira-ink-muted)]" />
          </div>
          <p className="mt-2 text-sm font-semibold text-[var(--hira-ink)]">
            Moderation &amp; payment health
          </p>
          <p className="mt-1 text-xs text-[var(--hira-ink-secondary)]">
            {data.kpis.activeOpportunities} active listings ·{" "}
            {data.kpis.telegramConnectedUsers} Telegram linked
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab("growth")}
          className="hira-card hira-card-interactive rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-4 text-left"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--hira-ink-muted)] uppercase">
              Growth &amp; Agents
            </span>
            <Bot className="h-4 w-4 text-[var(--hira-ink-muted)]" />
          </div>
          <p className="mt-2 text-sm font-semibold text-[var(--hira-ink)]">
            Funnel, cohorts &amp; AI keys
          </p>
          <p className="mt-1 text-xs text-[var(--hira-ink-secondary)]">
            {data.kpis.activeAgentKeys} active AI agent API keys
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab("roles")}
          className="hira-card hira-card-interactive rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-4 text-left"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--hira-ink-muted)] uppercase">
              Access Control
            </span>
            <ShieldCheck className="h-4 w-4 text-[var(--hira-ink-muted)]" />
          </div>
          <p className="mt-2 text-sm font-semibold text-[var(--hira-ink)]">
            Internal RBAC roster
          </p>
          <p className="mt-1 text-xs text-[var(--hira-ink-secondary)]">
            {data.kpis.activeInternalMembers} database role assignments active
          </p>
        </button>
      </div>

      <section className="hira-card rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-semibold text-[var(--hira-ink)]">
              Recent internal audit trail
            </h3>
            <p className="text-xs text-[var(--hira-ink-muted)]">
              Latest role assignments, moderation updates, and CSV exports.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab("audit")}
            className="text-xs font-semibold text-[var(--hira-accent-text)] hover:underline"
          >
            View all logs
          </button>
        </div>

        {data.recentAudit.length === 0 ? (
          <p className="mt-4 text-xs text-[var(--hira-ink-muted)]">
            No internal audit actions recorded yet.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-[var(--hira-border)]">
            {data.recentAudit.map((entry) => (
              <li
                key={entry.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <RoleBadge role={entry.actorRole as InternalRole} />
                  <span className="font-mono text-[11px] text-[var(--hira-ink-muted)]">
                    {entry.action}
                  </span>
                  <span className="truncate text-[var(--hira-ink)]">
                    {entry.summary}
                  </span>
                </div>
                <span className="tabular-money shrink-0 text-[11px] text-[var(--hira-ink-muted)]">
                  {new Date(entry.createdAt).toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
