"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  FilePlus2,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { getChainConfig } from "@/config/chains";
import type {
  InvoiceMode,
  InvoiceStatus,
  MilestoneStatus,
  OpportunityCategory,
  OpportunityJobType,
  OpportunityOrigin,
  PaymentType,
} from "@/db/schema";
import { formatTokenAmount, toBigIntUnits } from "@/lib/money";
import { cn } from "@/lib/utils";

interface DashboardMilestone {
  id: string;
  sequenceOrder: number;
  title: string;
  amountUnits: string;
  status: MilestoneStatus;
}

interface DashboardInvoice {
  id: string;
  slug: string;
  mode: InvoiceMode;
  paymentType: PaymentType;
  title: string;
  recipientAddress: string;
  targetChainId: number;
  targetTokenSymbol: string;
  targetTokenDecimals: number;
  totalAmountUnits: string;
  status: InvoiceStatus;
  expiresAt: string;
  createdAt: string;
  milestones?: DashboardMilestone[];
}

interface DashboardOpportunity {
  id: string;
  origin: OpportunityOrigin;
  sourceName: string;
  sourceUrl: string | null;
  title: string;
  companyName: string;
  category: OpportunityCategory;
  jobType: OpportunityJobType;
  compensationText: string | null;
  budgetUnits: string | null;
  fundsVerified: boolean;
  reputation?: {
    paidCount: number;
    totalBounties: number;
  };
}

interface InvoiceStats {
  totalSettledUnits: string;
  pendingUnits: string;
  activeCount: number;
}

function scaleUnitsTo6(units: bigint, decimals: number): bigint {
  if (decimals === 6) return units;
  if (decimals > 6) return units / 10n ** BigInt(decimals - 6);
  return units * 10n ** BigInt(6 - decimals);
}

function sumUsdEquivalent6(invoices: readonly DashboardInvoice[]): bigint {
  let total = 0n;
  for (const inv of invoices) {
    if (inv.targetTokenSymbol === "IDRX") continue;
    try {
      const raw = toBigIntUnits(inv.totalAmountUnits);
      total += scaleUnitsTo6(raw, inv.targetTokenDecimals);
    } catch {
      // Skip malformed unit strings safely.
    }
  }
  return total;
}

function formatStatusLabel(status: InvoiceStatus): string {
  switch (status) {
    case "COMPLETED":
      return "Settled";
    case "IN_PROGRESS":
      return "In Progress";
    case "AWAITING_PAYMENT":
      return "Awaiting Payment";
    case "EXPIRED":
      return "Expired";
    case "CANCELLED":
      return "Cancelled";
    case "DRAFT":
      return "Draft";
  }
}

function getStatusBadgeClass(status: InvoiceStatus): string {
  switch (status) {
    case "COMPLETED":
      return "border-[var(--hira-accent-border)] bg-[var(--hira-status-paid-bg)] text-[var(--hira-status-paid-fg)]";
    case "IN_PROGRESS":
    case "AWAITING_PAYMENT":
      return "border-[#FDE68A] bg-[var(--hira-status-pending-bg)] text-[var(--hira-status-pending-fg)]";
    case "EXPIRED":
    case "CANCELLED":
      return "border-[#FECACA] bg-[var(--hira-status-error-bg)] text-[var(--hira-status-error-fg)]";
    case "DRAFT":
      return "border-[var(--hira-border)] bg-[var(--hira-status-locked-bg)] text-[var(--hira-status-locked-fg)]";
  }
}

