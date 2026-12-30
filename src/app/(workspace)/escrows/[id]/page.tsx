"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Unlock,
  Upload,
  X,
} from "lucide-react";
import {
  useAccount,
  usePublicClient,
  useSendTransaction,
  useSwitchChain,
} from "wagmi";
import { DisputeRoom } from "@/components/escrows/dispute-room";
import { EscrowFundDialog } from "@/components/escrows/escrow-fund-dialog";
import type {
  EscrowDetailResponse,
  EscrowMilestoneView,
} from "@/components/escrows/escrow-types";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useWorkspace } from "@/components/workspace/workspace-context";
import {
  getEscrowChainConfig,
  getExplorerAddressUrl,
  getExplorerTxUrl,
  type EscrowChainId,
} from "@/config/chains";
import type { EscrowDisputeReason } from "@/db/schema";
import {
  encodeApproveMilestoneCalldata,
  encodeCancelUnfundedEscrowCalldata,
  encodeCancelUnfundedMilestoneCalldata,
  encodeClaimAbandonedRefundCalldata,
  encodeClaimAutoReleaseCalldata,
} from "@/lib/escrow/calldata";
import { formatCurrencyDisplay } from "@/lib/money";
import { formatShortWallet } from "@/lib/privy-wallet";
import {
  getEscrowMilestoneStatusMeta,
  getEscrowStatusMeta,
} from "@/lib/status";
import { formatWalletError } from "@/lib/wallet-errors";

