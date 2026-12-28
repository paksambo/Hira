"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Award, ExternalLink, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import { TokenIcon } from "@/components/ui/token-icon";
import {
  CHAIN_LIST,
  isSupportedChainId,
  type SupportedChainId,
} from "@/config/chains";
import {
  formatTokenOptionLabel,
  getTokensForChain,
  type SupportedTokenSymbol,
} from "@/config/tokens";
import {
  formatOpportunityBudget,
  type OpportunityBudgetMeta,
} from "@/lib/opportunity-format";
import { formatShortWallet } from "@/lib/privy-wallet";

export interface WinnerSubmissionTarget {
  readonly id: string;
  readonly talentName: string | null;
  readonly talentWalletAddress: string | null;
  readonly previewUrl: string;
  readonly proofSha256: string;
}

export interface WinnerConfirmDialogProps {
  readonly submission: WinnerSubmissionTarget | null;
  readonly opportunityId: string;
  readonly budgetUnits: string | null;
  readonly budgetMeta?: OpportunityBudgetMeta | null;
  readonly onClose: () => void;
  readonly getAccessToken: () => Promise<string | null>;
  readonly onWinnerSelected: (paymentUrl: string) => Promise<void> | void;
}

export function WinnerConfirmDialog({
  submission,
  opportunityId,
  budgetUnits,
  budgetMeta,
  onClose,
  getAccessToken,
  onWinnerSelected,
}: WinnerConfirmDialogProps) {
  const router = useRouter();
  const [winnerChainId, setWinnerChainId] = useState<SupportedChainId>(8453);
  const [winnerTokenSymbol, setWinnerTokenSymbol] =
    useState<SupportedTokenSymbol>("USDC");
  const [winnerModalError, setWinnerModalError] = useState<string | null>(null);
  const [selectingWinnerId, setSelectingWinnerId] = useState<string | null>(
    null
  );

  useEffect(() => {
    if (!submission) return;
    setWinnerModalError(null);
    const initialChain: SupportedChainId =
      budgetMeta?.budgetChainId && isSupportedChainId(budgetMeta.budgetChainId)
        ? budgetMeta.budgetChainId
        : 8453;
    const chainTokens = getTokensForChain(initialChain);
    const matchedToken = budgetMeta?.budgetTokenSymbol
      ? chainTokens.find((t) => t.symbol === budgetMeta.budgetTokenSymbol)
      : undefined;
    setWinnerChainId(initialChain);
    setWinnerTokenSymbol(
      matchedToken?.symbol ?? chainTokens[0]?.symbol ?? "USDC"
    );
  }, [submission, budgetMeta?.budgetChainId, budgetMeta?.budgetTokenSymbol]);

  const winnerAvailableTokens = getTokensForChain(winnerChainId);

  function handleClose() {
    if (selectingWinnerId) return;
    setWinnerModalError(null);
    onClose();
  }

  async function handleSelectWinner(submissionId: string) {
    setWinnerModalError(null);
    setSelectingWinnerId(submissionId);
    try {
      const token = await getAccessToken();
      if (!token) {
        router.push(`/auth?returnTo=/opportunities/${opportunityId}`);
        return;
      }

      const res = await fetch(
        `/api/opportunities/${opportunityId}/select-winner`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            submissionId,
            targetChainId: winnerChainId,
            targetTokenSymbol: winnerTokenSymbol,
          }),
        }
      );

      const json = (await res.json()) as {
        paymentUrl?: string;
        error?: string;
      };

      if (!res.ok || !json.paymentUrl) {
        setWinnerModalError(json.error ?? "Failed to select winner.");
        return;
      }

      onClose();
      await onWinnerSelected(json.paymentUrl);
    } catch {
      setWinnerModalError("Network error while creating winner invoice.");
    } finally {
      setSelectingWinnerId(null);
    }
  }

  return (
    <Dialog
      open={submission !== null}
      onClose={handleClose}
      closedBy={selectingWinnerId !== null ? "none" : "any"}
      ariaLabelledBy="confirm-winner-title"
      className="w-[min(94vw,540px)] p-6"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2
            id="confirm-winner-title"
            className="font-display text-xl font-bold text-[var(--hira-ink)]"
          >
            Confirm bounty winner
          </h2>
          <p className="mt-1 text-xs text-[var(--hira-ink-secondary)]">
            Selecting a winner closes this bounty to other submissions and
            creates a payment invoice. The encrypted master deliverable unlocks
            automatically when payment settles.
          </p>
        </div>
        <button
          type="button"
          aria-label="Close winner confirmation"
          onClick={handleClose}
          disabled={selectingWinnerId !== null}
          className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] text-[var(--hira-ink-secondary)] hover:bg-[var(--hira-subtle)] hover:text-[var(--hira-ink)]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {submission ? (
        <div className="mt-4 space-y-4">
          <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-3.5 text-xs">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[var(--hira-ink)]">
                  {submission.talentName ??
                    formatShortWallet(submission.talentWalletAddress ?? "")}
                </p>
                <p className="tabular-money mt-0.5 text-[var(--hira-ink-muted)]">
                  Proof SHA-256: {submission.proofSha256.slice(0, 16)}...
                </p>
              </div>
              {budgetUnits ? (
                <div className="shrink-0 text-right">
                  <span className="block text-xs text-[var(--hira-ink-muted)]">
                    Bounty reward
                  </span>
                  <span className="tabular-money inline-flex items-center gap-1 text-sm font-semibold text-[var(--hira-ink)]">
                    {budgetMeta?.budgetTokenSymbol ? (
                      <TokenIcon
                        symbol={budgetMeta.budgetTokenSymbol}
                        size={15}
                      />
                    ) : null}
                    {formatOpportunityBudget(budgetUnits, budgetMeta)}{" "}
                    {budgetMeta?.budgetTokenSymbol ?? ""}
                  </span>
                </div>
              ) : null}
            </div>

            {submission.previewUrl.startsWith("data:image/") ? (
              <div className="mt-3 aspect-[16/9] w-full overflow-hidden rounded-[6px] border border-[var(--hira-border)] bg-[var(--hira-surface)]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={submission.previewUrl}
                  alt="Selected winner preview"
                  width={640}
                  height={360}
                  className="h-full w-full object-contain"
                />
              </div>
            ) : (
              <a
                href={submission.previewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-flex min-h-11 items-center gap-1 font-medium text-[var(--hira-ink)] underline"
              >
                Inspect preview link
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="winner-payout-chain"
                className="block text-xs font-medium text-[var(--hira-ink)]"
              >
                Payout network
              </label>
              <Select
                id="winner-payout-chain"
                value={winnerChainId}
                onChange={(e) => {
                  const nextChain = Number(e.target.value) as SupportedChainId;
                  setWinnerChainId(nextChain);
                  const tokens = getTokensForChain(nextChain);
                  if (!tokens.some((t) => t.symbol === winnerTokenSymbol)) {
                    setWinnerTokenSymbol(tokens[0]?.symbol ?? "USDC");
                  }
                }}
                className="mt-1.5"
              >
                {CHAIN_LIST.map((chain) => (
                  <option key={chain.id} value={chain.id}>
                    {chain.name}
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <label
                htmlFor="winner-payout-asset"
                className="block text-xs font-medium text-[var(--hira-ink)]"
              >
                Payout asset
              </label>
              <div className="relative mt-1.5">
                <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2">
                  <TokenIcon symbol={winnerTokenSymbol} size={16} />
                </span>
                <Select
                  id="winner-payout-asset"
                  value={winnerTokenSymbol}
                  onChange={(e) =>
                    setWinnerTokenSymbol(e.target.value as SupportedTokenSymbol)
                  }
                  className="pl-9"
                >
                  {winnerAvailableTokens.map((t) => (
                    <option key={t.symbol} value={t.symbol}>
                      {formatTokenOptionLabel(t)}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
          </div>

          {winnerModalError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] p-3 text-xs text-[var(--hira-status-error-fg)]"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span>{winnerModalError}</span>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[var(--hira-border)] pt-4">
            <Button
              variant="outline"
              autoFocus
              onClick={handleClose}
              disabled={selectingWinnerId !== null}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={selectingWinnerId !== null}
              onClick={() => void handleSelectWinner(submission.id)}
            >
              {selectingWinnerId === submission.id ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Creating winner invoice...
                </>
              ) : (
                <>
                  <Award className="h-4 w-4" aria-hidden="true" />
                  Confirm winner &amp; create invoice
                </>
              )}
            </Button>
          </div>
        </div>
      ) : null}
    </Dialog>
  );
}
