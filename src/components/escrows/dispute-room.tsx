"use client";

import { useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  Gavel,
  Loader2,
  Scale,
  Send,
  ShieldAlert,
} from "lucide-react";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ESCROW_ARBITER_TIMEOUT_SECONDS } from "@/config/escrow-contracts";
import {
  encodeAcceptMutualSplitCalldata,
  encodeClaimArbiterTimeoutSplitCalldata,
  encodeEscalateToArbiterCalldata,
  encodeProposeMutualSplitCalldata,
} from "@/lib/escrow/calldata";
import { formatCurrencyDisplay } from "@/lib/money";
import { formatShortWallet } from "@/lib/privy-wallet";
import { getDisputeStatusMeta } from "@/lib/status";
import type {
  EscrowContractView,
  EscrowDisputeView,
  EscrowEvidenceView,
  EscrowMilestoneView,
  EscrowViewerRole,
} from "./escrow-types";

export interface DisputeRoomProps {
  readonly escrow: EscrowContractView;
  readonly milestone: EscrowMilestoneView;
  readonly dispute: EscrowDisputeView;
  readonly evidence: readonly EscrowEvidenceView[];
  readonly viewerRole: EscrowViewerRole;
  readonly viewerWallet?: string;
  readonly vaultAddress: string | null;
  readonly getAccessToken: () => Promise<string | null>;
  readonly onExecuteVaultTx: (
    label: string,
    tx: { to: string; data: `0x${string}`; chainId: number }
  ) => Promise<boolean>;
  readonly onRefresh: () => Promise<void>;
}

