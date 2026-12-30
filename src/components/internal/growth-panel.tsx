"use client";

import { Bot, Repeat, Send, Sparkles, Users } from "lucide-react";
import {
  FunnelSteps,
  KpiCard,
  TrendBarChart,
} from "@/components/internal/internal-charts";
import type { GrowthMetricsPayload } from "@/lib/internal-metrics";

export function GrowthPanel({ data }: { data: GrowthMetricsPayload }) {
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          accent
          label="Activation rate"
          value={`${data.summary.activationRatePct}%`}
          sublabel={`${data.summary.onboardingCompletionRatePct}% completed onboarding`}
          icon={Sparkles}
        />
        <KpiCard
          label="Repeat actor rate"
          value={`${data.summary.repeatActorRatePct}%`}
          sublabel="Activated users with 2+ core actions"
          icon={Repeat}
        />
        <KpiCard
          label="Account mode split"
          value={`${data.summary.talentCount} / ${data.summary.companyCount}`}
          sublabel={`Talent / Company · +${data.summary.newUsersInRange} new in range`}
          icon={Users}
        />
        <KpiCard
          label="Ecosystem stickiness"
          value={`${data.summary.telegramAdoptionRatePct}% TG`}
          sublabel={`${data.summary.activeAgentKeysCount} active agent keys (${data.summary.recentlyUsedAgentKeysCount} used in 7d)`}
          icon={Bot}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <FunnelSteps steps={data.funnel} />
        <TrendBarChart
          title="Daily user signups"
          subtitle="Registration velocity over the selected window"
          points={data.dailySignups}
        />
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="hira-card rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-[var(--hira-ink)]">
              Bounty liquidity &amp; conversion
            </h3>
            <Send
              className="h-4 w-4 text-[var(--hira-ink-muted)]"
              aria-hidden="true"
            />
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-3">
              <dt className="text-[var(--hira-ink-muted)]">Native bounties</dt>
              <dd className="tabular-money mt-1 text-lg font-bold text-[var(--hira-ink)]">
                {data.liquidity.nativeBounties}
              </dd>
            </div>
            <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-3">
              <dt className="text-[var(--hira-ink-muted)]">Submissions</dt>
              <dd className="tabular-money mt-1 text-lg font-bold text-[var(--hira-ink)]">
                {data.liquidity.totalSubmissions}
              </dd>
            </div>
            <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-3">
              <dt className="text-[var(--hira-ink-muted)]">Winners selected</dt>
              <dd className="tabular-money mt-1 text-lg font-bold text-[var(--hira-ink)]">
                {data.liquidity.winnersSelected}
              </dd>
            </div>
            <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-3">
              <dt className="text-[var(--hira-ink-muted)]">Paid conversion</dt>
              <dd className="tabular-money mt-1 text-lg font-bold text-[var(--hira-accent-text)]">
                {data.liquidity.bountyPaidRatePct}%
              </dd>
            </div>
          </dl>
        </section>

        <section className="hira-card rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5">
          <h3 className="font-display text-sm font-semibold text-[var(--hira-ink)]">
            Contract proposal conversion
          </h3>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-3">
              <dt className="text-[var(--hira-ink-muted)]">Native contracts</dt>
              <dd className="tabular-money mt-1 text-lg font-bold text-[var(--hira-ink)]">
                {data.liquidity.nativeContracts}
              </dd>
            </div>
            <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-3">
              <dt className="text-[var(--hira-ink-muted)]">Total proposals</dt>
              <dd className="tabular-money mt-1 text-lg font-bold text-[var(--hira-ink)]">
                {data.liquidity.totalProposals}
              </dd>
            </div>
            <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-3">
              <dt className="text-[var(--hira-ink-muted)]">Proposals hired</dt>
              <dd className="tabular-money mt-1 text-lg font-bold text-[var(--hira-ink)]">
                {data.liquidity.proposalsHired}
              </dd>
            </div>
            <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-3">
              <dt className="text-[var(--hira-ink-muted)]">Hire rate</dt>
              <dd className="tabular-money mt-1 text-lg font-bold text-[var(--hira-accent-text)]">
                {data.liquidity.contractHireRatePct}%
              </dd>
            </div>
          </dl>
        </section>
      </div>

      <section className="hira-card rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5">
        <h3 className="font-display text-sm font-semibold text-[var(--hira-ink)]">
          Weekly signup cohorts
        </h3>
        <p className="text-xs text-[var(--hira-ink-muted)]">
          Recent ISO-week signup cohorts tracked through onboarding and first
          workflow action.
        </p>

        {data.weeklyCohorts.length === 0 ? (
          <p className="mt-4 text-xs text-[var(--hira-ink-muted)]">
            No cohort data yet.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--hira-border)] text-[11px] font-semibold tracking-wider text-[var(--hira-ink-muted)] uppercase">
                  <th className="py-2 pr-4">Cohort week</th>
                  <th className="py-2 pr-4">Signups</th>
                  <th className="py-2 pr-4">Onboarded</th>
                  <th className="py-2 pr-4">Activated</th>
                  <th className="py-2">Activation %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--hira-border)]">
                {data.weeklyCohorts.map((c) => (
                  <tr key={c.week}>
                    <td className="py-2.5 pr-4 font-mono font-medium text-[var(--hira-ink)]">
                      {c.week}
                    </td>
                    <td className="py-2.5 pr-4 tabular-money">{c.signups}</td>
                    <td className="py-2.5 pr-4 tabular-money">{c.onboarded}</td>
                    <td className="py-2.5 pr-4 tabular-money">{c.activated}</td>
                    <td className="py-2.5 tabular-money font-semibold text-[var(--hira-accent-text)]">
                      {c.activationPct}%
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