function formatCountdown(deadlineIso: string | null, nowMs: number): {
  elapsed: boolean;
  label: string;
} {
  if (!deadlineIso) return { elapsed: false, label: "" };
  const diff = new Date(deadlineIso).getTime() - nowMs;
  if (diff <= 0) {
    return { elapsed: true, label: "Review window elapsed: ready for Auto-Release" };
  }
  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86_400);
  const hours = Math.floor((totalSec % 86_400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  if (days > 0) return { elapsed: false, label: `Auto-releases in ${days}d ${hours}h` };
  if (hours > 0) return { elapsed: false, label: `Auto-releases in ${hours}h ${mins}m` };
  return { elapsed: false, label: `Auto-releases in ${mins}m` };
}

export default function EscrowDetailPage() {
  const params = useParams<{ id: string }>();
  const escrowId = params.id;
  const { getAccessToken } = useWorkspace();
  const { address, chainId: walletChainId } = useAccount();
  const { switchChainAsync } = useSwitchChain();
  const { sendTransactionAsync } = useSendTransaction();

  const [data, setData] = useState<EscrowDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionStatus, setActionStatus] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Dialog states
  const [fundTargets, setFundTargets] = useState<EscrowMilestoneView[]>([]);
  const [deliverTarget, setDeliverTarget] = useState<EscrowMilestoneView | null>(null);
  const [deliverSummary, setDeliverSummary] = useState("");
  const [deliverReviewUrl, setDeliverReviewUrl] = useState("");
  const [deliverFinalUrl, setDeliverFinalUrl] = useState("");

  const [revisionTarget, setRevisionTarget] = useState<EscrowMilestoneView | null>(null);
  const [revisionNotes, setRevisionNotes] = useState("");

  const [disputeTarget, setDisputeTarget] = useState<EscrowMilestoneView | null>(null);
  const [disputeCategory, setDisputeCategory] =
    useState<EscrowDisputeReason>("QUALITY_MISMATCH");
  const [disputeSummary, setDisputeSummary] = useState("");
  const [disputeEvidenceUrl, setDisputeEvidenceUrl] = useState("");

  const publicClient = usePublicClient({
    chainId: (data?.escrow.chainId ?? 8453) as EscrowChainId,
  });

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  const loadDetail = useCallback(
    async (options?: { reconcile?: boolean; silent?: boolean }) => {
      if (!escrowId) return;
      if (!options?.silent) setLoading(true);
      setError(null);
      try {
        const token = await getAccessToken();
        if (!token) {
          setError("Sign in to access this escrow contract.");
          return;
        }
        const query = options?.reconcile ? "?reconcile=true" : "";
        const res = await fetch(`/api/escrows/${escrowId}${query}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        const json = (await res.json()) as EscrowDetailResponse & { error?: string };
        if (!res.ok) {
          throw new Error(json.error ?? "Unable to load escrow contract.");
        }
        setData(json);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Unable to load escrow contract."
        );
      } finally {
        setLoading(false);
      }
    },
    [escrowId, getAccessToken]
  );

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const executeVaultTx = useCallback(
    async (
      label: string,
      tx: { to: string; data: `0x${string}`; chainId: number }
    ): Promise<boolean> => {
      setActionError(null);
      setActionStatus(label);
      try {
        if (walletChainId !== tx.chainId) {
          setActionStatus("Switching wallet network...");
          await switchChainAsync({ chainId: tx.chainId });
        }

        setActionStatus(label);
        const txHash = await sendTransactionAsync({
          to: tx.to as `0x${string}`,
          data: tx.data,
          value: 0n,
          chainId: tx.chainId,
        });

        if (publicClient) {
          setActionStatus("Waiting for block confirmation...");
          await publicClient.waitForTransactionReceipt({ hash: txHash });
        }

        setActionStatus("Syncing on-chain events...");
        const token = await getAccessToken();
        if (token) {
          const syncRes = await fetch(`/api/escrows/${escrowId}/sync-tx`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ txHash }),
          });
          if (!syncRes.ok) {
            const syncErr = (await syncRes.json().catch(() => ({}))) as {
              error?: string;
            };
            throw new Error(
              syncErr.error ?? "Transaction mined, but sync returned an error."
            );
          }
        }

        await loadDetail({ silent: true });
        return true;
      } catch (err) {
        setActionError(formatWalletError(err));
        return false;
      } finally {
        setActionStatus(null);
      }
    },
    [
      walletChainId,
      switchChainAsync,
      sendTransactionAsync,
      publicClient,
      getAccessToken,
      escrowId,
      loadDetail,
    ]
  );

  async function handleSubmitDeliverable(
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();
    if (!deliverTarget || !data) return;
    setActionError(null);
    setActionStatus("Encrypting & hashing deliverable...");
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await fetch(
        `/api/escrows/${data.escrow.id}/milestones/${deliverTarget.id}/deliverable`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            summary: deliverSummary.trim(),
            reviewUrl: deliverReviewUrl.trim() || null,
            finalHandoverUrl: deliverFinalUrl.trim() || null,
          }),
        }
      );
      const json = (await res.json()) as {
        error?: string;
        txRequest?: { to: string; data: `0x${string}`; chainId: number };
      };
      if (!res.ok || !json.txRequest) {
        setActionError(json.error ?? "Unable to prepare deliverable tx.");
        setActionStatus(null);
        return;
      }

      const ok = await executeVaultTx(
        "Recording deliverable hash on-chain...",
        json.txRequest
      );
      if (ok) {
        setDeliverTarget(null);
        setDeliverSummary("");
        setDeliverReviewUrl("");
        setDeliverFinalUrl("");
      }
    } catch {
      setActionError("Network error while preparing deliverable.");
      setActionStatus(null);
    }
  }

  async function handleRequestRevision(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!revisionTarget || !data) return;
    setActionError(null);
    setActionStatus("Recording revision feedback...");
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await fetch(
        `/api/escrows/${data.escrow.id}/milestones/${revisionTarget.id}/revision`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ notes: revisionNotes.trim() }),
        }
      );
      const json = (await res.json()) as {
        error?: string;
        txRequest?: { to: string; data: `0x${string}`; chainId: number };
      };
      if (!res.ok || !json.txRequest) {
        setActionError(json.error ?? "Unable to request revision.");
        setActionStatus(null);
        return;
      }
      const ok = await executeVaultTx(
        "Requesting revision on-chain...",
        json.txRequest
      );
      if (ok) {
        setRevisionTarget(null);
        setRevisionNotes("");
      }
    } catch {
      setActionError("Network error while preparing revision.");
      setActionStatus(null);
    }
  }

  async function handleOpenDispute(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!disputeTarget || !data) return;
    setActionError(null);
    setActionStatus("Preparing dispute on-chain...");
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await fetch(`/api/escrows/${data.escrow.id}/disputes`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          milestoneId: disputeTarget.id,
          reasonCategory: disputeCategory,
          reasonSummary: disputeSummary.trim(),
          evidenceUrl: disputeEvidenceUrl.trim() || null,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        txRequest?: { to: string; data: `0x${string}`; chainId: number };
      };
      if (!res.ok || !json.txRequest) {
        setActionError(json.error ?? "Unable to open dispute.");
        setActionStatus(null);
        return;
      }
      const ok = await executeVaultTx(
        "Freezing milestone funds in dispute...",
        json.txRequest
      );
      if (ok) {
        setDisputeTarget(null);
        setDisputeSummary("");
        setDisputeEvidenceUrl("");
      }
    } catch {
      setActionError("Network error while opening dispute.");
      setActionStatus(null);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-sm text-[var(--hira-ink-muted)]">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
        Loading escrow command center...
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="space-y-4">
        <Link
          href="/escrows"
          className="inline-flex min-h-11 items-center gap-1.5 text-xs font-medium text-[var(--hira-ink-secondary)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to escrows
        </Link>
        <div
          role="alert"
          className="rounded-[var(--hira-radius-card)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] p-4 text-sm text-[var(--hira-status-error-fg)]"
        >
          {error ?? "Escrow contract not found."}
        </div>
      </div>
    );
  }

  const { escrow, viewerRole, milestones, disputes, evidence, vaultAddress, onchainCreateTx } = data;
  const escrowStatusMeta = getEscrowStatusMeta(escrow.status);
  const chain = getEscrowChainConfig(escrow.chainId);
  const onchainId = escrow.onchainEscrowId as `0x${string}` | null;
  const unfundedMilestones = milestones.filter((m) => m.status === "UNFUNDED");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/escrows"
          className="inline-flex min-h-11 items-center gap-1.5 text-xs font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to escrows
        </Link>

        <div className="flex items-center gap-2">
          <span className="rounded-[var(--hira-radius-pill)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3 py-1 text-xs font-semibold text-[var(--hira-ink)]">
            Role: {viewerRole}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={actionStatus !== null}
            onClick={() => void loadDetail({ reconcile: true, silent: true })}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Sync chain state
          </Button>
        </div>
      </div>

      {/* Header Summary Card */}
      <div className="hira-card rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-xl font-bold text-[var(--hira-ink)] sm:text-2xl">
                {escrow.title}
              </h1>
              <StatusBadge tone={escrowStatusMeta.tone}>
                {escrowStatusMeta.label}
              </StatusBadge>
            </div>
            {escrow.description ? (
              <p className="max-w-2xl text-xs leading-relaxed text-[var(--hira-ink-secondary)]">
                {escrow.description}
              </p>
            ) : null}
          </div>

          <div className="text-right">
            <p className="text-xs text-[var(--hira-ink-muted)]">Total contract value</p>
            <p className="tabular-money font-display text-2xl font-bold text-[var(--hira-ink)]">
              {formatCurrencyDisplay(
                escrow.totalAmountUnits,
                escrow.tokenDecimals,
                escrow.tokenSymbol
              )}{" "}
              {escrow.tokenSymbol}
            </p>
            <p className="tabular-money text-xs text-[var(--hira-ink-secondary)]">
              Funded:{" "}
              {formatCurrencyDisplay(
                escrow.fundedAmountUnits,
                escrow.tokenDecimals,
                escrow.tokenSymbol
              )}{" "}
              · Released:{" "}
              {formatCurrencyDisplay(
                escrow.releasedAmountUnits,
                escrow.tokenDecimals,
                escrow.tokenSymbol
              )}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 border-t border-[var(--hira-border)] pt-4 text-xs sm:grid-cols-4">
          <div>
            <span className="text-[var(--hira-ink-muted)]">Client</span>
            <p className="tabular-money mt-0.5 font-semibold text-[var(--hira-ink)]">
              {formatShortWallet(escrow.payerAddress)}
            </p>
          </div>
          <div>
            <span className="text-[var(--hira-ink-muted)]">Talent</span>
            <p className="tabular-money mt-0.5 font-semibold text-[var(--hira-ink)]">
              {formatShortWallet(escrow.payeeAddress)}
            </p>
          </div>
          <div>
            <span className="text-[var(--hira-ink-muted)]">Vault &amp; Network</span>
            <p className="mt-0.5 font-semibold text-[var(--hira-ink)]">
              {chain?.name ?? `Chain ${escrow.chainId}`}{" "}
              {vaultAddress ? (
                <a
                  href={getExplorerAddressUrl(
                    escrow.chainId as EscrowChainId,
                    vaultAddress
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-0.5 font-normal text-[var(--hira-accent-text)] hover:underline"
                >
                  ({formatShortWallet(vaultAddress)}
                  <ExternalLink className="h-3 w-3" />)
                </a>
              ) : null}
            </p>
          </div>
          <div>
            <span className="text-[var(--hira-ink-muted)]">Rules &amp; Fees</span>
            <p className="mt-0.5 font-medium text-[var(--hira-ink)]">
              {(escrow.platformFeeBps / 100).toFixed(1)}% release ·{" "}
              {escrow.maxRevisions} revisions ·{" "}
              {(escrow.arbiterFeeBps / 100).toFixed(1)}% Tier-2 arbiter
            </p>
          </div>
        </div>

        {/* Lifecycle Primary Action Banner */}
        {escrow.status === "AWAITING_DEPLOYMENT" ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--hira-radius-control)] border border-[var(--hira-accent)]/30 bg-[var(--hira-accent)]/5 p-4">
            <div className="text-xs text-[var(--hira-ink)]">
              <strong>Step 1: Register escrow on-chain.</strong>{" "}
              {viewerRole === "PAYER"
                ? "Sign createEscrow() to lock contract terms, fee caps, and arbiter address immutably on-chain."
                : "Waiting for the client to register this escrow contract on-chain."}
            </div>
            {viewerRole === "PAYER" && onchainCreateTx ? (
              <Button
                variant="primary"
                size="sm"
                disabled={actionStatus !== null}
                onClick={() =>
                  void executeVaultTx(
                    "Registering escrow contract on-chain...",
                    onchainCreateTx
                  )
                }
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                Deploy escrow on-chain
              </Button>
            ) : !vaultAddress ? (
              <span className="text-xs font-medium text-[var(--hira-status-error-fg)]">
                Vault address not configured for {chain?.shortName}.
              </span>
            ) : null}
          </div>
        ) : null}

        {escrow.status === "CREATED" && viewerRole === "PAYER" ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-4">
            <div className="text-xs text-[var(--hira-ink)]">
              <strong>Step 2: Lock funds into vault.</strong>{" "}
              {escrow.fundingMode === "UPFRONT_FULL"
                ? "Upfront full mode requires locking all milestones together."
                : "Fund Milestone 1 now or lock all milestones upfront from any supported chain."}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {vaultAddress && onchainId ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={actionStatus !== null}
                  onClick={() =>
                    void executeVaultTx("Cancelling unfunded escrow...", {
                      to: vaultAddress,
                      data: encodeCancelUnfundedEscrowCalldata(onchainId),
                      chainId: escrow.chainId,
                    })
                  }
                >
                  Cancel escrow
                </Button>
              ) : null}
              <Button
                variant="primary"
                size="sm"
                disabled={actionStatus !== null || unfundedMilestones.length === 0}
                onClick={() => setFundTargets(unfundedMilestones)}
              >
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                Fund all milestones
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      {actionStatus ? (
        <div className="flex items-center gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-3 text-xs font-medium text-[var(--hira-ink)]">
          <Loader2 className="h-4 w-4 animate-spin text-[var(--hira-accent)]" />
          <span>{actionStatus}</span>
        </div>
      ) : null}

      {actionError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] p-3 text-xs text-[var(--hira-status-error-fg)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      ) : null}

      {/* Milestones List */}
      <div className="space-y-4">
        <h2 className="font-display text-base font-bold text-[var(--hira-ink)]">
          Milestones ({milestones.length})
        </h2>

        {milestones.map((ms) => {
          const msMeta = getEscrowMilestoneStatusMeta(ms.status);
          const countdown = formatCountdown(ms.reviewDeadline, nowMs);
          const dispute = disputes.find((d) => d.milestoneId === ms.id) ?? null;

          const canFundSingle =
            viewerRole === "PAYER" &&
            (escrow.status === "CREATED" || escrow.status === "ACTIVE") &&
            ms.status === "UNFUNDED" &&
            escrow.fundingMode === "SEQUENTIAL_PER_MILESTONE";

          const canDeliver =
            viewerRole === "PAYEE" &&
            escrow.status === "ACTIVE" &&
            (ms.status === "FUNDED" || ms.status === "REVISION_REQUESTED");

          const canApprove =
            viewerRole === "PAYER" &&
            (ms.status === "FUNDED" ||
              ms.status === "DELIVERED" ||
              ms.status === "REVISION_REQUESTED");

          const canRequestRevision =
            viewerRole === "PAYER" &&
            ms.status === "DELIVERED" &&
            !countdown.elapsed &&
            ms.revisionCount < escrow.maxRevisions;

          const canAutoRelease = ms.status === "DELIVERED" && countdown.elapsed;

          const canDispute =
            (viewerRole === "PAYER" || viewerRole === "PAYEE") &&
            (ms.status === "FUNDED" ||
              ms.status === "DELIVERED" ||
              ms.status === "REVISION_REQUESTED");

          const canCancelUnfundedMs =
            (viewerRole === "PAYER" || viewerRole === "PAYEE") &&
            escrow.status === "ACTIVE" &&
            ms.status === "UNFUNDED";

          const canClaimAbandoned =
            viewerRole === "PAYER" &&
            ms.status === "FUNDED" &&
            Boolean(ms.dueAt) &&
            nowMs >= new Date(ms.dueAt!).getTime() + 7 * 86_400_000;

          return (
            <div
              key={ms.id}
              className="hira-card rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="tabular-money text-xs font-semibold text-[var(--hira-ink-muted)]">
                      #{ms.milestoneIndex + 1}
                    </span>
                    <h3 className="font-display text-base font-bold text-[var(--hira-ink)]">
                      {ms.title}
                    </h3>
                    <StatusBadge tone={msMeta.tone}>{msMeta.label}</StatusBadge>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--hira-ink-muted)]">
                    <span>
                      Revisions used: {ms.revisionCount}/{escrow.maxRevisions}
                    </span>
                    {ms.releaseTxHash ? (
                      <a
                        href={getExplorerTxUrl(
                          escrow.chainId as EscrowChainId,
                          ms.releaseTxHash
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[var(--hira-accent-text)] hover:underline"
                      >
                        Settlement tx <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : null}
                  </div>
                </div>

                <p className="tabular-money font-display text-lg font-bold text-[var(--hira-ink)]">
                  {formatCurrencyDisplay(
                    ms.amountUnits,
                    escrow.tokenDecimals,
                    escrow.tokenSymbol
                  )}{" "}
                  {escrow.tokenSymbol}
                </p>
              </div>

              {ms.status === "DELIVERED" && countdown.label ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-3.5 py-2.5 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-medium text-[var(--hira-ink)]">
                    <Clock className="h-3.5 w-3.5 text-[var(--hira-accent)]" />
                    {countdown.label}
                  </span>
                  {canAutoRelease && vaultAddress && onchainId ? (
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={actionStatus !== null}
                      onClick={() =>
                        void executeVaultTx("Triggering auto-release timelock...", {
                          to: vaultAddress,
                          data: encodeClaimAutoReleaseCalldata(
                            onchainId,
                            ms.milestoneIndex
                          ),
                          chainId: escrow.chainId,
                        })
                      }
                    >
                      <Unlock className="h-3.5 w-3.5" />
                      Claim Auto-Release
                    </Button>
                  ) : null}
                </div>
              ) : null}

              {/* Deliverable & Handover Display */}
              {ms.deliverableSummary || ms.reviewDeliverable || ms.finalHandover ? (
                <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-3.5 text-xs space-y-2">
                  <p className="font-semibold text-[var(--hira-ink)]">
                    Submitted Deliverable
                  </p>
                  {ms.deliverableSummary ? (
                    <p className="text-[var(--hira-ink-secondary)] whitespace-pre-wrap">
                      {ms.deliverableSummary}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-3">
                    {ms.reviewDeliverable?.url ? (
                      <a
                        href={ms.reviewDeliverable.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-[var(--hira-accent-text)] hover:underline"
                      >
                        Open review deliverable <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : null}
                    {ms.finalHandover?.url ? (
                      <a
                        href={ms.finalHandover.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-[var(--hira-accent-text)] hover:underline"
                      >
                        <Unlock className="h-3 w-3" />
                        Open unlocked final handover <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : ms.hasFinalHandover ? (
                      <span className="inline-flex items-center gap-1 text-[var(--hira-ink-muted)]">
                        <Lock className="h-3 w-3" />
                        Final master handover unlocks automatically on release
                      </span>
                    ) : null}
                  </div>
                </div>
              ) : null}

              {/* Contextual Milestone Actions */}
              <div className="flex flex-wrap items-center gap-2">
                {canFundSingle ? (
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={actionStatus !== null}
                    onClick={() => setFundTargets([ms])}
                  >
                    <Lock className="h-3.5 w-3.5" />
                    Fund milestone
                  </Button>
                ) : null}

                {canDeliver ? (
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={actionStatus !== null}
                    onClick={() => setDeliverTarget(ms)}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {ms.status === "REVISION_REQUESTED"
                      ? "Resubmit revised deliverable"
                      : "Submit deliverable"}
                  </Button>
                ) : null}

                {canApprove && vaultAddress && onchainId ? (
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={actionStatus !== null}
                    onClick={() =>
                      void executeVaultTx("Approving & releasing funds...", {
                        to: vaultAddress,
                        data: encodeApproveMilestoneCalldata(
                          onchainId,
                          ms.milestoneIndex
                        ),
                        chainId: escrow.chainId,
                      })
                    }
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Approve &amp; release funds
                  </Button>
                ) : null}

                {canRequestRevision ? (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={actionStatus !== null}
                    onClick={() => setRevisionTarget(ms)}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Request revision ({escrow.maxRevisions - ms.revisionCount} left)
                  </Button>
                ) : null}

                {canDispute ? (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={actionStatus !== null}
                    onClick={() => setDisputeTarget(ms)}
                  >
                    <ShieldAlert className="h-3.5 w-3.5" />
                    Open dispute
                  </Button>
                ) : null}

                {canCancelUnfundedMs && vaultAddress && onchainId ? (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={actionStatus !== null}
                    onClick={() =>
                      void executeVaultTx("Cancelling unfunded milestone...", {
                        to: vaultAddress,
                        data: encodeCancelUnfundedMilestoneCalldata(
                          onchainId,
                          ms.milestoneIndex
                        ),
                        chainId: escrow.chainId,
                      })
                    }
                  >
                    Cancel unfunded milestone
                  </Button>
                ) : null}

                {canClaimAbandoned && vaultAddress && onchainId ? (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={actionStatus !== null}
                    onClick={() =>
                      void executeVaultTx("Claiming abandoned work refund...", {
                        to: vaultAddress,
                        data: encodeClaimAbandonedRefundCalldata(
                          onchainId,
                          ms.milestoneIndex
                        ),
                        chainId: escrow.chainId,
                      })
                    }
                  >
                    Claim abandoned refund (0% fee)
                  </Button>
                ) : null}
              </div>

              {dispute ? (
                <DisputeRoom
                  escrow={escrow}
                  milestone={ms}
                  dispute={dispute}
                  evidence={evidence}
                  viewerRole={viewerRole}
                  viewerWallet={address}
                  vaultAddress={vaultAddress}
                  getAccessToken={getAccessToken}
                  onExecuteVaultTx={executeVaultTx}
                  onRefresh={() => loadDetail({ silent: true })}
                />
              ) : null}
            </div>
          );
        })}
      </div>

      {/* Fund Dialog */}
      <EscrowFundDialog
        open={fundTargets.length > 0}
        escrow={escrow}
        milestonesToFund={fundTargets}
        getAccessToken={getAccessToken}
        onClose={() => setFundTargets([])}
        onFunded={() => loadDetail({ silent: true })}
      />

      {/* Deliverable Submit Dialog */}
      <Dialog
        open={deliverTarget !== null}
        onClose={() => setDeliverTarget(null)}
        ariaLabelledBy="submit-deliverable-title"
        className="w-[min(94vw,520px)] p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="submit-deliverable-title" className="font-display text-lg font-bold">
              Submit Deliverable: {deliverTarget?.title}
            </h2>
            <p className="mt-1 text-xs text-[var(--hira-ink-secondary)]">
              Submitting starts the review window countdown for automatic release.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close deliverable dialog"
            onClick={() => setDeliverTarget(null)}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-[var(--hira-radius-control)] border border-[var(--hira-border)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmitDeliverable} className="mt-4 space-y-4">
          <div>
            <label htmlFor="deliver-summary" className="block text-xs font-medium">
              Delivery summary
            </label>
            <Textarea
              id="deliver-summary"
              rows={3}
              required
              value={deliverSummary}
              onChange={(e) => setDeliverSummary(e.target.value)}
              placeholder="Summarize completed work, commit hashes, or verification instructions."
              className="mt-1.5"
            />
          </div>
          <div>
            <label htmlFor="deliver-review-url" className="block text-xs font-medium">
              Reviewable link (GitHub, Figma, Loom, Drive, Notion, Dropbox, Vimeo)
            </label>
            <Input
              id="deliver-review-url"
              type="url"
              value={deliverReviewUrl}
              onChange={(e) => setDeliverReviewUrl(e.target.value)}
              placeholder="https://github.com/..."
              className="mt-1.5"
            />
          </div>
          <div>
            <label htmlFor="deliver-final-url" className="block text-xs font-medium">
              Optional final master handover (encrypted until funds release)
            </label>
            <Input
              id="deliver-final-url"
              type="url"
              value={deliverFinalUrl}
              onChange={(e) => setDeliverFinalUrl(e.target.value)}
              placeholder="https://drive.google.com/..."
              className="mt-1.5"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setDeliverTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={actionStatus !== null}>
              Submit on-chain
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Request Revision Dialog */}
      <Dialog
        open={revisionTarget !== null}
        onClose={() => setRevisionTarget(null)}
        ariaLabelledBy="request-revision-title"
        className="w-[min(94vw,480px)] p-6"
      >
        <h2 id="request-revision-title" className="font-display text-lg font-bold">
          Request Revision: {revisionTarget?.title}
        </h2>
        <p className="mt-1 text-xs text-[var(--hira-ink-secondary)]">
          Pauses the auto-release timer until talent submits an updated deliverable.
        </p>
        <form onSubmit={handleRequestRevision} className="mt-4 space-y-4">
          <Textarea
            rows={4}
            required
            value={revisionNotes}
            onChange={(e) => setRevisionNotes(e.target.value)}
            placeholder="List specific items that need updates against the agreed scope."
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setRevisionTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={actionStatus !== null}>
              Send revision request
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Open Dispute Dialog */}
      <Dialog
        open={disputeTarget !== null}
        onClose={() => setDisputeTarget(null)}
        ariaLabelledBy="open-dispute-title"
        className="w-[min(94vw,520px)] p-6"
      >
        <h2 id="open-dispute-title" className="font-display text-lg font-bold">
          Open Dispute: {disputeTarget?.title}
        </h2>
        <p className="mt-1 text-xs text-[var(--hira-ink-secondary)]">
          Freezes locked funds in the smart contract and opens Tier 1 mutual split
          negotiation (0% arbiter fee), with optional escalation to Tier 2 Arbiter.
        </p>
        <form onSubmit={handleOpenDispute} className="mt-4 space-y-4">
          <div>
            <label htmlFor="dispute-cat" className="block text-xs font-medium">
              Dispute category
            </label>
            <Select
              id="dispute-cat"
              value={disputeCategory}
              onChange={(e) =>
                setDisputeCategory(e.target.value as EscrowDisputeReason)
              }
              className="mt-1.5"
            >
              <option value="QUALITY_MISMATCH">Quality / acceptance mismatch</option>
              <option value="MISSED_DEADLINE">Missed deadline</option>
              <option value="SCOPE_CREEP">Scope dispute</option>
              <option value="NON_RESPONSIVE">Counterparty non-responsive</option>
              <option value="OTHER">Other</option>
            </Select>
          </div>
          <div>
            <label htmlFor="dispute-summary" className="block text-xs font-medium">
              Summary &amp; desired outcome
            </label>
            <Textarea
              id="dispute-summary"
              rows={4}
              required
              value={disputeSummary}
              onChange={(e) => setDisputeSummary(e.target.value)}
              placeholder="Explain clearly what happened and reference concrete deliverables or terms."
              className="mt-1.5"
            />
          </div>
          <div>
            <label htmlFor="dispute-url" className="block text-xs font-medium">
              Optional evidence URL (allowlisted HTTPS host)
            </label>
            <Input
              id="dispute-url"
              type="url"
              value={disputeEvidenceUrl}
              onChange={(e) => setDisputeEvidenceUrl(e.target.value)}
              placeholder="https://..."
              className="mt-1.5"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDisputeTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={actionStatus !== null}>
              Freeze funds &amp; open dispute
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
