"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowDownToLine,
  ArrowUpRight,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  FilePlus2,
  FileText,
  KeyRound,
  Loader2,
  Plus,
  Receipt,
  RefreshCw,
  Send,
  ShieldCheck,
  Wallet,
  X,
} from "lucide-react";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TokenIcon } from "@/components/ui/token-icon";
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
import { useIdrxRate } from "@/hooks/use-idrx-rate";
import { formatUsdApproxFromIdrxUnits } from "@/lib/fx-format";
import { formatTokenAmount, scaleTokenUnits, toBigIntUnits } from "@/lib/money";
import { formatShortWallet } from "@/lib/privy-wallet";
import { formatJobTypeLabel, getInvoiceStatusMeta } from "@/lib/status";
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
  totalSettledIdrxUnits?: string;
  pendingIdrxUnits?: string;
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

function sumIdrxUnits2(invoices: readonly DashboardInvoice[]): bigint {
  let total = 0n;
  for (const inv of invoices) {
    if (inv.targetTokenSymbol !== "IDRX") continue;
    try {
      total += scaleTokenUnits(
        inv.totalAmountUnits,
        inv.targetTokenDecimals,
        2,
        "floor"
      );
    } catch {
      // Skip malformed unit strings safely.
    }
  }
  return total;
}

function formatIdrxWhole(units2: bigint): string {
  const whole = units2 / 100n;
  return whole.toLocaleString("en-US");
}

function renderDualCurrencyMetric(
  usd6: bigint,
  idrx2: bigint,
  idrxPerUsd: number
) {
  const idrxFormatted = idrx2 > 0n ? `${formatIdrxWhole(idrx2)} IDRX` : null;
  const idrxUsdApprox =
    idrx2 > 0n ? formatUsdApproxFromIdrxUnits(idrx2, 2, idrxPerUsd) : null;

  if (usd6 === 0n && idrxFormatted) {
    return (
      <>
        <span className="tabular-money mt-1.5 block text-2xl font-semibold text-[var(--hira-ink)] sm:text-3xl">
          {idrxFormatted}
        </span>
        {idrxUsdApprox ? (
          <span className="tabular-money mt-1 block text-xs text-[var(--hira-ink-muted)]">
            ≈ {idrxUsdApprox} USD
          </span>
        ) : null}
      </>
    );
  }

  return (
    <>
      <span className="tabular-money mt-1.5 block text-2xl font-semibold text-[var(--hira-ink)] sm:text-3xl">
        ${formatTokenAmount(usd6, 6, 2)}
      </span>
      {idrxFormatted ? (
        <span className="tabular-money mt-1 block text-xs text-[var(--hira-ink-secondary)]">
          + {idrxFormatted}
          {idrxUsdApprox ? ` (≈ ${idrxUsdApprox})` : ""}
        </span>
      ) : null}
    </>
  );
}

