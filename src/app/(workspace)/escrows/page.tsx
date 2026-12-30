"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowUpRight,
  Clock,
  Gavel,
  Loader2,
  Lock,
  Plus,
  ShieldCheck,
} from "lucide-react";
import type { EscrowContractView } from "@/components/escrows/escrow-types";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { getEscrowChainConfig } from "@/config/chains";
import type { EscrowMilestoneStatus } from "@/db/schema";
import { formatCurrencyDisplay } from "@/lib/money";
import { formatShortWallet } from "@/lib/privy-wallet";
import { getEscrowStatusMeta, NON_CUSTODIAL_ESCROW_NOTE } from "@/lib/status";
import { cn } from "@/lib/utils";

interface EscrowListItem extends EscrowContractView {
  escrowUrl: string;
  milestones: Array<{
    id: string;
    milestoneIndex: number;
    title: string;
    amountUnits: string;
    status: EscrowMilestoneStatus;
    reviewDeadline: string | null;
    revisionCount: number;
  }>;
}

interface EscrowListResponse {
  asPayer: EscrowListItem[];
  asPayee: EscrowListItem[];
  asArbiter: EscrowListItem[];
  isArbiter: boolean;
  stats: {
    lockedUsdUnits: string;
    lockedIdrxUnits: string;
    releasedUsdUnits: string;
    releasedIdrxUnits: string;
    activeDisputeCount: number;
    inReviewCount: number;
  };
}

type EscrowTab = "payer" | "payee" | "arbiter";