export default function DashboardPage() {
  const { user, activeMode, getAccessToken } = useWorkspace();

  const [createdInvoices, setCreatedInvoices] = useState<DashboardInvoice[]>([]);
  const [payables, setPayables] = useState<DashboardInvoice[]>([]);
  const [invoiceStats, setInvoiceStats] = useState<InvoiceStats | null>(null);
  const [opportunities, setOpportunities] = useState<DashboardOpportunity[]>([]);
  const [myOpportunities, setMyOpportunities] = useState<DashboardOpportunity[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);

  const loadDashboardData = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        setError("Session expired. Please sign in again.");
        return;
      }

      const authHeaders = { Authorization: `Bearer ${token}` };

      const [invRes, oppRes, myOppRes] = await Promise.all([
        fetch("/api/invoices", {
          headers: authHeaders,
          cache: "no-store",
        }),
        fetch("/api/opportunities?limit=4", {
          cache: "no-store",
        }),
        fetch("/api/opportunities?mine=true&limit=4", {
          headers: authHeaders,
          cache: "no-store",
        }),
      ]);

      if (invRes.ok) {
        const invData = (await invRes.json()) as {
          created?: DashboardInvoice[];
          payables?: DashboardInvoice[];
          stats?: InvoiceStats;
        };
        setCreatedInvoices(invData.created ?? []);
        setPayables(invData.payables ?? []);
        setInvoiceStats(invData.stats ?? null);
      } else if (invRes.status !== 404) {
        const errBody = (await invRes.json().catch(() => ({}))) as { error?: string };
        setError(errBody.error ?? "Could not load invoices right now.");
      }

      if (oppRes.ok) {
        const oppData = (await oppRes.json()) as {
          opportunities?: DashboardOpportunity[];
        };
        setOpportunities((oppData.opportunities ?? []).slice(0, 4));
      }

      if (myOppRes.ok) {
        const myOppData = (await myOppRes.json()) as {
          opportunities?: DashboardOpportunity[];
        };
        setMyOpportunities((myOppData.opportunities ?? []).slice(0, 4));
      }
    } catch {
      setError("Network error while loading workspace activity.");
    } finally {
      setLoading(false);
    }
  }, [getAccessToken]);

  useEffect(() => {
    void loadDashboardData();
  }, [loadDashboardData]);

  async function handleCopyPayLink(slug: string) {
    try {
      const url = `${window.location.origin}/pay/${slug}`;
      await navigator.clipboard.writeText(url);
      setCopiedSlug(slug);
      setTimeout(() => {
        setCopiedSlug((prev) => (prev === slug ? null : prev));
      }, 1800);
    } catch {
      // Clipboard unavailable.
    }
  }

  const talentMetrics = useMemo(() => {
    const settled = createdInvoices.filter((i) => i.status === "COMPLETED");
    const pending = createdInvoices.filter(
      (i) => i.status === "AWAITING_PAYMENT" || i.status === "IN_PROGRESS"
    );

    let settledUsd6 = sumUsdEquivalent6(settled);
    let pendingUsd6 = sumUsdEquivalent6(pending);
    let activeCount = pending.length;

    if (invoiceStats) {
      try {
        settledUsd6 = toBigIntUnits(invoiceStats.totalSettledUnits);
        pendingUsd6 = toBigIntUnits(invoiceStats.pendingUnits);
        activeCount = invoiceStats.activeCount;
      } catch {
        // Fall back to client BigInt sum if malformed.
      }
    }

    return {
      settledUsd6,
      pendingUsd6,
      activeCount,
      settledList: settled.slice(0, 3),
      activeList: pending.slice(0, 3),
    };
  }, [createdInvoices, invoiceStats]);

  const companyMetrics = useMemo(() => {
    const nowMs = Date.now();
    const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
    const recentSettled = payables.filter((i) => {
      if (i.status !== "COMPLETED") return false;
      const createdMs = new Date(i.createdAt).getTime();
      return Number.isFinite(createdMs) && nowMs - createdMs <= thirtyDaysMs;
    });
    const pending = payables.filter(
      (i) => i.status === "AWAITING_PAYMENT" || i.status === "IN_PROGRESS"
    );
    const activeBridging = payables.filter((i) => i.status === "IN_PROGRESS").length;
    return {
      disbursed30dUsd6: sumUsdEquivalent6(recentSettled),
      pendingUsd6: sumUsdEquivalent6(pending),
      activeBridging,
      pendingList: pending.slice(0, 4),
      settledList: payables.filter((i) => i.status === "COMPLETED").slice(0, 3),
    };
  }, [payables]);

  const payoutChain = user.defaultPayoutChainId
    ? getChainConfig(user.defaultPayoutChainId)
    : undefined;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--hira-ink)] sm:text-3xl">
            {activeMode === "COMPANY"
              ? "Company Overview"
              : `Welcome, ${user.displayName ?? "Talent"}`}
          </h1>
          <p className="mt-1 text-sm text-[var(--hira-ink-secondary)]">
            {activeMode === "COMPANY"
              ? "Publish global bounties or contracts, settle payables, and download receipts."
              : payoutChain && user.defaultPayoutToken
                ? `Default payout: ${user.defaultPayoutToken} on ${payoutChain.name}`
                : "Track active payment links, sequential milestones, and global remote work."}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {activeMode === "COMPANY" ? (
            <>
              <Link
                href="/send"
                className="inline-flex min-h-11 items-center gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-4 py-2 text-sm font-medium text-[var(--hira-ink)] hover:bg-[var(--hira-subtle)]"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                Direct Send
              </Link>
              <Link
                href="/opportunities/new"
                className="inline-flex min-h-11 items-center gap-2 rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-4 py-2 text-sm font-medium text-[var(--hira-cta-text)] hover:bg-[var(--hira-cta-hover)]"
              >
                <FilePlus2 className="h-4 w-4" aria-hidden="true" />
                Post Role
              </Link>
            </>
          ) : (
            <Link
              href="/invoices/new"
              className="inline-flex min-h-11 items-center gap-2 rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-4 py-2 text-sm font-medium text-[var(--hira-cta-text)] hover:bg-[var(--hira-cta-hover)]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Create Invoice
            </Link>
          )}
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--hira-radius-card)] border border-[#FECACA] bg-[var(--hira-status-error-bg)] px-4 py-3 text-sm text-[var(--hira-status-error-fg)]"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadDashboardData()}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </Button>
        </div>
      ) : null}

      {activeMode === "TALENT" ? (
        <div className="grid grid-cols-12 gap-4">
          {/* Card 1: 6 cols - Total Settled + Pending */}
          <section className="col-span-12 rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 lg:col-span-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-semibold text-[var(--hira-ink)]">
                  Earnings Summary
                </h2>
                <p className="mt-0.5 text-xs text-[var(--hira-ink-muted)]">
                  Flat 0.3% settlement fee across 5 networks
                </p>
              </div>
              <Link
                href="/invoices"
                className="text-xs font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
              >
                All invoices
              </Link>
            </div>

            <div className="mt-6 grid grid-cols-2 gap-4">
              <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] p-4">
                <span className="block text-xs font-medium text-[var(--hira-status-paid-fg)]">
                  Total Settled
                </span>
                <span className="tabular-money mt-1.5 block text-2xl font-semibold text-[var(--hira-ink)] sm:text-3xl">
                  ${formatTokenAmount(talentMetrics.settledUsd6, 6, 2)}
                </span>
              </div>

              <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-4">
                <span className="block text-xs font-medium text-[var(--hira-ink-secondary)]">
                  Pending ({talentMetrics.activeCount})
                </span>
                <span className="tabular-money mt-1.5 block text-2xl font-semibold text-[var(--hira-ink)] sm:text-3xl">
                  ${formatTokenAmount(talentMetrics.pendingUsd6, 6, 2)}
                </span>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-3">
              <Link
                href="/invoices/new"
                className="inline-flex min-h-10 items-center gap-1.5 rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-3.5 py-2 text-xs font-medium text-[var(--hira-cta-text)] hover:bg-[var(--hira-cta-hover)]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Create Invoice
              </Link>
              <Link
                href="/transactions"
                className="inline-flex min-h-10 items-center gap-1.5 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3.5 py-2 text-xs font-medium text-[var(--hira-ink)] hover:bg-[var(--hira-subtle)]"
              >
                View Receipts
              </Link>
            </div>
          </section>

          {/* Card 2: 6 cols - Active Invoices & Sequential Milestones */}
          <section className="col-span-12 rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 lg:col-span-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-base font-semibold text-[var(--hira-ink)]">
                Active Invoices &amp; Milestones
              </h2>
              <Link
                href="/invoices"
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
              >
                Manage
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>

            {loading ? (
              <div className="mt-6 space-y-3">
                <div className="h-14 animate-pulse rounded-[var(--hira-radius-control)] bg-[var(--hira-subtle)]" />
                <div className="h-14 animate-pulse rounded-[var(--hira-radius-control)] bg-[var(--hira-subtle)]" />
              </div>
            ) : talentMetrics.activeList.length === 0 ? (
              <div className="mt-6 rounded-[var(--hira-radius-control)] border border-dashed border-[var(--hira-border)] bg-[var(--hira-canvas)] p-5 text-center">
                <p className="text-sm text-[var(--hira-ink-secondary)]">
                  No active invoices awaiting payment.
                </p>
                <Link
                  href="/invoices/new"
                  className="mt-3 inline-flex min-h-10 items-center gap-1.5 rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-3.5 py-2 text-xs font-medium text-[var(--hira-cta-text)] hover:bg-[var(--hira-cta-hover)]"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Create Payment Link
                </Link>
              </div>
            ) : (
              <ul className="mt-4 divide-y divide-[var(--hira-border)]">
                {talentMetrics.activeList.map((inv) => {
                  const chain = getChainConfig(inv.targetChainId);
                  const totalMilestones = inv.milestones?.length ?? 1;
                  const doneMilestones =
                    inv.milestones?.filter((m) => m.status === "COMPLETED").length ?? 0;

                  return (
                    <li
                      key={inv.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-0"
                    >
                      <div className="min-w-0 flex-1">
                        <Link
                          href={`/pay/${inv.slug}`}
                          className="block truncate text-sm font-medium text-[var(--hira-ink)] hover:underline"
                        >
                          {inv.title}
                        </Link>
                        <p className="mt-0.5 text-xs text-[var(--hira-ink-muted)]">
                          {inv.paymentType === "MILESTONE"
                            ? `Milestone ${Math.min(doneMilestones + 1, totalMilestones)} of ${totalMilestones}`
                            : "Full payment"}{" "}
                          · {chain?.shortName ?? `Chain ${inv.targetChainId}`}
                        </p>
                      </div>

                      <div className="flex items-center gap-2.5">
                        <span className="tabular-money text-sm font-semibold text-[var(--hira-ink)]">
                          {formatTokenAmount(
                            inv.totalAmountUnits,
                            inv.targetTokenDecimals,
                            2
                          )}{" "}
                          {inv.targetTokenSymbol}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopyPayLink(inv.slug)}
                          className="inline-flex min-h-9 items-center gap-1 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--hira-ink)] hover:bg-[var(--hira-subtle)] cursor-pointer"
                        >
                          {copiedSlug === inv.slug ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-[var(--hira-accent)]" aria-hidden="true" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              Copy Link
                            </>
                          )}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Card 3: 7 cols - Fresh Opportunities Preview */}
          <section className="col-span-12 rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 lg:col-span-7">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-base font-semibold text-[var(--hira-ink)]">
                Curated Global Opportunities
              </h2>
              <Link
                href="/opportunities"
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
              >
                Explore all
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>

            {loading ? (
              <div className="mt-5 space-y-3">
                <div className="h-16 animate-pulse rounded-[var(--hira-radius-control)] bg-[var(--hira-subtle)]" />
                <div className="h-16 animate-pulse rounded-[var(--hira-radius-control)] bg-[var(--hira-subtle)]" />
              </div>
            ) : opportunities.length === 0 ? (
              <div className="mt-5 rounded-[var(--hira-radius-control)] border border-dashed border-[var(--hira-border)] bg-[var(--hira-canvas)] p-5 text-center">
                <p className="text-sm text-[var(--hira-ink-secondary)]">
                  Opportunities feed is syncing. Browse the hub for updates.
                </p>
                <Link
                  href="/opportunities"
                  className="mt-3 inline-flex min-h-10 items-center gap-1.5 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3.5 py-2 text-xs font-medium text-[var(--hira-ink)] hover:bg-[var(--hira-subtle)]"
                >
                  Open Opportunities
                </Link>
              </div>
            ) : (
              <ul className="mt-4 divide-y divide-[var(--hira-border)]">
                {opportunities.map((opp) => {
                  const isNative = opp.origin === "NATIVE";
                  const href = isNative
                    ? `/opportunities/${opp.id}`
                    : opp.sourceUrl ?? `/opportunities/${opp.id}`;

                  return (
                    <li
                      key={opp.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-0"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-[var(--hira-radius-pill)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-2 py-0.5 text-[11px] font-medium text-[var(--hira-ink-secondary)]">
                            {opp.jobType}
                          </span>
                          {opp.fundsVerified ? (
                            <span className="inline-flex items-center gap-1 rounded-[var(--hira-radius-pill)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--hira-status-paid-fg)]">
                              <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                              Funds Verified
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-1 truncate text-sm font-medium text-[var(--hira-ink)]">
                          {opp.title}
                        </p>
                        <p className="text-xs text-[var(--hira-ink-muted)]">
                          {opp.companyName} · {opp.sourceName}
                        </p>
                      </div>

                      <div className="flex items-center gap-3">
                        {opp.compensationText ? (
                          <span className="tabular-money text-sm font-semibold text-[var(--hira-accent)]">
                            {opp.compensationText}
                          </span>
                        ) : null}
                        {isNative ? (
                          <Link
                            href={href}
                            className="inline-flex min-h-9 items-center gap-1 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3 py-1.5 text-xs font-medium text-[var(--hira-ink)] hover:bg-[var(--hira-subtle)]"
                          >
                            View
                          </Link>
                        ) : (
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-9 items-center gap-1 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3 py-1.5 text-xs font-medium text-[var(--hira-ink)] hover:bg-[var(--hira-subtle)]"
                          >
                            Apply
                            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </a>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Card 4: 5 cols - Recent Settlements, Telegram & Agent Status */}
          <section className="col-span-12 rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 lg:col-span-5">
            <h2 className="font-display text-base font-semibold text-[var(--hira-ink)]">
              Settlement &amp; Alert Pulse
            </h2>

            <div className="mt-4 space-y-2.5">
              <Link
                href="/settings?tab=telegram"
                className="flex items-center justify-between rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-3.5 py-2.5 text-xs hover:bg-[var(--hira-subtle)]"
              >
                <span className="flex items-center gap-2 font-medium text-[var(--hira-ink)]">
                  <span
                    className={cn(
                      "h-2 w-2 rounded-full",
                      user.telegramConnected
                        ? "bg-[var(--hira-accent)]"
                        : "bg-[#D4D4D8]"
                    )}
                    aria-hidden="true"
                  />
                  Telegram Alerts
                </span>
                <span className="text-[var(--hira-ink-secondary)]">
                  {user.telegramConnected ? "Connected" : "Set up"}
                </span>
              </Link>

              <Link
                href="/settings?tab=agent"
                className="flex items-center justify-between rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-3.5 py-2.5 text-xs hover:bg-[var(--hira-subtle)]"
              >
                <span className="flex items-center gap-2 font-medium text-[var(--hira-ink)]">
                  <Bot className="h-3.5 w-3.5 text-[var(--hira-ink-muted)]" aria-hidden="true" />
                  Connect Your AI Agent
                </span>
                <span className="text-[var(--hira-ink-secondary)]">SKILL.md</span>
              </Link>
            </div>

            <div className="mt-5 border-t border-[var(--hira-border)] pt-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-[var(--hira-ink-secondary)]">
                  Recent Settlements
                </h3>
                <Link
                  href="/transactions"
                  className="text-xs font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
                >
                  History
                </Link>
              </div>

              {talentMetrics.settledList.length === 0 ? (
                <p className="mt-3 text-xs text-[var(--hira-ink-muted)]">
                  Completed invoices will appear here with downloadable receipts.
                </p>
              ) : (
                <ul className="mt-3 space-y-2.5">
                  {talentMetrics.settledList.map((inv) => (
                    <li
                      key={inv.id}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="flex items-center gap-1.5 truncate text-[var(--hira-ink)]">
                        <CheckCircle2
                          className="h-3.5 w-3.5 shrink-0 text-[var(--hira-accent)]"
                          aria-hidden="true"
                        />
                        <span className="truncate">{inv.title}</span>
                      </span>
                      <span className="tabular-money shrink-0 font-semibold text-[var(--hira-ink)]">
                        {formatTokenAmount(
                          inv.totalAmountUnits,
                          inv.targetTokenDecimals,
                          2
                        )}{" "}
                        {inv.targetTokenSymbol}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>
      ) : (
        /* COMPANY MODE: 4 Adaptive Bento Cards */
        <div className="grid grid-cols-12 gap-4">
          {/* Card 1: 6 cols - Quick Direct Send Launcher + Post Bounty/Contract */}
          <section className="col-span-12 rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 lg:col-span-6">
            <h2 className="font-display text-base font-semibold text-[var(--hira-ink)]">
              Payout &amp; Hiring Launcher
            </h2>
            <p className="mt-1 text-sm text-[var(--hira-ink-secondary)]">
              Send cross-border contractor payouts or publish a verified bounty.
            </p>

            <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Link
                href="/send"
                className="flex min-h-12 items-center justify-between rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-4 py-3 text-sm font-medium text-[var(--hira-cta-text)] hover:bg-[var(--hira-cta-hover)]"
              >
                <span className="flex items-center gap-2">
                  <Send className="h-4 w-4" aria-hidden="true" />
                  Direct Send
                </span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>

              <Link
                href="/opportunities/new"
                className="flex min-h-12 items-center justify-between rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-4 py-3 text-sm font-medium text-[var(--hira-ink)] hover:bg-[var(--hira-subtle)]"
              >
                <span className="flex items-center gap-2">
                  <FilePlus2 className="h-4 w-4" aria-hidden="true" />
                  Post Bounty / Contract
                </span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>

            <p className="mt-4 text-xs text-[var(--hira-ink-muted)]">
              Non-custodial settlement directly from your wallet at a flat 0.3% fee.
            </p>
          </section>

          {/* Card 2: 6 cols - 30-Day Disbursed + Active Bridging */}
          <section className="col-span-12 rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 lg:col-span-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-base font-semibold text-[var(--hira-ink)]">
                30-Day Disbursements
              </h2>
              <span className="rounded-[var(--hira-radius-pill)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-2.5 py-0.5 text-xs font-medium text-[var(--hira-ink-secondary)]">
                <span className="tabular-money">{companyMetrics.activeBridging}</span> in progress
              </span>
            </div>

            <div className="mt-6 grid grid-cols-2 gap-4">
              <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] p-4">
                <span className="block text-xs font-medium text-[var(--hira-status-paid-fg)]">
                  Disbursed (30d)
                </span>
                <span className="tabular-money mt-1.5 block text-2xl font-semibold text-[var(--hira-ink)] sm:text-3xl">
                  ${formatTokenAmount(companyMetrics.disbursed30dUsd6, 6, 2)}
                </span>
              </div>

              <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-4">
                <span className="block text-xs font-medium text-[var(--hira-ink-secondary)]">
                  Pending Payables
                </span>
                <span className="tabular-money mt-1.5 block text-2xl font-semibold text-[var(--hira-ink)] sm:text-3xl">
                  ${formatTokenAmount(companyMetrics.pendingUsd6, 6, 2)}
                </span>
              </div>
            </div>
          </section>

          {/* Card 3: 7 cols - Pending Payables & Active Bounties */}
          <section className="col-span-12 rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 lg:col-span-7">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-base font-semibold text-[var(--hira-ink)]">
                Pending Payables &amp; Active Roles
              </h2>
              <Link
                href="/invoices?tab=payables"
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
              >
                All payables
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>

            {loading ? (
              <div className="mt-5 space-y-3">
                <div className="h-14 animate-pulse rounded-[var(--hira-radius-control)] bg-[var(--hira-subtle)]" />
                <div className="h-14 animate-pulse rounded-[var(--hira-radius-control)] bg-[var(--hira-subtle)]" />
              </div>
            ) : companyMetrics.pendingList.length === 0 &&
              myOpportunities.length === 0 ? (
              <div className="mt-5 rounded-[var(--hira-radius-control)] border border-dashed border-[var(--hira-border)] bg-[var(--hira-canvas)] p-5 text-center">
                <p className="text-sm text-[var(--hira-ink-secondary)]">
                  No open payables or posted roles yet.
                </p>
                <Link
                  href="/opportunities/new"
                  className="mt-3 inline-flex min-h-10 items-center gap-1.5 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3.5 py-2 text-xs font-medium text-[var(--hira-ink)] hover:bg-[var(--hira-subtle)]"
                >
                  Post a Bounty or Contract
                </Link>
              </div>
            ) : (
              <ul className="mt-4 divide-y divide-[var(--hira-border)]">
                {companyMetrics.pendingList.map((inv) => (
                  <li
                    key={inv.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-0"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-[var(--hira-ink)]">
                        {inv.title}
                      </p>
                      <span
                        className={cn(
                          "mt-1 inline-flex rounded-[var(--hira-radius-pill)] border px-2 py-0.5 text-[11px] font-medium",
                          getStatusBadgeClass(inv.status)
                        )}
                      >
                        {formatStatusLabel(inv.status)}
                      </span>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="tabular-money text-sm font-semibold text-[var(--hira-ink)]">
                        {formatTokenAmount(
                          inv.totalAmountUnits,
                          inv.targetTokenDecimals,
                          2
                        )}{" "}
                        {inv.targetTokenSymbol}
                      </span>
                      <Link
                        href={`/pay/${inv.slug}`}
                        className="inline-flex min-h-9 items-center gap-1 rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-3 py-1.5 text-xs font-medium text-[var(--hira-cta-text)] hover:bg-[var(--hira-cta-hover)]"
                      >
                        Review &amp; Pay
                      </Link>
                    </div>
                  </li>
                ))}
                {myOpportunities.map((opp) => (
                  <li
                    key={opp.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-0"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-[var(--hira-ink)]">
                        {opp.title}
                      </p>
                      <span className="mt-1 inline-flex items-center gap-1 rounded-[var(--hira-radius-pill)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-2 py-0.5 text-[11px] font-medium text-[var(--hira-ink-secondary)]">
                        {opp.jobType}
                      </span>
                    </div>

                    <div className="flex items-center gap-3">
                      {opp.compensationText ? (
                        <span className="tabular-money text-sm font-semibold text-[var(--hira-accent)]">
                          {opp.compensationText}
                        </span>
                      ) : null}
                      <Link
                        href={`/opportunities/${opp.id}`}
                        className="inline-flex min-h-9 items-center gap-1 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3 py-1.5 text-xs font-medium text-[var(--hira-ink)] hover:bg-[var(--hira-subtle)]"
                      >
                        Review
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Card 4: 5 cols - Latest Receipts & Unlocked Handovers */}
          <section className="col-span-12 rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 lg:col-span-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-base font-semibold text-[var(--hira-ink)]">
                Receipts &amp; Deliverables
              </h2>
              <Link
                href="/transactions"
                className="text-xs font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
              >
                All receipts
              </Link>
            </div>

            {companyMetrics.settledList.length === 0 ? (
              <p className="mt-4 text-sm text-[var(--hira-ink-muted)]">
                Settled payouts will appear here with unlocked deliverable links
                and PDF receipts.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-[var(--hira-border)]">
                {companyMetrics.settledList.map((inv) => (
                  <li
                    key={inv.id}
                    className="flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-0"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-[var(--hira-ink)]">
                        {inv.title}
                      </p>
                      <p className="tabular-money text-xs text-[var(--hira-ink-muted)]">
                        {formatTokenAmount(
                          inv.totalAmountUnits,
                          inv.targetTokenDecimals,
                          2
                        )}{" "}
                        {inv.targetTokenSymbol}
                      </p>
                    </div>
                    <Link
                      href={`/pay/${inv.slug}`}
                      className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-[var(--hira-radius-control)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] px-2.5 py-1.5 text-xs font-medium text-[var(--hira-status-paid-fg)]"
                    >
                      Unlocked
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