export default function DashboardPage() {
  const {
    user,
    activeMode,
    getAccessToken,
    openDeposit,
    openTopUp,
    toppingUp,
    isEmbeddedWallet,
    exportPrivateKey,
    exportingKey,
    walletActionError,
    clearWalletActionError,
  } = useWorkspace();

  const [createdInvoices, setCreatedInvoices] = useState<DashboardInvoice[]>([]);
  const [payables, setPayables] = useState<DashboardInvoice[]>([]);
  const [invoiceStats, setInvoiceStats] = useState<InvoiceStats | null>(null);
  const [opportunities, setOpportunities] = useState<DashboardOpportunity[]>([]);
  const [myOpportunities, setMyOpportunities] = useState<DashboardOpportunity[]>([]);
  const [loading, setLoading] = useState(true);
  const [oppLoading, setOppLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const [copiedWallet, setCopiedWallet] = useState(false);

  const talentOppLoadedRef = useRef(false);
  const companyOppLoadedRef = useRef(false);

  const loadInvoices = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        setError("Session expired. Please sign in again.");
        return;
      }

      const invRes = await fetch("/api/invoices", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });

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
    } catch {
      setError("Network error while loading workspace activity.");
    } finally {
      setLoading(false);
    }
  }, [getAccessToken]);

  const loadModeOpportunities = useCallback(
    async (mode: "TALENT" | "COMPANY", force = false) => {
      if (mode === "TALENT" && talentOppLoadedRef.current && !force) return;
      if (mode === "COMPANY" && companyOppLoadedRef.current && !force) return;

      setOppLoading(true);
      try {
        if (mode === "TALENT") {
          const oppRes = await fetch("/api/opportunities?limit=4", {
            cache: "no-store",
          });
          if (oppRes.ok) {
            const oppData = (await oppRes.json()) as {
              opportunities?: DashboardOpportunity[];
            };
            setOpportunities((oppData.opportunities ?? []).slice(0, 4));
            talentOppLoadedRef.current = true;
          }
        } else {
          const token = await getAccessToken();
          if (!token) return;
          const myOppRes = await fetch("/api/opportunities?mine=true&limit=4", {
            headers: { Authorization: `Bearer ${token}` },
            cache: "no-store",
          });
          if (myOppRes.ok) {
            const myOppData = (await myOppRes.json()) as {
              opportunities?: DashboardOpportunity[];
            };
            setMyOpportunities((myOppData.opportunities ?? []).slice(0, 4));
            companyOppLoadedRef.current = true;
          }
        }
      } catch {
        // Non-fatal: invoices remain usable even if opportunities fail to load.
      } finally {
        setOppLoading(false);
      }
    },
    [getAccessToken]
  );

  const loadDashboardData = useCallback(async () => {
    await Promise.all([
      loadInvoices(),
      loadModeOpportunities(activeMode, true),
    ]);
  }, [activeMode, loadInvoices, loadModeOpportunities]);

  useEffect(() => {
    void loadInvoices();
  }, [loadInvoices]);

  useEffect(() => {
    void loadModeOpportunities(activeMode);
  }, [activeMode, loadModeOpportunities]);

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

  async function handleCopyAddress() {
    if (!user.walletAddress) return;
    try {
      await navigator.clipboard.writeText(user.walletAddress);
      setCopiedWallet(true);
      setTimeout(() => setCopiedWallet(false), 1800);
    } catch {
      // Clipboard unavailable.
    }
  }

  const talentMetrics = useMemo(() => {
    const userWalletLower = user.walletAddress?.toLowerCase() ?? "";
    const incomingCreated = createdInvoices.filter(
      (i) =>
        i.mode !== "DIRECT_SEND" &&
        (!userWalletLower || i.recipientAddress.toLowerCase() === userWalletLower)
    );
    const settled = incomingCreated.filter((i) => i.status === "COMPLETED");
    const pending = incomingCreated.filter(
      (i) => i.status === "AWAITING_PAYMENT" || i.status === "IN_PROGRESS"
    );

    let settledUsd6 = sumUsdEquivalent6(settled);
    let pendingUsd6 = sumUsdEquivalent6(pending);
    let settledIdrx2 = sumIdrxUnits2(settled);
    let pendingIdrx2 = sumIdrxUnits2(pending);
    let activeCount = pending.length;

    if (invoiceStats) {
      try {
        settledUsd6 = toBigIntUnits(invoiceStats.totalSettledUnits);
        pendingUsd6 = toBigIntUnits(invoiceStats.pendingUnits);
        if (invoiceStats.totalSettledIdrxUnits !== undefined) {
          settledIdrx2 = toBigIntUnits(invoiceStats.totalSettledIdrxUnits);
        }
        if (invoiceStats.pendingIdrxUnits !== undefined) {
          pendingIdrx2 = toBigIntUnits(invoiceStats.pendingIdrxUnits);
        }
        activeCount = invoiceStats.activeCount;
      } catch {
        // Fall back to client BigInt sum if malformed.
      }
    }

    return {
      settledUsd6,
      pendingUsd6,
      settledIdrx2,
      pendingIdrx2,
      activeCount,
      settledList: settled.slice(0, 3),
      activeList: pending.slice(0, 3),
    };
  }, [createdInvoices, invoiceStats, user.walletAddress]);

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
      disbursed30dIdrx2: sumIdrxUnits2(recentSettled),
      pendingUsd6: sumUsdEquivalent6(pending),
      pendingIdrx2: sumIdrxUnits2(pending),
      activeBridging,
      pendingList: pending.slice(0, 4),
      settledList: payables.filter((i) => i.status === "COMPLETED").slice(0, 3),
    };
  }, [payables]);

  const hasAnyIdrxTotals =
    talentMetrics.settledIdrx2 > 0n ||
    talentMetrics.pendingIdrx2 > 0n ||
    companyMetrics.disbursed30dIdrx2 > 0n ||
    companyMetrics.pendingIdrx2 > 0n;
  const { idrxPerUsd } = useIdrxRate(hasAnyIdrxTotals);

  const payoutChain = user.defaultPayoutChainId
    ? getChainConfig(user.defaultPayoutChainId)
    : undefined;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--hira-ink)] sm:text-3xl">
            {activeMode === "COMPANY"
              ? "Company overview"
              : user.displayName
                ? `Welcome, ${user.displayName}`
                : "Workspace overview"}
          </h1>
          <p className="mt-1 text-sm text-[var(--hira-ink-secondary)]">
            {activeMode === "COMPANY"
              ? "Publish global bounties or contracts, fund payouts, and download receipts."
              : "Manage your Hira Wallet, payment links, milestones, and active remote work."}
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => void loadDashboardData()}
          disabled={loading}
        >
          <RefreshCw
            className={cn("h-3.5 w-3.5", loading && "animate-spin")}
            aria-hidden="true"
          />
          Refresh
        </Button>
      </div>

      <section
        aria-label="Hira wallet actions"
        className="hira-vault hira-bento-item rounded-[var(--hira-radius-card)] border p-5 sm:p-6"
        style={{ "--stagger-index": 0 } as React.CSSProperties}
      >
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap items-center gap-3.5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--hira-radius-control)] border border-[var(--hira-vault-border)] bg-[var(--hira-vault-surface)] text-[var(--hira-promo-accent)]">
              <Wallet className="h-5 w-5" aria-hidden="true" />
            </span>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-display text-sm font-semibold text-[var(--hira-vault-fg)]">
                  Hira Wallet
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-[var(--hira-radius-pill)] border border-[var(--hira-vault-border)] bg-[var(--hira-vault-surface)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--hira-vault-fg)]">
                  <span
                    className="h-1.5 w-1.5 rounded-full bg-[var(--hira-promo-accent)]"
                    aria-hidden="true"
                  />
                  {isEmbeddedWallet ? "Built-in wallet" : "External wallet"}
                </span>
                {payoutChain && user.defaultPayoutToken ? (
                  <span className="inline-flex items-center gap-1.5 rounded-[var(--hira-radius-pill)] border border-[var(--hira-vault-border)] bg-[var(--hira-vault-surface)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--hira-vault-muted)]">
                    <TokenIcon symbol={user.defaultPayoutToken} size={14} />
                    {user.defaultPayoutToken} · {payoutChain.shortName}
                  </span>
                ) : null}
              </div>

              <div className="mt-1 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyAddress()}
                  disabled={!user.walletAddress}
                  className="inline-flex items-center gap-1.5 text-xs text-[var(--hira-vault-muted)] transition-colors hover:text-[var(--hira-vault-fg)]"
                >
                  <span className="tabular-money font-medium">
                    {formatShortWallet(user.walletAddress)}
                  </span>
                  {copiedWallet ? (
                    <Check
                      className="h-3.5 w-3.5 text-[var(--hira-promo-accent)]"
                      aria-hidden="true"
                    />
                  ) : (
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:flex xl:flex-wrap xl:items-center">
            <button
              type="button"
              onClick={() => openDeposit()}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[var(--hira-radius-control)] bg-[var(--hira-promo-cta-bg)] px-4 py-2 text-xs font-semibold text-[var(--hira-promo-cta-fg)] transition-[background-color,transform] duration-[var(--duration-quick)] ease-[var(--ease-smooth-out)] hover:bg-[var(--hira-promo-cta-hover)] active:scale-[0.985]"
            >
              <ArrowDownToLine className="h-4 w-4" aria-hidden="true" />
              Deposit
            </button>

            <button
              type="button"
              disabled={toppingUp}
              onClick={() => void openTopUp()}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-vault-border)] bg-[var(--hira-vault-surface)] px-3.5 py-2 text-xs font-medium text-[var(--hira-vault-fg)] transition-[border-color,transform] duration-[var(--duration-quick)] ease-[var(--ease-smooth-out)] hover:border-[var(--hira-promo-accent)] active:scale-[0.985] disabled:opacity-50"
            >
              {toppingUp ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <CreditCard className="h-4 w-4 text-[var(--hira-promo-accent)]" aria-hidden="true" />
              )}
              Top up
            </button>

            <Link
              href="/send"
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-vault-border)] bg-[var(--hira-vault-surface)] px-3.5 py-2 text-xs font-medium text-[var(--hira-vault-fg)] transition-[border-color,transform] duration-[var(--duration-quick)] ease-[var(--ease-smooth-out)] hover:border-[var(--hira-promo-accent)] active:scale-[0.985]"
            >
              <Wallet className="h-4 w-4" aria-hidden="true" />
              Manage assets
            </Link>

            {isEmbeddedWallet ? (
              <button
                type="button"
                disabled={exportingKey}
                onClick={() => void exportPrivateKey()}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-vault-border)] bg-[var(--hira-vault-surface)] px-3.5 py-2 text-xs font-medium text-[var(--hira-vault-fg)] transition-[border-color,transform] duration-[var(--duration-quick)] ease-[var(--ease-smooth-out)] hover:border-[var(--hira-promo-accent)] active:scale-[0.985] disabled:opacity-50"
              >
                {exportingKey ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <KeyRound className="h-4 w-4" aria-hidden="true" />
                )}
                Export key
              </button>
            ) : (
              <Link
                href="/settings?tab=wallet"
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-vault-border)] bg-[var(--hira-vault-surface)] px-3.5 py-2 text-xs font-medium text-[var(--hira-vault-fg)] transition-[border-color,transform] duration-[var(--duration-quick)] ease-[var(--ease-smooth-out)] hover:border-[var(--hira-promo-accent)] active:scale-[0.985]"
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                Wallet security
              </Link>
            )}

            <Link
              href={activeMode === "COMPANY" ? "/opportunities/new" : "/invoices/new"}
              className="col-span-2 inline-flex min-h-11 items-center justify-center gap-2 rounded-[var(--hira-radius-control)] bg-white px-4 py-2 text-xs font-semibold text-[#0B0D0E] transition-colors hover:bg-zinc-200 sm:col-span-2 xl:col-span-1"
            >
              {activeMode === "COMPANY" ? (
                <>
                  <FilePlus2 className="h-4 w-4" aria-hidden="true" />
                  Post opportunity
                </>
              ) : (
                <>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  New invoice
                </>
              )}
            </Link>
          </div>
        </div>

        {walletActionError ? (
          <div
            role="alert"
            className="mt-4 flex items-center justify-between gap-3 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] px-3.5 py-2.5 text-xs text-[var(--hira-status-error-fg)]"
          >
            <span className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              {walletActionError}
            </span>
            <button
              type="button"
              onClick={clearWalletActionError}
              aria-label="Dismiss wallet message"
              className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] hover:bg-black/5"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </section>

      {error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--hira-radius-card)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] px-4 py-3 text-sm text-[var(--hira-status-error-fg)]"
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
        <div className="grid grid-cols-12 gap-5">
          <section
            className="hira-card hira-bento-item col-span-12 flex flex-col justify-between rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 sm:p-6 xl:col-span-6"
            style={{ "--stagger-index": 1 } as React.CSSProperties}
          >
            <div>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-[var(--hira-ink)]">
                    Earnings summary
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--hira-ink-muted)]">
                    0% direct transfers · 0.3% swaps &amp; bridges across 5 networks
                  </p>
                </div>
                <Link
                  href="/invoices"
                  className="inline-flex min-h-11 items-center text-xs font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)] hover:underline"
                >
                  All invoices
                </Link>
              </div>

              <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] p-4">
                  <span className="block text-xs font-medium text-[var(--hira-status-paid-fg)]">
                    Total settled
                  </span>
                  {renderDualCurrencyMetric(
                    talentMetrics.settledUsd6,
                    talentMetrics.settledIdrx2,
                    idrxPerUsd
                  )}
                </div>

                <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-4">
                  <span className="block text-xs font-medium text-[var(--hira-ink-secondary)]">
                    Pending ({talentMetrics.activeCount})
                  </span>
                  {renderDualCurrencyMetric(
                    talentMetrics.pendingUsd6,
                    talentMetrics.pendingIdrx2,
                    idrxPerUsd
                  )}
                </div>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-[var(--hira-border)] pt-4">
              <Link
                href="/invoices/new"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-3.5 py-2 text-xs font-medium text-[var(--hira-cta-text)] hover:bg-[var(--hira-cta-hover)]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                New invoice
              </Link>
              <Link
                href="/transactions"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3.5 py-2 text-xs font-medium text-[var(--hira-ink)] hover:bg-[var(--hira-subtle)]"
              >
                View receipts
              </Link>
            </div>
          </section>

          <section
            className="hira-card hira-bento-item col-span-12 flex flex-col justify-between rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 sm:p-6 xl:col-span-6"
            style={{ "--stagger-index": 2 } as React.CSSProperties}
          >
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-base font-semibold text-[var(--hira-ink)]">
                Active invoices &amp; milestones
              </h2>
              <Link
                href="/invoices"
                className="inline-flex min-h-11 items-center text-xs font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)] hover:underline"
              >
                View all
              </Link>
            </div>

            <div className="mt-4 flex flex-1 flex-col justify-center">
              {loading ? (
                <div className="space-y-3">
                  <div className="h-14 animate-pulse rounded-[var(--hira-radius-control)] bg-[var(--hira-subtle)]" />
                  <div className="h-14 animate-pulse rounded-[var(--hira-radius-control)] bg-[var(--hira-subtle)]" />
                </div>
              ) : talentMetrics.activeList.length === 0 ? (
                <div className="flex flex-1 flex-col items-center justify-center rounded-[var(--hira-radius-control)] border border-dashed border-[var(--hira-border)] bg-[var(--hira-canvas)] p-6 text-center">
                  <p className="text-sm text-[var(--hira-ink-secondary)]">
                    No active invoices awaiting payment.
                  </p>
                  <Link
                    href="/invoices/new"
                    className="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-3.5 py-2 text-xs font-medium text-[var(--hira-cta-text)] hover:bg-[var(--hira-cta-hover)]"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    New invoice
                  </Link>
                </div>
              ) : (
                <ul className="divide-y divide-[var(--hira-border)]">
                  {talentMetrics.activeList.map((inv) => {
                    const chain = getChainConfig(inv.targetChainId);
                    const totalMilestones = inv.milestones?.length ?? 1;
                    const doneMilestones =
                      inv.milestones?.filter((m) => m.status === "COMPLETED").length ?? 0;

                    return (
                      <li
                        key={inv.id}
                        className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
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
                          <span className="tabular-money inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--hira-ink)]">
                            <TokenIcon symbol={inv.targetTokenSymbol} size={16} />
                            {formatTokenAmount(
                              inv.totalAmountUnits,
                              inv.targetTokenDecimals,
                              inv.targetTokenSymbol === "IDRX" ? 0 : 2
                            )}{" "}
                            {inv.targetTokenSymbol}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCopyPayLink(inv.slug)}
                            className="inline-flex min-h-11 items-center gap-1 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3 py-1.5 text-xs font-medium text-[var(--hira-ink)] hover:bg-[var(--hira-subtle)] cursor-pointer"
                          >
                            {copiedSlug === inv.slug ? (
                              <>
                                <Check
                                  className="h-3.5 w-3.5 text-[var(--hira-accent)]"
                                  aria-hidden="true"
                                />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                Copy link
                              </>
                            )}
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>

          <section
            className="hira-card hira-bento-item col-span-12 flex flex-col rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 sm:p-6 xl:col-span-7"
            style={{ "--stagger-index": 3 } as React.CSSProperties}
          >
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-base font-semibold text-[var(--hira-ink)]">
                Active opportunities
              </h2>
              <Link
                href="/opportunities"
                className="inline-flex min-h-11 items-center text-xs font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)] hover:underline"
              >
                Browse opportunities
              </Link>
            </div>

            {loading || oppLoading ? (
              <div className="mt-5 space-y-3">
                <div className="h-16 animate-pulse rounded-[var(--hira-radius-control)] bg-[var(--hira-subtle)]" />
                <div className="h-16 animate-pulse rounded-[var(--hira-radius-control)] bg-[var(--hira-subtle)]" />
              </div>
            ) : opportunities.length === 0 ? (
              <div className="mt-5 flex flex-1 flex-col items-center justify-center rounded-[var(--hira-radius-control)] border border-dashed border-[var(--hira-border)] bg-[var(--hira-canvas)] p-6 text-center">
                <p className="text-sm text-[var(--hira-ink-secondary)]">
                  No active opportunities match the feed right now. Browse all listings or check back later.
                </p>
                <Link
                  href="/opportunities"
                  className="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3.5 py-2 text-xs font-medium text-[var(--hira-ink)] hover:bg-[var(--hira-subtle)]"
                >
                  Browse opportunities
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
                            {formatJobTypeLabel(opp.jobType)}
                          </span>
                          {opp.fundsVerified ? (
                            <span className="inline-flex items-center gap-1 rounded-[var(--hira-radius-pill)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--hira-status-paid-fg)]">
                              <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                              Funds verified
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
                          <span className="tabular-money text-sm font-semibold text-[var(--hira-accent-text)]">
                            {opp.compensationText}
                          </span>
                        ) : null}
                        {isNative ? (
                          <Link
                            href={href}
                            className="inline-flex min-h-11 items-center gap-1 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--hira-ink)] hover:bg-[var(--hira-subtle)]"
                          >
                            View details
                          </Link>
                        ) : (
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-11 items-center gap-1 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--hira-ink)] hover:bg-[var(--hira-subtle)]"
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

          <section
            className="hira-card hira-bento-item col-span-12 flex flex-col justify-between rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 sm:p-6 xl:col-span-5"
            style={{ "--stagger-index": 4 } as React.CSSProperties}
          >
            <div>
              <h2 className="font-display text-base font-semibold text-[var(--hira-ink)]">
                Alerts &amp; security
              </h2>

              <div className="mt-4 space-y-2.5">
                <Link
                  href="/settings?tab=wallet"
                  className="flex min-h-11 items-center justify-between rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-3.5 py-2.5 text-xs hover:bg-[var(--hira-subtle)]"
                >
                  <span className="flex items-center gap-2 font-medium text-[var(--hira-ink)]">
                    <KeyRound
                      className="h-3.5 w-3.5 text-[var(--hira-accent)]"
                      aria-hidden="true"
                    />
                    {isEmbeddedWallet ? "Export private key" : "Wallet security"}
                  </span>
                  <span className="text-[var(--hira-ink-secondary)]">
                    {isEmbeddedWallet ? "Open" : "View settings"}
                  </span>
                </Link>

                <Link
                  href="/settings?tab=telegram"
                  className="flex min-h-11 items-center justify-between rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-3.5 py-2.5 text-xs hover:bg-[var(--hira-subtle)]"
                >
                  <span className="flex items-center gap-2 font-medium text-[var(--hira-ink)]">
                    <span
                      className={cn(
                        "h-2 w-2 rounded-full",
                        user.telegramConnected
                          ? "bg-[var(--hira-accent)]"
                          : "bg-[var(--hira-indicator-idle)]"
                      )}
                      aria-hidden="true"
                    />
                    Telegram alerts
                  </span>
                  <span className="text-[var(--hira-ink-secondary)]">
                    {user.telegramConnected ? "Connected" : "Set up"}
                  </span>
                </Link>

                <Link
                  href="/settings?tab=agent"
                  className="flex min-h-11 items-center justify-between rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-3.5 py-2.5 text-xs hover:bg-[var(--hira-subtle)]"
                >
                  <span className="flex items-center gap-2 font-medium text-[var(--hira-ink)]">
                    <Bot className="h-3.5 w-3.5 text-[var(--hira-ink-muted)]" aria-hidden="true" />
                    Connect AI agent
                  </span>
                  <span className="text-[var(--hira-ink-secondary)]">SKILL.md</span>
                </Link>
              </div>
            </div>

            <div className="mt-5 border-t border-[var(--hira-border)] pt-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-[var(--hira-ink-secondary)]">
                  Recent settlements
                </h3>
                <Link
                  href="/transactions"
                  className="inline-flex min-h-11 items-center text-xs font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)] hover:underline"
                >
                  History
                </Link>
              </div>

              {talentMetrics.settledList.length === 0 ? (
                <p className="mt-2 text-xs text-[var(--hira-ink-muted)]">
                  Completed invoices will appear here with downloadable receipts.
                </p>
              ) : (
                <ul className="mt-2.5 space-y-2.5">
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
                      <span className="tabular-money inline-flex shrink-0 items-center gap-1.5 font-semibold text-[var(--hira-ink)]">
                        <TokenIcon symbol={inv.targetTokenSymbol} size={15} />
                        {formatTokenAmount(
                          inv.totalAmountUnits,
                          inv.targetTokenDecimals,
                          inv.targetTokenSymbol === "IDRX" ? 0 : 2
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
        <div className="grid grid-cols-12 gap-5">
          <section
            className="hira-card hira-bento-item col-span-12 flex flex-col justify-between rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 sm:p-6 xl:col-span-6"
            style={{ "--stagger-index": 1 } as React.CSSProperties}
          >
            <div>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-semibold text-[var(--hira-ink)]">
                    30-day disbursements
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--hira-ink-muted)]">
                    Non-custodial payouts: 0% direct transfers · 0.3% swaps &amp; bridges
                  </p>
                </div>
                <span className="rounded-[var(--hira-radius-pill)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-2.5 py-0.5 text-xs font-medium text-[var(--hira-ink-secondary)]">
                  <span className="tabular-money">{companyMetrics.activeBridging}</span> in progress
                </span>
              </div>

              <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] p-4">
                  <span className="block text-xs font-medium text-[var(--hira-status-paid-fg)]">
                    Disbursed (30d)
                  </span>
                  {renderDualCurrencyMetric(
                    companyMetrics.disbursed30dUsd6,
                    companyMetrics.disbursed30dIdrx2,
                    idrxPerUsd
                  )}
                </div>

                <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-4">
                  <span className="block text-xs font-medium text-[var(--hira-ink-secondary)]">
                    Pending payables
                  </span>
                  {renderDualCurrencyMetric(
                    companyMetrics.pendingUsd6,
                    companyMetrics.pendingIdrx2,
                    idrxPerUsd
                  )}
                </div>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-[var(--hira-border)] pt-4">
              <Link
                href="/transactions"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3.5 py-2 text-xs font-medium text-[var(--hira-ink)] hover:bg-[var(--hira-subtle)]"
              >
                <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
                Audit trail &amp; PDF receipts
              </Link>
            </div>
          </section>

          <section
            className="hira-card hira-bento-item col-span-12 flex flex-col justify-between rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 sm:p-6 xl:col-span-6"
            style={{ "--stagger-index": 2 } as React.CSSProperties}
          >
            <div>
              <h2 className="font-display text-base font-semibold text-[var(--hira-ink)]">
                Payout &amp; hiring shortcuts
              </h2>
              <p className="mt-0.5 text-xs text-[var(--hira-ink-muted)]">
                Fund your wallet, pay contractors, or publish a verified role.
              </p>

              <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Link
                  href="/send"
                  className="flex min-h-12 items-center justify-center gap-2 rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-4 py-3 text-sm font-medium text-[var(--hira-cta-text)] hover:bg-[var(--hira-cta-hover)]"
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                  Manage assets
                </Link>

                <Link
                  href="/opportunities/new"
                  className="flex min-h-12 items-center justify-center gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-4 py-3 text-sm font-medium text-[var(--hira-ink)] hover:bg-[var(--hira-subtle)]"
                >
                  <FilePlus2 className="h-4 w-4" aria-hidden="true" />
                  Post opportunity
                </Link>

                <Link
                  href="/invoices?tab=payables"
                  className="flex min-h-12 items-center justify-center gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-4 py-3 text-sm font-medium text-[var(--hira-ink)] hover:bg-[var(--hira-subtle)]"
                >
                  <FileText className="h-4 w-4" aria-hidden="true" />
                  Open payables
                </Link>

                <button
                  type="button"
                  onClick={() => openDeposit()}
                  className="flex min-h-12 items-center justify-center gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-4 py-3 text-sm font-medium text-[var(--hira-ink)] hover:bg-[var(--hira-subtle)]"
                >
                  <ArrowDownToLine className="h-4 w-4" aria-hidden="true" />
                  Deposit funds
                </button>
              </div>
            </div>

            <p className="mt-5 border-t border-[var(--hira-border)] pt-4 text-xs text-[var(--hira-ink-muted)]">
              Direct non-custodial transfers settle straight to the recipient wallet with downloadable PDF receipts.
            </p>
          </section>

          <section
            className="hira-card hira-bento-item col-span-12 flex flex-col rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 sm:p-6 xl:col-span-7"
            style={{ "--stagger-index": 3 } as React.CSSProperties}
          >
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-base font-semibold text-[var(--hira-ink)]">
                Pending payables &amp; active roles
              </h2>
              <Link
                href="/invoices?tab=payables"
                className="inline-flex min-h-11 items-center text-xs font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)] hover:underline"
              >
                All payables
              </Link>
            </div>

            {loading || oppLoading ? (
              <div className="mt-5 space-y-3">
                <div className="h-14 animate-pulse rounded-[var(--hira-radius-control)] bg-[var(--hira-subtle)]" />
                <div className="h-14 animate-pulse rounded-[var(--hira-radius-control)] bg-[var(--hira-subtle)]" />
              </div>
            ) : companyMetrics.pendingList.length === 0 &&
              myOpportunities.length === 0 ? (
              <div className="mt-5 flex flex-1 flex-col items-center justify-center rounded-[var(--hira-radius-control)] border border-dashed border-[var(--hira-border)] bg-[var(--hira-canvas)] p-6 text-center">
                <p className="text-sm text-[var(--hira-ink-secondary)]">
                  No open payables or posted roles yet.
                </p>
                <Link
                  href="/opportunities/new"
                  className="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3.5 py-2 text-xs font-medium text-[var(--hira-ink)] hover:bg-[var(--hira-subtle)]"
                >
                  Post opportunity
                </Link>
              </div>
            ) : (
              <ul className="mt-4 divide-y divide-[var(--hira-border)]">
                {companyMetrics.pendingList.map((inv) => {
                  const badge = getInvoiceStatusMeta(inv.status);
                  return (
                    <li
                      key={inv.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-0"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-[var(--hira-ink)]">
                          {inv.title}
                        </p>
                        <StatusBadge tone={badge.tone} className="mt-1 px-2 text-[11px]">
                          {badge.label}
                        </StatusBadge>
                      </div>

                      <div className="flex items-center gap-3">
                        <span className="tabular-money inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--hira-ink)]">
                          <TokenIcon symbol={inv.targetTokenSymbol} size={16} />
                          {formatTokenAmount(
                            inv.totalAmountUnits,
                            inv.targetTokenDecimals,
                            inv.targetTokenSymbol === "IDRX" ? 0 : 2
                          )}{" "}
                          {inv.targetTokenSymbol}
                        </span>
                        <Link
                          href={`/pay/${inv.slug}`}
                          className="inline-flex min-h-11 items-center gap-1 rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-3.5 py-1.5 text-xs font-medium text-[var(--hira-cta-text)] hover:bg-[var(--hira-cta-hover)]"
                        >
                          Review &amp; pay
                        </Link>
                      </div>
                    </li>
                  );
                })}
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
                        {formatJobTypeLabel(opp.jobType)}
                      </span>
                    </div>

                    <div className="flex items-center gap-3">
                      {opp.compensationText ? (
                        <span className="tabular-money text-sm font-semibold text-[var(--hira-accent-text)]">
                          {opp.compensationText}
                        </span>
                      ) : null}
                      <Link
                        href={`/opportunities/${opp.id}`}
                        className="inline-flex min-h-11 items-center rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--hira-ink)] hover:bg-[var(--hira-subtle)]"
                      >
                        Review entries
                      </Link>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section
            className="hira-card hira-bento-item col-span-12 flex flex-col justify-between rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 sm:p-6 xl:col-span-5"
            style={{ "--stagger-index": 4 } as React.CSSProperties}
          >
            <div>
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-base font-semibold text-[var(--hira-ink)]">
                  Receipts &amp; deliverables
                </h2>
                <Link
                  href="/transactions"
                  className="inline-flex min-h-11 items-center text-xs font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)] hover:underline"
                >
                  All receipts
                </Link>
              </div>

              {companyMetrics.settledList.length === 0 ? (
                <p className="mt-3 text-sm text-[var(--hira-ink-muted)]">
                  Settled payouts will appear here with unlocked deliverable links
                  and PDF receipts.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-[var(--hira-border)]">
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
                        className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-[var(--hira-radius-control)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] px-3 py-1.5 text-xs font-medium text-[var(--hira-status-paid-fg)]"
                      >
                        View handover
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="mt-5 space-y-2 border-t border-[var(--hira-border)] pt-4">
              <Link
                href="/settings?tab=wallet"
                className="flex min-h-11 items-center justify-between rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-3.5 py-2 text-xs hover:bg-[var(--hira-subtle)]"
              >
                <span className="flex items-center gap-2 font-medium text-[var(--hira-ink)]">
                  <KeyRound
                    className="h-3.5 w-3.5 text-[var(--hira-accent)]"
                    aria-hidden="true"
                  />
                  {isEmbeddedWallet ? "Export private key" : "Wallet security"}
                </span>
                <span className="text-[var(--hira-ink-secondary)]">
                  {isEmbeddedWallet ? "Open" : "View settings"}
                </span>
              </Link>
              <Link
                href="/settings?tab=telegram"
                className="flex min-h-11 items-center justify-between rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-3.5 py-2 text-xs hover:bg-[var(--hira-subtle)]"
              >
                <span className="flex items-center gap-2 font-medium text-[var(--hira-ink)]">
                  <span
                    className={cn(
                      "h-2 w-2 rounded-full",
                      user.telegramConnected
                        ? "bg-[var(--hira-accent)]"
                        : "bg-[var(--hira-indicator-idle)]"
                    )}
                    aria-hidden="true"
                  />
                  Telegram Alerts
                </span>
                <span className="text-[var(--hira-ink-secondary)]">
                  {user.telegramConnected ? "Connected" : "Set up"}
                </span>
              </Link>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