export function DisputeRoom({
  escrow,
  milestone,
  dispute,
  evidence,
  viewerRole,
  viewerWallet,
  vaultAddress,
  getAccessToken,
  onExecuteVaultTx,
  onRefresh,
}: DisputeRoomProps) {
  const [splitPct, setSplitPct] = useState<number>(
    dispute.proposedPayeeBps !== null
      ? Math.round(dispute.proposedPayeeBps / 100)
      : 50
  );
  const [evidenceBody, setEvidenceBody] = useState("");
  const [evidenceUrl, setEvidenceUrl] = useState("");
  const [rulingNotes, setRulingNotes] = useState("");
  const [rulingPct, setRulingPct] = useState<number>(50);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const amount = BigInt(milestone.amountUnits);
  const proposedBps = splitPct * 100;
  const talentShareUnits = (amount * BigInt(proposedBps)) / 10_000n;
  const clientShareUnits = amount - talentShareUnits;

  const isResolved =
    dispute.status === "RESOLVED_MUTUAL" ||
    dispute.status === "RESOLVED_ARBITER" ||
    dispute.status === "RESOLVED_TIMEOUT";

  const hasActiveOffer =
    dispute.proposedPayeeBps !== null && dispute.splitProposalNonce > 0;
  const isMyOffer =
    Boolean(viewerWallet) &&
    Boolean(dispute.splitProposerAddress) &&
    viewerWallet!.toLowerCase() === dispute.splitProposerAddress!.toLowerCase();

  const escalatedAtMs = dispute.escalatedAt
    ? new Date(dispute.escalatedAt).getTime()
    : null;
  const canClaimTimeout = Boolean(
    !isResolved &&
      dispute.status === "ESCALATED_TO_ARBITER" &&
      escalatedAtMs !== null &&
      Date.now() >= escalatedAtMs + ESCROW_ARBITER_TIMEOUT_SECONDS * 1000
  );

  const statusMeta = getDisputeStatusMeta(dispute.status);
  const onchainId = escrow.onchainEscrowId as `0x${string}` | null;

  async function handleProposeSplit() {
    if (!vaultAddress || !onchainId) return;
    setError(null);
    setBusyAction("propose");
    try {
      const data = encodeProposeMutualSplitCalldata(
        onchainId,
        milestone.milestoneIndex,
        proposedBps
      );
      await onExecuteVaultTx("Proposing mutual split...", {
        to: vaultAddress,
        data,
        chainId: escrow.chainId,
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAcceptSplit() {
    if (
      !vaultAddress ||
      !onchainId ||
      dispute.proposedPayeeBps === null ||
      dispute.splitProposalNonce <= 0
    ) {
      return;
    }
    setError(null);
    setBusyAction("accept");
    try {
      const data = encodeAcceptMutualSplitCalldata(
        onchainId,
        milestone.milestoneIndex,
        dispute.proposedPayeeBps,
        dispute.splitProposalNonce
      );
      await onExecuteVaultTx("Settling mutual split (0% arbiter fee)...", {
        to: vaultAddress,
        data,
        chainId: escrow.chainId,
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleEscalate() {
    if (!vaultAddress || !onchainId) return;
    setError(null);
    setBusyAction("escalate");
    try {
      const data = encodeEscalateToArbiterCalldata(
        onchainId,
        milestone.milestoneIndex
      );
      await onExecuteVaultTx("Escalating dispute to Hira Arbiter...", {
        to: vaultAddress,
        data,
        chainId: escrow.chainId,
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleTimeoutSplit() {
    if (!vaultAddress || !onchainId) return;
    setError(null);
    setBusyAction("timeout");
    try {
      const data = encodeClaimArbiterTimeoutSplitCalldata(
        onchainId,
        milestone.milestoneIndex
      );
      await onExecuteVaultTx("Triggering 60-day arbiter timeout split...", {
        to: vaultAddress,
        data,
        chainId: escrow.chainId,
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAddEvidence(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (evidenceBody.trim().length < 5) {
      setError("Enter at least 5 characters of evidence details.");
      return;
    }
    setError(null);
    setBusyAction("evidence");
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await fetch(
        `/api/escrows/${escrow.id}/disputes/${dispute.id}/evidence`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            body: evidenceBody.trim(),
            attachmentUrl: evidenceUrl.trim() || null,
          }),
        }
      );
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? "Failed to record evidence.");
        return;
      }
      setEvidenceBody("");
      setEvidenceUrl("");
      await onRefresh();
    } finally {
      setBusyAction(null);
    }
  }

  async function handleArbiterRule(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (rulingNotes.trim().length < 10) {
      setError("Provide a clear arbiter ruling rationale (min 10 characters).");
      return;
    }
    setError(null);
    setBusyAction("rule");
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await fetch(
        `/api/escrows/${escrow.id}/disputes/${dispute.id}/evidence`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            body: rulingNotes.trim(),
            prepareArbiterRuling: true,
            payeeBps: rulingPct * 100,
          }),
        }
      );
      const json = (await res.json()) as {
        error?: string;
        arbiterRulingTx?: { to: string; data: `0x${string}`; chainId: number };
      };
      if (!res.ok || !json.arbiterRulingTx) {
        setError(json.error ?? "Unable to prepare arbiter ruling transaction.");
        return;
      }
      const ok = await onExecuteVaultTx(
        "Executing on-chain arbiter ruling...",
        json.arbiterRulingTx
      );
      if (ok) {
        setRulingNotes("");
      }
    } finally {
      setBusyAction(null);
    }
  }

  const milestoneEvidence = evidence.filter(
    (e) => e.disputeId === dispute.id || e.milestoneId === milestone.id
  );

  return (
    <div className="mt-4 rounded-[var(--hira-radius-card)] border border-[var(--hira-status-error-border)] bg-[var(--hira-canvas)] p-4 sm:p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <ShieldAlert
              className="h-4 w-4 text-[var(--hira-status-error-fg)]"
              aria-hidden="true"
            />
            <h4 className="font-display text-sm font-bold text-[var(--hira-ink)]">
              Dispute Resolution Room: {milestone.title}
            </h4>
            <StatusBadge tone={statusMeta.tone}>{statusMeta.label}</StatusBadge>
          </div>
          <p className="text-xs text-[var(--hira-ink-secondary)]">
            Reason ({dispute.reasonCategory.replace(/_/g, " ")}):{" "}
            {dispute.reasonSummary}
          </p>
        </div>
        <div className="text-right text-xs text-[var(--hira-ink-muted)]">
          <div>Opened by {formatShortWallet(dispute.openedByAddress)}</div>
          <div>Arbiter fee: {(escrow.arbiterFeeBps / 100).toFixed(1)}% (Tier 2 only)</div>
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] p-3 text-xs text-[var(--hira-status-error-fg)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : null}

      {/* Tier 1: Mutual Split Negotiation */}
      {!isResolved && (viewerRole === "PAYER" || viewerRole === "PAYEE") ? (
        <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Scale className="h-4 w-4 text-[var(--hira-accent)]" aria-hidden="true" />
              <span className="text-xs font-semibold text-[var(--hira-ink)]">
                Tier 1: Mutual Split Settlement (0% Arbiter Fee)
              </span>
            </div>
            {hasActiveOffer ? (
              <span className="rounded-[var(--hira-radius-pill)] bg-[var(--hira-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--hira-ink)]">
                Active offer #{dispute.splitProposalNonce}:{" "}
                {((dispute.proposedPayeeBps ?? 0) / 100).toFixed(0)}% Talent /{" "}
                {((10_000 - (dispute.proposedPayeeBps ?? 0)) / 100).toFixed(0)}% Client
              </span>
            ) : null}
          </div>

          {hasActiveOffer && !isMyOffer ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--hira-radius-control)] border border-[var(--hira-accent)]/30 bg-[var(--hira-accent)]/5 p-3">
              <div className="text-xs text-[var(--hira-ink)]">
                Counterparty proposed{" "}
                <strong>
                  {((dispute.proposedPayeeBps ?? 0) / 100).toFixed(0)}% to Talent
                </strong>{" "}
                and{" "}
                <strong>
                  {((10_000 - (dispute.proposedPayeeBps ?? 0)) / 100).toFixed(0)}%
                  refund to Client
                </strong>
                . Accepting settles atomically with 0% arbiter fee.
              </div>
              <Button
                variant="primary"
                size="sm"
                disabled={busyAction !== null}
                onClick={() => void handleAcceptSplit()}
              >
                {busyAction === "accept" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                Accept split
              </Button>
            </div>
          ) : null}

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor={`split-slider-${dispute.id}`} className="font-medium">
                Propose custom split
              </label>
              <span className="tabular-money font-semibold text-[var(--hira-ink)]">
                Talent {splitPct}% · Client {100 - splitPct}%
              </span>
            </div>
            <input
              id={`split-slider-${dispute.id}`}
              type="range"
              min={0}
              max={100}
              step={5}
              value={splitPct}
              onChange={(e) => setSplitPct(Number(e.target.value))}
              className="w-full accent-[var(--hira-accent)]"
            />
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--hira-ink-secondary)]">
              <span className="tabular-money">
                Talent gross:{" "}
                <strong className="text-[var(--hira-ink)]">
                  {formatCurrencyDisplay(
                    talentShareUnits,
                    escrow.tokenDecimals,
                    escrow.tokenSymbol
                  )}{" "}
                  {escrow.tokenSymbol}
                </strong>
              </span>
              <span className="tabular-money">
                Client refund:{" "}
                <strong className="text-[var(--hira-ink)]">
                  {formatCurrencyDisplay(
                    clientShareUnits,
                    escrow.tokenDecimals,
                    escrow.tokenSymbol
                  )}{" "}
                  {escrow.tokenSymbol}
                </strong>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <Button
              variant="outline"
              size="sm"
              disabled={busyAction !== null}
              onClick={() => void handleProposeSplit()}
            >
              {busyAction === "propose" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              {hasActiveOffer ? "Send counter-offer" : "Propose mutual split"}
            </Button>

            {dispute.status === "OPEN_NEGOTIATION" ? (
              <Button
                variant="outline"
                size="sm"
                disabled={busyAction !== null}
                onClick={() => void handleEscalate()}
              >
                {busyAction === "escalate" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Gavel className="h-3.5 w-3.5" />
                )}
                Escalate to Tier 2 Arbiter
              </Button>
            ) : canClaimTimeout ? (
              <Button
                variant="outline"
                size="sm"
                disabled={busyAction !== null}
                onClick={() => void handleTimeoutSplit()}
              >
                Claim 60-day timeout 50/50 split
              </Button>
            ) : (
              <span className="text-[11px] text-[var(--hira-ink-muted)]">
                Escalated to Arbiter ({formatShortWallet(escrow.arbiterAddress)})
              </span>
            )}
          </div>
        </div>
      ) : null}

      {/* Tier 2: Arbiter Ruling Console */}
      {!isResolved && viewerRole === "ARBITER" ? (
        <form
          onSubmit={handleArbiterRule}
          className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-4 space-y-3"
        >
          <div className="flex items-center gap-2">
            <Gavel className="h-4 w-4 text-[var(--hira-accent)]" aria-hidden="true" />
            <span className="text-xs font-semibold text-[var(--hira-ink)]">
              Arbiter Ruling Panel (On-Chain Resolution)
            </span>
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor={`arbiter-slider-${dispute.id}`}>
                Award to Talent (%)
              </label>
              <span className="tabular-money font-semibold">
                {rulingPct}% Talent / {100 - rulingPct}% Client
              </span>
            </div>
            <input
              id={`arbiter-slider-${dispute.id}`}
              type="range"
              min={0}
              max={100}
              step={1}
              value={rulingPct}
              onChange={(e) => setRulingPct(Number(e.target.value))}
              className="w-full accent-[var(--hira-accent)]"
            />
          </div>
          <Textarea
            rows={3}
            value={rulingNotes}
            onChange={(e) => setRulingNotes(e.target.value)}
            placeholder="Document ruling rationale and referenced evidence (hashed on-chain as rulingHash)."
          />
          <Button
            type="submit"
            variant="primary"
            size="sm"
            disabled={busyAction !== null}
          >
            {busyAction === "rule" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Gavel className="h-3.5 w-3.5" />
            )}
            Execute resolveDispute({rulingPct * 100} bps)
          </Button>
        </form>
      ) : null}

      {/* Evidence Log & Submission */}
      <div className="space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--hira-ink)]">
          <FileText className="h-3.5 w-3.5 text-[var(--hira-ink-muted)]" />
          Evidence &amp; Audit Trail ({milestoneEvidence.length})
        </div>

        <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
          {milestoneEvidence.map((item) => (
            <div
              key={item.id}
              className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-3 text-xs space-y-1"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--hira-ink-muted)]">
                <span className="font-semibold text-[var(--hira-ink)]">
                  {item.authorRole} · {item.eventType.replace(/_/g, " ")}
                </span>
                <span>{new Date(item.createdAt).toLocaleString()}</span>
              </div>
              <p className="text-[var(--hira-ink-secondary)] whitespace-pre-wrap">
                {item.body}
              </p>
              {item.attachmentUrl ? (
                <a
                  href={item.attachmentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-[var(--hira-accent-text)] hover:underline"
                >
                  Open verified attachment
                </a>
              ) : null}
            </div>
          ))}
        </div>

        {!isResolved ? (
          <form onSubmit={handleAddEvidence} className="space-y-2 pt-1">
            <Textarea
              rows={2}
              value={evidenceBody}
              onChange={(e) => setEvidenceBody(e.target.value)}
              placeholder="Add statement, commit links, or delivery evidence..."
            />
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                type="url"
                value={evidenceUrl}
                onChange={(e) => setEvidenceUrl(e.target.value)}
                placeholder="Optional allowlisted HTTPS link (GitHub, Figma, Drive, Loom...)"
                className="flex-1"
              />
              <Button
                type="submit"
                variant="outline"
                size="sm"
                disabled={busyAction !== null}
              >
                {busyAction === "evidence" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : null}
                Add evidence
              </Button>
            </div>
          </form>
        ) : null}
      </div>
    </div>
  );
}