export default function EscrowsPage() {
  const { activeMode, getAccessToken } = useWorkspace();
  const [data, setData] = useState<EscrowListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<EscrowTab>(
    activeMode === "COMPANY" ? "payer" : "payee"
  );

  useEffect(() => {
    setTab(activeMode === "COMPANY" ? "payer" : "payee");
  }, [activeMode]);

  const loadEscrows = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        setError("Sign in to view your escrow contracts.");
        return;
      }
      const res = await fetch("/api/escrows", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const json = (await res.json()) as EscrowListResponse & { error?: string };
      if (!res.ok) {
        throw new Error(json.error ?? "Failed to load escrow contracts.");
      }
      setData(json);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load escrow contracts."
      );
    } finally {
      setLoading(false);
    }
  }, [getAccessToken]);

  useEffect(() => {
    void loadEscrows();
  }, [loadEscrows]);

  const activeList =
    tab === "payer"
      ? (data?.asPayer ?? [])
      : tab === "payee"
        ? (data?.asPayee ?? [])
        : (data?.asArbiter ?? []);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--hira-ink)]">
            Milestone Escrows
          </h1>
          <p className="mt-1 text-sm text-[var(--hira-ink-secondary)]">
            {NON_CUSTODIAL_ESCROW_NOTE}
          </p>
        </div>
        <Link href="/escrows/new">
          <Button variant="primary">
            <Plus className="h-4 w-4" aria-hidden="true" />
            New escrow contract
          </Button>
        </Link>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="hira-card rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[var(--hira-ink-muted)]">
            <span>Locked in vault</span>
            <Lock className="h-4 w-4 text-[var(--hira-accent)]" aria-hidden="true" />
          </div>
          <p className="tabular-money mt-2 font-display text-2xl font-bold text-[var(--hira-ink)]">
            ${formatCurrencyDisplay(data?.stats.lockedUsdUnits ?? "0", 6, "USDC")}
          </p>
          {BigInt(data?.stats.lockedIdrxUnits ?? "0") > 0n ? (
            <p className="tabular-money mt-0.5 text-xs text-[var(--hira-ink-secondary)]">
              + {formatCurrencyDisplay(data?.stats.lockedIdrxUnits ?? "0", 2, "IDRX")} IDRX
            </p>
          ) : null}
        </div>

        <div className="hira-card rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[var(--hira-ink-muted)]">
            <span>Total released</span>
            <ShieldCheck className="h-4 w-4 text-[var(--hira-accent)]" aria-hidden="true" />
          </div>
          <p className="tabular-money mt-2 font-display text-2xl font-bold text-[var(--hira-ink)]">
            ${formatCurrencyDisplay(data?.stats.releasedUsdUnits ?? "0", 6, "USDC")}
          </p>
          {BigInt(data?.stats.releasedIdrxUnits ?? "0") > 0n ? (
            <p className="tabular-money mt-0.5 text-xs text-[var(--hira-ink-secondary)]">
              + {formatCurrencyDisplay(data?.stats.releasedIdrxUnits ?? "0", 2, "IDRX")} IDRX
            </p>
          ) : null}
        </div>

        <div className="hira-card rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[var(--hira-ink-muted)]">
            <span>Milestones in review</span>
            <Clock className="h-4 w-4 text-[var(--hira-ink-muted)]" aria-hidden="true" />
          </div>
          <p className="tabular-money mt-2 font-display text-2xl font-bold text-[var(--hira-ink)]">
            {data?.stats.inReviewCount ?? 0}
          </p>
          <p className="mt-0.5 text-xs text-[var(--hira-ink-muted)]">
            Auto-release timer active
          </p>
        </div>

        <div className="hira-card rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[var(--hira-ink-muted)]">
            <span>Active disputes</span>
            <Gavel className="h-4 w-4 text-[var(--hira-status-error-fg)]" aria-hidden="true" />
          </div>
          <p className="tabular-money mt-2 font-display text-2xl font-bold text-[var(--hira-ink)]">
            {data?.stats.activeDisputeCount ?? 0}
          </p>
          <p className="mt-0.5 text-xs text-[var(--hira-ink-muted)]">
            Tier 1 mutual &amp; Tier 2 arbiter
          </p>
        </div>
      </div>

      {/* Role Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--hira-border)] pb-3">
        {(
          [
            { id: "payer", label: `As Client (${data?.asPayer.length ?? 0})` },
            { id: "payee", label: `As Talent (${data?.asPayee.length ?? 0})` },
            ...(data?.isArbiter || (data?.asArbiter.length ?? 0) > 0
              ? [
                  {
                    id: "arbiter" as const,
                    label: `Arbiter Queue (${data?.asArbiter.length ?? 0})`,
                  },
                ]
              : []),
          ] as Array<{ id: EscrowTab; label: string }>
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={cn(
              "min-h-11 cursor-pointer rounded-[var(--hira-radius-control)] border px-4 text-xs font-semibold transition-colors",
              tab === item.id
                ? "border-[var(--hira-ink)] bg-[var(--hira-ink)] text-[var(--hira-surface)]"
                : "border-[var(--hira-border)] bg-[var(--hira-surface)] text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] p-4 text-xs text-[var(--hira-status-error-fg)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : null}

      {loading ? (
        <div className="flex items-center justify-center py-16 text-sm text-[var(--hira-ink-muted)]">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
          Loading escrow contracts...
        </div>
      ) : activeList.length === 0 ? (
        <div className="rounded-[var(--hira-radius-card)] border border-dashed border-[var(--hira-border)] bg-[var(--hira-surface)] p-10 text-center space-y-3">
          <ShieldCheck className="mx-auto h-8 w-8 text-[var(--hira-ink-muted)]" />
          <h2 className="font-display text-base font-semibold text-[var(--hira-ink)]">
            No escrow contracts in this view yet
          </h2>
          <p className="mx-auto max-w-md text-xs text-[var(--hira-ink-secondary)]">
            Create a milestone escrow contract directly or hire a candidate with
            Escrow Vault protection from an active contract opportunity.
          </p>
          <div className="pt-1">
            <Link href="/escrows/new">
              <Button variant="primary" size="sm">
                <Plus className="h-4 w-4" aria-hidden="true" />
                Create escrow contract
              </Button>
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {activeList.map((escrow) => {
            const meta = getEscrowStatusMeta(escrow.status);
            const chain = getEscrowChainConfig(escrow.chainId);
            const completedCount = escrow.milestones.filter(
              (m) =>
                m.status === "RELEASED" ||
                m.status === "SPLIT_SETTLED" ||
                m.status === "REFUNDED"
            ).length;

            return (
              <Link
                key={escrow.id}
                href={`/escrows/${escrow.id}`}
                className="hira-card block rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 transition-colors hover:border-[var(--hira-ink-muted)]"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display text-base font-bold text-[var(--hira-ink)]">
                        {escrow.title}
                      </h2>
                      <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
                      <span className="rounded-[var(--hira-radius-pill)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-2 py-0.5 text-[11px] font-medium text-[var(--hira-ink-secondary)]">
                        {chain?.shortName ?? `Chain ${escrow.chainId}`}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--hira-ink-secondary)]">
                      Client {formatShortWallet(escrow.payerAddress)} · Talent{" "}
                      {formatShortWallet(escrow.payeeAddress)} ·{" "}
                      {completedCount}/{escrow.milestones.length} milestones settled
                    </p>
                  </div>

                  <div className="text-right">
                    <p className="tabular-money font-display text-lg font-bold text-[var(--hira-ink)]">
                      {formatCurrencyDisplay(
                        escrow.totalAmountUnits,
                        escrow.tokenDecimals,
                        escrow.tokenSymbol
                      )}{" "}
                      {escrow.tokenSymbol}
                    </p>
                    <p className="tabular-money text-xs text-[var(--hira-ink-muted)]">
                      Funded:{" "}
                      {formatCurrencyDisplay(
                        escrow.fundedAmountUnits,
                        escrow.tokenDecimals,
                        escrow.tokenSymbol
                      )}{" "}
                      {escrow.tokenSymbol}
                    </p>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--hira-border)] pt-3 text-xs text-[var(--hira-ink-muted)]">
                  <span>
                    {escrow.fundingMode === "UPFRONT_FULL"
                      ? "Upfront full lock"
                      : "Sequential per-milestone lock"}{" "}
                    · Review window: {Math.round(escrow.reviewWindowSeconds / 86_400) || "<1"}d · Max revisions: {escrow.maxRevisions}
                  </span>
                  <span className="inline-flex items-center gap-1 font-semibold text-[var(--hira-ink)]">
                    Open console
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
