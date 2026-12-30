"use client";

import { useState } from "react";
import {
  Activity,
  Bot,
  ExternalLink,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Users,
} from "lucide-react";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { KpiCard } from "@/components/internal/internal-charts";
import { getExplorerTxUrl, isSupportedChainId } from "@/config/chains";
import type { OpportunityStatus, PaymentAttemptStatus } from "@/db/schema";
import type { OperationsMetricsPayload } from "@/lib/internal-metrics";
import { formatTokenAmount } from "@/lib/money";
import { formatShortWallet } from "@/lib/privy-wallet";
import { cn } from "@/lib/utils";

type OpsSubTab = "payments" | "opportunities" | "users";

function paymentTone(status: PaymentAttemptStatus) {
  switch (status) {
    case "COMPLETED":
      return "paid" as const;
    case "SUBMITTED":
    case "BRIDGING":
      return "pending" as const;
    case "FAILED":
      return "error" as const;
    case "REFUNDED":
      return "locked" as const;
  }
}

function oppTone(status: OpportunityStatus) {
  switch (status) {
    case "ACTIVE":
      return "paid" as const;
    case "CLOSED":
      return "pending" as const;
    case "ARCHIVED":
      return "locked" as const;
  }
}

export function OperationsPanel({
  data,
  canModerate,
  search,
  statusFilter,
  originFilter,
  onFilterChange,
  onModerateOpportunity,
}: {
  data: OperationsMetricsPayload;
  canModerate: boolean;
  search: string;
  statusFilter: string;
  originFilter: string;
  onFilterChange: (next: {
    search?: string;
    statusFilter?: string;
    originFilter?: string;
  }) => void;
  onModerateOpportunity: (
    opportunityId: string,
    status: OpportunityStatus,
    reason: string
  ) => Promise<void>;
}) {
  const [subTab, setSubTab] = useState<OpsSubTab>("payments");
  const [moderatingOpp, setModeratingOpp] = useState<
    OperationsMetricsPayload["opportunities"][number] | null
  >(null);
  const [nextStatus, setNextStatus] = useState<OpportunityStatus>("CLOSED");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  async function handleConfirmModeration(event: React.FormEvent) {
    event.preventDefault();
    if (!moderatingOpp) return;
    if (reason.trim().length < 3) {
      setFormError("Provide a short reason (at least 3 characters) for audit logs.");
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      await onModerateOpportunity(moderatingOpp.id, nextStatus, reason.trim());
      setModeratingOpp(null);
      setReason("");
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Failed to update opportunity status."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          accent
          label="Payment success rate"
          value={`${data.health.successRatePct}%`}
          sublabel={`${data.health.completedCount} completed · ${data.health.failedCount} failed · ${data.health.bridgingCount + data.health.submittedCount} in flight`}
          icon={Activity}
        />
        <KpiCard
          label="Unverified native listings"
          value={data.health.unverifiedNativeOpportunities.toLocaleString()}
          sublabel="Active native listings without proof-of-funds"
          icon={ShieldAlert}
        />
        <KpiCard
          label="AI agent API keys"
          value={data.health.activeAgentKeys.toLocaleString()}
          sublabel={`${data.health.revokedAgentKeys} revoked keys`}
          icon={Bot}
        />
        <KpiCard
          label="Telegram connected"
          value={data.health.telegramConnectedUsers.toLocaleString()}
          sublabel="Accounts receiving settlement alerts"
          icon={Users}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Operations sections"
          className="inline-flex rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-subtle)] p-1"
        >
          {(
            [
              ["payments", `Payments (${data.recentPayments.length})`],
              ["opportunities", `Opportunities (${data.opportunities.length})`],
              ["users", `Users (${data.users.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={subTab === id}
              onClick={() => setSubTab(id)}
              className={cn(
                "min-h-9 rounded-[6px] px-3 text-xs font-medium transition-colors",
                subTab === id
                  ? "bg-[var(--hira-surface)] text-[var(--hira-ink)] shadow-xs font-semibold"
                  : "text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {subTab !== "payments" ? (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[220px]">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--hira-ink-muted)]"
                aria-hidden="true"
              />
              <Input
                value={search}
                onChange={(e) => onFilterChange({ search: e.target.value })}
                placeholder={
                  subTab === "opportunities"
                    ? "Search title, company, source..."
                    : "Search name, email, wallet..."
                }
                className="min-h-10 pl-9 text-sm"
              />
            </div>

            {subTab === "opportunities" ? (
              <>
                <Select
                  aria-label="Filter by status"
                  value={statusFilter}
                  onChange={(e) =>
                    onFilterChange({ statusFilter: e.target.value })
                  }
                  className="min-h-10 w-auto text-xs"
                >
                  <option value="ALL">All statuses</option>
                  <option value="ACTIVE">Active</option>
                  <option value="CLOSED">Closed</option>
                  <option value="ARCHIVED">Archived</option>
                </Select>
                <Select
                  aria-label="Filter by origin"
                  value={originFilter}
                  onChange={(e) =>
                    onFilterChange({ originFilter: e.target.value })
                  }
                  className="min-h-10 w-auto text-xs"
                >
                  <option value="ALL">All origins</option>
                  <option value="NATIVE">Native</option>
                  <option value="EXTERNAL">External</option>
                </Select>
              </>
            ) : null}
          </div>
        ) : null}
      </div>

      {subTab === "payments" ? (
        <section className="hira-card overflow-hidden rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)]">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--hira-border)] bg-[var(--hira-canvas)] text-[11px] font-semibold tracking-wider text-[var(--hira-ink-muted)] uppercase">
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Invoice</th>
                  <th className="px-4 py-3">Route</th>
                  <th className="px-4 py-3">Amount / Fee</th>
                  <th className="px-4 py-3">Sender &amp; Tx</th>
                  <th className="px-4 py-3">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--hira-border)]">
                {data.recentPayments.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-4 py-8 text-center text-[var(--hira-ink-muted)]"
                    >
                      No payment attempts recorded in this timeframe.
                    </td>
                  </tr>
                ) : (
                  data.recentPayments.map((pa) => {
                    const formattedAmt = formatTokenAmount(
                      pa.amountDisplayUnits,
                      pa.amountDecimals,
                      pa.targetTokenSymbol === "IDRX" ? 0 : 2
                    );
                    const txUrl = isSupportedChainId(pa.sourceChainId)
                      ? getExplorerTxUrl(pa.sourceChainId, pa.sourceTxHash)
                      : null;
                    return (
                      <tr
                        key={pa.id}
                        className="hover:bg-[var(--hira-canvas)]/60"
                      >
                        <td className="px-4 py-3">
                          <StatusBadge tone={paymentTone(pa.status)}>
                            {pa.status}
                          </StatusBadge>
                          {pa.failureReason ? (
                            <p className="mt-1 max-w-[200px] truncate text-[11px] text-[var(--hira-danger-text)]">
                              {pa.failureReason}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-medium text-[var(--hira-ink)]">
                            {pa.invoiceTitle ?? "Unknown invoice"}
                          </p>
                          <p className="font-mono text-[11px] text-[var(--hira-ink-muted)]">
                            {pa.invoiceSlug ? `/pay/${pa.invoiceSlug}` : pa.id}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-[var(--hira-ink-secondary)]">
                          <span>{pa.sourceChainName}</span>
                          {pa.targetChainName ? (
                            <span> to {pa.targetChainName}</span>
                          ) : null}
                          {pa.lifiTool ? (
                            <p className="text-[11px] text-[var(--hira-ink-muted)]">
                              via {pa.lifiTool}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-4 py-3 tabular-money">
                          <p className="font-medium text-[var(--hira-ink)]">
                            {formattedAmt} {pa.targetTokenSymbol ?? ""}
                          </p>
                          <p className="text-[11px] text-[var(--hira-ink-muted)]">
                            {(pa.platformFeeBps / 100).toFixed(2)}% fee
                          </p>
                        </td>
                        <td className="px-4 py-3 font-mono text-[11px]">
                          <p className="text-[var(--hira-ink-secondary)]">
                            {formatShortWallet(pa.senderAddress)}
                          </p>
                          {txUrl ? (
                            <a
                              href={txUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-[var(--hira-accent-text)] hover:underline"
                            >
                              {pa.sourceTxHash.slice(0, 10)}...
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : (
                            <span>{pa.sourceTxHash.slice(0, 10)}...</span>
                          )}
                        </td>
                        <td className="px-4 py-3 tabular-money text-[var(--hira-ink-muted)]">
                          {new Date(pa.createdAt).toLocaleString()}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {subTab === "opportunities" ? (
        <section className="hira-card overflow-hidden rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)]">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--hira-border)] bg-[var(--hira-canvas)] text-[11px] font-semibold tracking-wider text-[var(--hira-ink-muted)] uppercase">
                  <th className="px-4 py-3">Listing</th>
                  <th className="px-4 py-3">Origin / Source</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Funds</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--hira-border)]">
                {data.opportunities.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-4 py-8 text-center text-[var(--hira-ink-muted)]"
                    >
                      No opportunities match your filter.
                    </td>
                  </tr>
                ) : (
                  data.opportunities.map((opp) => (
                    <tr
                      key={opp.id}
                      className="hover:bg-[var(--hira-canvas)]/60"
                    >
                      <td className="px-4 py-3">
                        <p className="max-w-[280px] truncate font-medium text-[var(--hira-ink)]">
                          {opp.title}
                        </p>
                        <p className="text-[11px] text-[var(--hira-ink-muted)]">
                          {opp.companyName}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge
                          tone={opp.origin === "NATIVE" ? "paid" : "neutral"}
                        >
                          {opp.origin}
                        </StatusBadge>
                        <p className="mt-1 text-[11px] text-[var(--hira-ink-muted)]">
                          {opp.sourceName}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-[var(--hira-ink-secondary)]">
                        {opp.jobType} · {opp.category}
                      </td>
                      <td className="px-4 py-3">
                        {opp.origin === "NATIVE" ? (
                          <StatusBadge
                            tone={opp.fundsVerified ? "paid" : "pending"}
                          >
                            {opp.fundsVerified ? "Verified" : "Unverified"}
                          </StatusBadge>
                        ) : (
                          <span className="text-[var(--hira-ink-muted)]">
                            External
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge tone={oppTone(opp.status)}>
                          {opp.status}
                        </StatusBadge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        {canModerate ? (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setModeratingOpp(opp);
                              setNextStatus(
                                opp.status === "ACTIVE" ? "CLOSED" : "ACTIVE"
                              );
                              setReason("");
                              setFormError(null);
                            }}
                          >
                            <SlidersHorizontal
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            Moderate
                          </Button>
                        ) : (
                          <span className="text-[var(--hira-ink-muted)]">
                            Read only
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {subTab === "users" ? (
        <section className="hira-card overflow-hidden rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)]">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--hira-border)] bg-[var(--hira-canvas)] text-[11px] font-semibold tracking-wider text-[var(--hira-ink-muted)] uppercase">
                  <th className="px-4 py-3">Account</th>
                  <th className="px-4 py-3">Wallet</th>
                  <th className="px-4 py-3">Mode</th>
                  <th className="px-4 py-3">Onboarding</th>
                  <th className="px-4 py-3">Telegram</th>
                  <th className="px-4 py-3">Joined</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--hira-border)]">
                {data.users.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-4 py-8 text-center text-[var(--hira-ink-muted)]"
                    >
                      No users match your search.
                    </td>
                  </tr>
                ) : (
                  data.users.map((u) => (
                    <tr key={u.id} className="hover:bg-[var(--hira-canvas)]/60">
                      <td className="px-4 py-3">
                        <p className="font-medium text-[var(--hira-ink)]">
                          {u.displayName || "Unnamed account"}
                        </p>
                        <p className="text-[11px] text-[var(--hira-ink-muted)]">
                          {u.email || "No email linked"}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-[var(--hira-ink-secondary)]">
                        {formatShortWallet(u.walletAddress)}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge tone="neutral">{u.defaultMode}</StatusBadge>
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge
                          tone={u.onboardingCompleted ? "paid" : "pending"}
                        >
                          {u.onboardingCompleted ? "Completed" : "Pending"}
                        </StatusBadge>
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge
                          tone={u.telegramConnected ? "paid" : "locked"}
                        >
                          {u.telegramConnected ? "Linked" : "Not linked"}
                        </StatusBadge>
                      </td>
                      <td className="px-4 py-3 tabular-money text-[var(--hira-ink-muted)]">
                        {new Date(u.createdAt).toLocaleDateString()}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <Dialog
        open={moderatingOpp !== null}
        onClose={() => setModeratingOpp(null)}
        ariaLabel="Moderate opportunity"
        className="w-full max-w-md p-6"
      >
        {moderatingOpp ? (
          <form onSubmit={handleConfirmModeration} className="space-y-4">
            <div>
              <h2 className="font-display text-base font-semibold text-[var(--hira-ink)]">
                Moderate opportunity
              </h2>
              <p className="mt-1 text-xs text-[var(--hira-ink-secondary)]">
                {moderatingOpp.title} ({moderatingOpp.companyName})
              </p>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="moderate-status"
                className="text-xs font-medium text-[var(--hira-ink)]"
              >
                New status
              </label>
              <Select
                id="moderate-status"
                value={nextStatus}
                onChange={(e) =>
                  setNextStatus(e.target.value as OpportunityStatus)
                }
              >
                <option value="ACTIVE">ACTIVE (Visible on board)</option>
                <option value="CLOSED">CLOSED (Hidden from new submissions)</option>
                <option value="ARCHIVED">ARCHIVED (Removed from public board)</option>
              </Select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="moderate-reason"
                className="text-xs font-medium text-[var(--hira-ink)]"
              >
                Audit reason
              </label>
              <Input
                id="moderate-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Spam listing, expired budget, duplicate post"
                required
              />
            </div>

            {formError ? (
              <p className="text-xs text-[var(--hira-danger-text)]">
                {formError}
              </p>
            ) : null}

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setModeratingOpp(null)}
                disabled={submitting}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={submitting}>
                {submitting ? "Saving..." : "Save & log audit"}
              </Button>
            </div>
          </form>
        ) : null}
      </Dialog>
    </div>
  );
}
