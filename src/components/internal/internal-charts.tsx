"use client";

import { useState } from "react";
import type { InternalRole } from "@/db/schema";
import type { BreakdownItem, DailySeriesPoint } from "@/lib/internal-metrics";
import { formatTokenAmount } from "@/lib/money";
import { cn } from "@/lib/utils";

const ROLE_STYLES: Record<InternalRole, string> = {
  OWNER:
    "border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] text-[var(--hira-accent-text)]",
  ADMIN:
    "border-[var(--hira-status-pending-border)] bg-[var(--hira-status-pending-bg)] text-[var(--hira-status-pending-fg)]",
  BUSINESS:
    "border-[var(--hira-status-paid-border)] bg-[var(--hira-status-paid-bg)] text-[var(--hira-status-paid-fg)]",
  GROWTH:
    "border-[var(--hira-border-hover)] bg-[var(--hira-subtle)] text-[var(--hira-ink)]",
  MARKETING:
    "border-[var(--hira-status-locked-border)] bg-[var(--hira-status-locked-bg)] text-[var(--hira-status-locked-fg)]",
};

const ROLE_LABELS: Record<InternalRole, string> = {
  OWNER: "Owner",
  ADMIN: "Admin",
  BUSINESS: "Business",
  GROWTH: "Growth",
  MARKETING: "Marketing",
};

export function RoleBadge({
  role,
  className,
}: {
  role: InternalRole;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-[var(--hira-radius-pill)] border px-2.5 py-0.5 text-xs font-semibold tracking-wide",
        ROLE_STYLES[role],
        className
      )}
    >
      {ROLE_LABELS[role]}
    </span>
  );
}

export function KpiCard({
  label,
  value,
  sublabel,
  icon: Icon,
  accent = false,
  className,
}: {
  label: string;
  value: string;
  sublabel?: string;
  icon?: React.ComponentType<{ className?: string }>;
  accent?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "hira-card rounded-[var(--hira-radius-card)] border p-4 sm:p-5",
        accent
          ? "hira-vault"
          : "border-[var(--hira-border)] bg-[var(--hira-surface)] text-[var(--hira-ink)]",
        className
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <p
          className={cn(
            "text-xs font-medium",
            accent
              ? "text-[var(--hira-vault-muted)]"
              : "text-[var(--hira-ink-muted)]"
          )}
        >
          {label}
        </p>
        {Icon ? (
          <Icon
            className={cn(
              "h-4 w-4 shrink-0",
              accent
                ? "text-[var(--hira-promo-accent)]"
                : "text-[var(--hira-ink-muted)]"
            )}
            aria-hidden="true"
          />
        ) : null}
      </div>
      <p className="tabular-money mt-2 text-2xl font-bold tracking-tight">
        {value}
      </p>
      {sublabel ? (
        <p
          className={cn(
            "mt-1 text-xs",
            accent
              ? "text-[var(--hira-vault-muted)]"
              : "text-[var(--hira-ink-secondary)]"
          )}
        >
          {sublabel}
        </p>
      ) : null}
    </div>
  );
}

export function TrendBarChart({
  title,
  subtitle,
  points,
  valuePrefix = "",
  valueSuffix = "",
  emptyLabel = "No activity recorded in this timeframe.",
}: {
  title: string;
  subtitle?: string;
  points: readonly DailySeriesPoint[];
  valuePrefix?: string;
  valueSuffix?: string;
  emptyLabel?: string;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const maxVal = points.reduce((m, p) => (p.value > m ? p.value : m), 0);
  const totalVal = points.reduce((sum, p) => sum + p.value, 0);
  const hovered = hoveredIdx !== null ? points[hoveredIdx] : null;

  return (
    <section className="hira-card rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-display text-sm font-semibold text-[var(--hira-ink)]">
            {title}
          </h3>
          {subtitle ? (
            <p className="mt-0.5 text-xs text-[var(--hira-ink-muted)]">
              {subtitle}
            </p>
          ) : null}
        </div>
        <div className="text-right">
          <p className="tabular-money text-sm font-semibold text-[var(--hira-ink)]">
            {hovered
              ? `${valuePrefix}${hovered.value.toLocaleString()}${valueSuffix}`
              : `${valuePrefix}${totalVal.toLocaleString()}${valueSuffix}`}
          </p>
          <p className="text-[11px] text-[var(--hira-ink-muted)]">
            {hovered ? hovered.date : "Period total"}
          </p>
        </div>
      </div>

      {maxVal === 0 ? (
        <div className="mt-6 flex h-36 items-center justify-center rounded-[var(--hira-radius-control)] border border-dashed border-[var(--hira-border)] bg-[var(--hira-canvas)] px-4 text-center text-xs text-[var(--hira-ink-muted)]">
          {emptyLabel}
        </div>
      ) : (
        <div className="mt-5">
          <div
            className="flex h-36 items-end gap-1"
            role="img"
            aria-label={`${title} bar chart`}
          >
            {points.map((point, idx) => {
              const heightPct = Math.max(
                point.value > 0 ? 6 : 2,
                Math.round((point.value / maxVal) * 100)
              );
              const isActive = hoveredIdx === idx;
              return (
                <button
                  key={point.date}
                  type="button"
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  onFocus={() => setHoveredIdx(idx)}
                  onBlur={() => setHoveredIdx(null)}
                  aria-label={`${point.date}: ${valuePrefix}${point.value}${valueSuffix}`}
                  className="group flex h-full flex-1 items-end rounded-t-sm focus-visible:outline-2"
                >
                  <span
                    style={{ height: `${heightPct}%` }}
                    className={cn(
                      "block w-full rounded-t-[3px] transition-colors",
                      point.value === 0
                        ? "bg-[var(--hira-subtle)]"
                        : isActive
                          ? "bg-[var(--hira-accent)]"
                          : "bg-[var(--hira-accent-bg)]/80 group-hover:bg-[var(--hira-accent)]"
                    )}
                  />
                </button>
              );
            })}
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] text-[var(--hira-ink-muted)]">
            <span>{points[0]?.date.slice(5) ?? ""}</span>
            <span>
              {points[Math.floor(points.length / 2)]?.date.slice(5) ?? ""}
            </span>
            <span>{points[points.length - 1]?.date.slice(5) ?? ""}</span>
          </div>
        </div>
      )}
    </section>
  );
}

