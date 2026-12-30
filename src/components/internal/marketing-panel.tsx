"use client";

import { Briefcase, Lock, Megaphone, Sparkles, Users } from "lucide-react";
import { StatusBadge } from "@/components/ui/badge";
import {
  BreakdownBars,
  KpiCard,
  TrendBarChart,
} from "@/components/internal/internal-charts";
import type { MarketingMetricsPayload } from "@/lib/internal-metrics";

export function MarketingPanel({ data }: { data: MarketingMetricsPayload }) {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] px-4 py-2.5 text-xs text-[var(--hira-accent-text)]">
        <span className="flex items-center gap-2 font-medium">
          <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          PII-free Marketing scope: aggregated acquisition &amp; supply metrics
          only (emails, wallet addresses, and financial records are excluded).
        </span>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          accent
          label="New signups in range"
          value={data.summary.newSignupsInRange.toLocaleString()}
          sublabel={`${data.summary.totalSignups.toLocaleString()} total registered`}
          icon={Megaphone}
        />
        <KpiCard
          label="Onboarding completion"
          value={`${data.summary.onboardingCompletionRatePct}%`}
          sublabel={`Telegram opt-in: ${data.summary.telegramOptInRatePct}%`}
          icon={Sparkles}
        />
        <KpiCard
          label="Audience split"
          value={`${data.summary.talentSharePct}% Talent`}
          sublabel={`${data.summary.companySharePct}% Company accounts`}
          icon={Users}
        />
        <KpiCard
          label="Active opportunity supply"
          value={data.summary.totalActiveOpportunities.toLocaleString()}
          sublabel={`${data.summary.nativeActiveOpportunities} native · ${data.summary.externalActiveOpportunities} external feeds`}
          icon={Briefcase}
        />
      </div>

      <TrendBarChart
        title="Daily acquisition velocity"
        subtitle="Aggregated daily account signups (no user-level identifiers)"
        points={data.dailySignups}
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <BreakdownBars
          title="Opportunity supply by category"
          items={data.byCategory}
        />
        <BreakdownBars
          title="Opportunity supply by engagement type"
          items={data.byJobType}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="hira-card rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5">
          <h3 className="font-display text-sm font-semibold text-[var(--hira-ink)]">
            Supply channels &amp; feed freshness
          </h3>
          <p className="mt-0.5 text-xs text-[var(--hira-ink-muted)]">
            Native postings vs external job board syndication sources.
          </p>

          {data.sources.length === 0 ? (
            <p className="mt-4 text-xs text-[var(--hira-ink-muted)]">
              No supply sources indexed yet.
            </p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--hira-border)] text-[11px] font-semibold tracking-wider text-[var(--hira-ink-muted)] uppercase">
                    <th className="py-2 pr-3">Source</th>
                    <th className="py-2 pr-3">Origin</th>
                    <th className="py-2 pr-3">Active / Total</th>
                    <th className="py-2">Last synced</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--hira-border)]">
                  {data.sources.map((src) => (
                    <tr key={`${src.origin}-${src.sourceName}`}>
                      <td className="py-2.5 pr-3 font-medium text-[var(--hira-ink)]">
                        {src.sourceName}
                      </td>
                      <td className="py-2.5 pr-3">
                        <StatusBadge
                          tone={src.origin === "NATIVE" ? "paid" : "neutral"}
                        >
                          {src.origin}
                        </StatusBadge>
                      </td>
                      <td className="py-2.5 pr-3 tabular-money">
                        {src.activeCount} / {src.totalCount}
                      </td>
                      <td className="py-2.5 tabular-money text-[var(--hira-ink-muted)]">
                        {src.lastScrapedAt
                          ? new Date(src.lastScrapedAt).toLocaleDateString()
                          : "-"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="hira-card rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5">
          <h3 className="font-display text-sm font-semibold text-[var(--hira-ink)]">
            Top demand tags &amp; skills
          </h3>
          <p className="mt-0.5 text-xs text-[var(--hira-ink-muted)]">
            Most frequent tags across active opportunities for campaign targeting.
          </p>

          {data.topTags.length === 0 ? (
            <p className="mt-4 text-xs text-[var(--hira-ink-muted)]">
              No tags available on active opportunities.
            </p>
          ) : (
            <div className="mt-4 flex flex-wrap gap-2">
              {data.topTags.map((item) => (
                <span
                  key={item.tag}
                  className="inline-flex items-center gap-1.5 rounded-[var(--hira-radius-pill)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--hira-ink)]"
                >
                  <span>#{item.tag}</span>
                  <span className="tabular-money text-[11px] text-[var(--hira-ink-muted)]">
                    {item.count} ({item.sharePct}%)
                  </span>
                </span>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