export function BreakdownBars({
  title,
  subtitle,
  items,
  showCurrency = false,
  emptyLabel = "No data yet.",
}: {
  title: string;
  subtitle?: string;
  items: readonly BreakdownItem[];
  showCurrency?: boolean;
  emptyLabel?: string;
}) {
  return (
    <section className="hira-card rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5">
      <h3 className="font-display text-sm font-semibold text-[var(--hira-ink)]">
        {title}
      </h3>
      {subtitle ? (
        <p className="mt-0.5 text-xs text-[var(--hira-ink-muted)]">
          {subtitle}
        </p>
      ) : null}

      {items.length === 0 ? (
        <p className="mt-4 rounded-[var(--hira-radius-control)] border border-dashed border-[var(--hira-border)] bg-[var(--hira-canvas)] p-4 text-center text-xs text-[var(--hira-ink-muted)]">
          {emptyLabel}
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {items.map((item) => {
            const usd =
              showCurrency && item.usdMicroUnits && item.usdMicroUnits !== "0"
                ? `$${formatTokenAmount(item.usdMicroUnits, 6, 2)}`
                : null;
            const idrx =
              showCurrency && item.idrxUnits && item.idrxUnits !== "0"
                ? `${formatTokenAmount(item.idrxUnits, 2, 0)} IDRX`
                : null;
            return (
              <li key={item.key} className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="truncate font-medium text-[var(--hira-ink)]">
                    {item.label}
                  </span>
                  <span className="tabular-money shrink-0 text-[var(--hira-ink-secondary)]">
                    {usd ? `${usd} · ` : ""}
                    {idrx ? `${idrx} · ` : ""}
                    {item.count.toLocaleString()} ({item.sharePct}%)
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--hira-subtle)]">
                  <div
                    className="h-full rounded-full bg-[var(--hira-accent-bg)] transition-all duration-300"
                    style={{ width: `${Math.max(item.sharePct > 0 ? 3 : 0, item.sharePct)}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function FunnelSteps({
  steps,
}: {
  steps: ReadonlyArray<{
    readonly step: string;
    readonly count: number;
    readonly conversionFromPrevPct: number;
    readonly conversionFromTopPct: number;
  }>;
}) {
  return (
    <section className="hira-card rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5">
      <h3 className="font-display text-sm font-semibold text-[var(--hira-ink)]">
        Activation funnel
      </h3>
      <p className="mt-0.5 text-xs text-[var(--hira-ink-muted)]">
        Account progression from signup through first on-chain settlement.
      </p>
      <ol className="mt-4 space-y-3">
        {steps.map((s, idx) => (
          <li key={s.step} className="space-y-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
              <span className="font-medium text-[var(--hira-ink)]">
                {idx + 1}. {s.step}
              </span>
              <span className="tabular-money text-[var(--hira-ink-secondary)]">
                {s.count.toLocaleString()} accounts · {s.conversionFromTopPct}% of
                total
                {idx > 0 ? ` (${s.conversionFromPrevPct}% step)` : ""}
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--hira-subtle)]">
              <div
                className="h-full rounded-full bg-[var(--hira-accent-bg)] transition-all duration-300"
                style={{
                  width: `${Math.max(s.count > 0 ? 4 : 0, s.conversionFromTopPct)}%`,
                }}
              />
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
