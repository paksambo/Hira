"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Loader2, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  CHAIN_LIST,
  isSupportedChainId,
  type SupportedChainId,
} from "@/config/chains";
import {
  getTokensForChain,
  isRegionalToken,
  type SupportedTokenSymbol,
} from "@/config/tokens";
import { useIdrxRate } from "@/hooks/use-idrx-rate";
import { formatUsdApproxFromIdrxInput } from "@/lib/fx-format";
import { formatCurrencyDisplay, parseTokenAmount } from "@/lib/money";
import {
  resolveOpportunityDecimals,
  splitTwoMilestones,
  type OpportunityBudgetMeta,
  type OpportunityMilestoneDraft,
} from "@/lib/opportunity-format";
import { formatShortWallet } from "@/lib/privy-wallet";

export interface ProposalSubmitDialogProps {
  readonly open: boolean;
  readonly opportunityId: string;
  readonly budgetMeta?: OpportunityBudgetMeta | null;
  readonly onClose: () => void;
  readonly getAccessToken: () => Promise<string | null>;
  readonly onSubmitted: () => Promise<void> | void;
}

export function ProposalSubmitDialog({
  open,
  opportunityId,
  budgetMeta,
  onClose,
  getAccessToken,
  onSubmitted,
}: ProposalSubmitDialogProps) {
  const router = useRouter();
  const proposalErrorRef = useRef<HTMLDivElement>(null);
  const pitchRef = useRef<HTMLTextAreaElement>(null);
  const portfolioRef = useRef<HTMLInputElement>(null);
  const proposedBudgetRef = useRef<HTMLInputElement>(null);

  const [pitch, setPitch] = useState("");
  const [portfolioUrl, setPortfolioUrl] = useState("");
  const [proposedBudgetAmount, setProposedBudgetAmount] = useState("");
  const [proposalChainId, setProposalChainId] =
    useState<SupportedChainId>(8453);
  const [proposalTokenSymbol, setProposalTokenSymbol] =
    useState<SupportedTokenSymbol>("USDC");
  const [proposalError, setProposalError] = useState<string | null>(null);
  const [proposalFieldErrors, setProposalFieldErrors] = useState<{
    pitch?: string;
    portfolioUrl?: string;
    proposedBudgetAmount?: string;
  }>({});
  const [submittingProposal, setSubmittingProposal] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (
      budgetMeta?.budgetChainId &&
      isSupportedChainId(budgetMeta.budgetChainId)
    ) {
      const matchedChainId = budgetMeta.budgetChainId;
      setProposalChainId(matchedChainId);
      const chainTokens = getTokensForChain(matchedChainId);
      const matchedToken = chainTokens.find(
        (t) => t.symbol === budgetMeta.budgetTokenSymbol
      );
      if (matchedToken) {
        setProposalTokenSymbol(matchedToken.symbol);
      } else if (chainTokens[0]) {
        setProposalTokenSymbol(chainTokens[0].symbol);
      }
    }
  }, [open, budgetMeta?.budgetChainId, budgetMeta?.budgetTokenSymbol]);

  const proposalAvailableTokens = getTokensForChain(proposalChainId);
  const isProposalIdrx = isRegionalToken(proposalTokenSymbol);
  const { idrxPerUsd: proposalIdrxPerUsd } = useIdrxRate(
    open && isProposalIdrx
  );
  const proposalIdrxUsdApprox = isProposalIdrx
    ? formatUsdApproxFromIdrxInput(proposedBudgetAmount, proposalIdrxPerUsd)
    : null;

  async function handleSubmitProposal(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProposalError(null);
    setProposalFieldErrors({});

    if (pitch.trim().length < 15) {
      const msg = "Write a concise pitch (at least 15 characters).";
      setProposalFieldErrors({ pitch: msg });
      setProposalError(msg);
      pitchRef.current?.focus();
      return;
    }

    let safePortfolio = portfolioUrl.trim();
    try {
      const parsed = new URL(safePortfolio);
      if (parsed.protocol !== "https:") {
        const msg = "Portfolio URL must start with https://.";
        setProposalFieldErrors({ portfolioUrl: msg });
        setProposalError(msg);
        portfolioRef.current?.focus();
        return;
      }
      safePortfolio = parsed.toString();
    } catch {
      const msg = "Enter a valid HTTPS portfolio URL.";
      setProposalFieldErrors({ portfolioUrl: msg });
      setProposalError(msg);
      portfolioRef.current?.focus();
      return;
    }

    const tokenConfig = proposalAvailableTokens.find(
      (t) => t.symbol === proposalTokenSymbol
    );
    if (!tokenConfig) {
      setProposalError("Select a supported asset.");
      requestAnimationFrame(() => proposalErrorRef.current?.focus());
      return;
    }

    try {
      const units = parseTokenAmount(
        proposedBudgetAmount.trim(),
        tokenConfig.decimals
      );
      if (units <= 0n) {
        const msg = "Proposed budget must be greater than zero.";
        setProposalFieldErrors({ proposedBudgetAmount: msg });
        setProposalError(msg);
        proposedBudgetRef.current?.focus();
        return;
      }
    } catch {
      const msg = `Enter a valid ${tokenConfig.symbol} amount (up to ${tokenConfig.decimals} decimals).`;
      setProposalFieldErrors({ proposedBudgetAmount: msg });
      setProposalError(msg);
      proposedBudgetRef.current?.focus();
      return;
    }

    setSubmittingProposal(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        router.push(`/auth?returnTo=/opportunities/${opportunityId}`);
        return;
      }

      const res = await fetch(`/api/opportunities/${opportunityId}/proposals`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          pitch: pitch.trim(),
          portfolioUrl: safePortfolio,
          proposedBudgetAmount: proposedBudgetAmount.trim(),
          chainId: proposalChainId,
          tokenSymbol: proposalTokenSymbol,
        }),
      });

      const json = (await res.json()) as {
        proposal?: { id: string };
        error?: string;
      };
      if (!res.ok || !json.proposal) {
        setProposalError(json.error ?? "Failed to send proposal.");
        setSubmittingProposal(false);
        requestAnimationFrame(() => proposalErrorRef.current?.focus());
        return;
      }

      setPitch("");
      setPortfolioUrl("");
      setProposedBudgetAmount("");
      onClose();
      await onSubmitted();
    } catch {
      setProposalError("Network error while sending proposal.");
    } finally {
      setSubmittingProposal(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!submittingProposal) onClose();
      }}
      closedBy={submittingProposal ? "none" : "any"}
      ariaLabelledBy="send-proposal-title"
      className="w-[min(94vw,540px)] p-6"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="send-proposal-title" className="font-display text-xl font-bold">
            Send proposal
          </h2>
          <p className="mt-1 text-xs text-[var(--hira-ink-secondary)]">
            Share your approach, portfolio link, and proposed rate.
          </p>
        </div>
        <button
          type="button"
          aria-label="Close proposal modal"
          onClick={onClose}
          className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] text-[var(--hira-ink-secondary)] hover:bg-[var(--hira-subtle)] hover:text-[var(--hira-ink)]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {proposalError ? (
        <div
          ref={proposalErrorRef}
          tabIndex={-1}
          role="alert"
          className="mt-4 flex items-start gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] p-3 text-xs text-[var(--hira-status-error-fg)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{proposalError}</span>
        </div>
      ) : null}

      <form
        onSubmit={handleSubmitProposal}
        noValidate
        className="mt-5 space-y-4"
      >
        <div>
          <label
            htmlFor="proposal-pitch"
            className="block text-sm font-medium text-[var(--hira-ink)]"
          >
            Pitch &amp; execution plan
          </label>
          <Textarea
            ref={pitchRef}
            id="proposal-pitch"
            rows={4}
            autoFocus
            required
            value={pitch}
            aria-invalid={proposalFieldErrors.pitch ? "true" : "false"}
            aria-describedby={
              proposalFieldErrors.pitch ? "proposal-pitch-error" : undefined
            }
            onChange={(e) => {
              setPitch(e.target.value);
              if (proposalFieldErrors.pitch) {
                setProposalFieldErrors((prev) => ({
                  ...prev,
                  pitch: undefined,
                }));
              }
            }}
            placeholder="Summarize relevant shipped work, timeline, and proposed milestones."
            className="mt-1.5"
          />
          {proposalFieldErrors.pitch ? (
            <p
              id="proposal-pitch-error"
              className="mt-1.5 text-xs text-[var(--hira-status-error-fg)]"
            >
              {proposalFieldErrors.pitch}
            </p>
          ) : null}
        </div>

        <div>
          <label
            htmlFor="proposal-portfolio"
            className="block text-sm font-medium text-[var(--hira-ink)]"
          >
            Portfolio or repository URL (HTTPS)
          </label>
          <Input
            ref={portfolioRef}
            id="proposal-portfolio"
            type="url"
            required
            value={portfolioUrl}
            aria-invalid={proposalFieldErrors.portfolioUrl ? "true" : "false"}
            aria-describedby={
              proposalFieldErrors.portfolioUrl
                ? "proposal-portfolio-error"
                : undefined
            }
            onChange={(e) => {
              setPortfolioUrl(e.target.value);
              if (proposalFieldErrors.portfolioUrl) {
                setProposalFieldErrors((prev) => ({
                  ...prev,
                  portfolioUrl: undefined,
                }));
              }
            }}
            placeholder="https://github.com/username or https://figma.com/..."
            className="mt-1.5"
          />
          {proposalFieldErrors.portfolioUrl ? (
            <p
              id="proposal-portfolio-error"
              className="mt-1.5 text-xs text-[var(--hira-status-error-fg)]"
            >
              {proposalFieldErrors.portfolioUrl}
            </p>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label
              htmlFor="proposal-budget"
              className="block text-xs font-medium text-[var(--hira-ink)]"
            >
              Proposed budget
            </label>
            <Input
              ref={proposedBudgetRef}
              id="proposal-budget"
              type="text"
              inputMode="decimal"
              required
              value={proposedBudgetAmount}
              aria-invalid={
                proposalFieldErrors.proposedBudgetAmount ? "true" : "false"
              }
              aria-describedby={
                proposalFieldErrors.proposedBudgetAmount
                  ? "proposal-budget-error"
                  : undefined
              }
              onChange={(e) => {
                setProposedBudgetAmount(e.target.value);
                if (proposalFieldErrors.proposedBudgetAmount) {
                  setProposalFieldErrors((prev) => ({
                    ...prev,
                    proposedBudgetAmount: undefined,
                  }));
                }
              }}
              placeholder={isProposalIdrx ? "10000000" : "1500"}
              className="tabular-money mt-1.5"
            />
            {proposalIdrxUsdApprox ? (
              <p className="tabular-money mt-1 text-xs text-[var(--hira-ink-muted)]">
                Approx. {proposalIdrxUsdApprox} USD at live rate
              </p>
            ) : null}
            {proposalFieldErrors.proposedBudgetAmount ? (
              <p
                id="proposal-budget-error"
                className="mt-1.5 text-xs text-[var(--hira-status-error-fg)]"
              >
                {proposalFieldErrors.proposedBudgetAmount}
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="proposal-chain"
              className="block text-xs font-medium text-[var(--hira-ink)]"
            >
              Network
            </label>
            <Select
              id="proposal-chain"
              value={proposalChainId}
              onChange={(e) => {
                const nextChain = Number(e.target.value) as SupportedChainId;
                setProposalChainId(nextChain);
                const tokens = getTokensForChain(nextChain);
                if (!tokens.some((t) => t.symbol === proposalTokenSymbol)) {
                  setProposalTokenSymbol(tokens[0]?.symbol ?? "USDC");
                }
              }}
              className="mt-1.5 min-h-12"
            >
              {CHAIN_LIST.map((chain) => (
                <option key={chain.id} value={chain.id}>
                  {chain.shortName}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <label
              htmlFor="proposal-token"
              className="block text-xs font-medium text-[var(--hira-ink)]"
            >
              Asset
            </label>
            <Select
              id="proposal-token"
              value={proposalTokenSymbol}
              onChange={(e) =>
                setProposalTokenSymbol(e.target.value as SupportedTokenSymbol)
              }
              className="mt-1.5 min-h-12"
            >
              {proposalAvailableTokens.map((t) => (
                <option key={t.symbol} value={t.symbol}>
                  {t.symbol}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-[var(--hira-border)] pt-4">
          <Button
            variant="outline"
            onClick={onClose}
            disabled={submittingProposal}
          >
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={submittingProposal}>
            {submittingProposal ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Sending...
              </>
            ) : (
              "Send proposal"
            )}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export interface HireProposalTarget {
  readonly id: string;
  readonly talentName: string | null;
  readonly talentWalletAddress: string | null;
  readonly proposedBudgetUnits: string;
}

export interface HireMilestonesDialogProps {
  readonly proposal: HireProposalTarget | null;
  readonly opportunityId: string;
  readonly budgetMeta?: OpportunityBudgetMeta | null;
  readonly onClose: () => void;
  readonly getAccessToken: () => Promise<string | null>;
  readonly onHired: (paymentUrl: string) => Promise<void> | void;
}

export function HireMilestonesDialog({
  proposal,
  opportunityId,
  budgetMeta,
  onClose,
  getAccessToken,
  onHired,
}: HireMilestonesDialogProps) {
  const router = useRouter();
  const hireErrorRef = useRef<HTMLDivElement>(null);

  const [hireChainId, setHireChainId] = useState<SupportedChainId>(8453);
  const [hireTokenSymbol, setHireTokenSymbol] =
    useState<SupportedTokenSymbol>("USDC");
  const [hireMilestones, setHireMilestones] = useState<
    OpportunityMilestoneDraft[]
  >([]);
  const [hireError, setHireError] = useState<string | null>(null);
  const [hiringSubmitting, setHiringSubmitting] = useState(false);

  useEffect(() => {
    if (!proposal) return;
    setHireError(null);
    const initialChain: SupportedChainId =
      budgetMeta?.budgetChainId && isSupportedChainId(budgetMeta.budgetChainId)
        ? budgetMeta.budgetChainId
        : 8453;
    const chainTokens = getTokensForChain(initialChain);
    const matchedToken = budgetMeta?.budgetTokenSymbol
      ? chainTokens.find((t) => t.symbol === budgetMeta.budgetTokenSymbol)
      : undefined;
    const initialTokenSymbol: SupportedTokenSymbol =
      matchedToken?.symbol ?? "USDC";
    const initialDecimals =
      matchedToken?.decimals ?? resolveOpportunityDecimals(budgetMeta);

    setHireChainId(initialChain);
    setHireTokenSymbol(initialTokenSymbol);
    setHireMilestones(
      splitTwoMilestones(proposal.proposedBudgetUnits, initialDecimals)
    );
  }, [proposal, budgetMeta]);

  const hireAvailableTokens = getTokensForChain(hireChainId);

  async function handleConfirmHire(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!proposal) return;
    setHireError(null);

    if (hireMilestones.length < 2 || hireMilestones.length > 5) {
      setHireError(
        "Contract hiring requires between 2 and 5 sequential milestones."
      );
      requestAnimationFrame(() => hireErrorRef.current?.focus());
      return;
    }

    const tokenConfig = hireAvailableTokens.find(
      (t) => t.symbol === hireTokenSymbol
    );
    if (!tokenConfig) {
      setHireError("Select a supported settlement asset.");
      requestAnimationFrame(() => hireErrorRef.current?.focus());
      return;
    }

    for (const m of hireMilestones) {
      if (m.title.trim().length < 2) {
        setHireError("Every milestone needs a title.");
        requestAnimationFrame(() => hireErrorRef.current?.focus());
        return;
      }
      try {
        const units = parseTokenAmount(m.amount.trim(), tokenConfig.decimals);
        if (units <= 0n) {
          setHireError("Every milestone amount must be greater than zero.");
          requestAnimationFrame(() => hireErrorRef.current?.focus());
          return;
        }
      } catch {
        setHireError(
          `Invalid amount on "${m.title || "milestone"}" for ${tokenConfig.symbol}.`
        );
        requestAnimationFrame(() => hireErrorRef.current?.focus());
        return;
      }
    }

    setHiringSubmitting(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        router.push(`/auth?returnTo=/opportunities/${opportunityId}`);
        return;
      }

      const res = await fetch(`/api/opportunities/${opportunityId}/hire`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          proposalId: proposal.id,
          targetChainId: hireChainId,
          targetTokenSymbol: hireTokenSymbol,
          milestones: hireMilestones.map((m) => ({
            title: m.title.trim(),
            amount: m.amount.trim(),
          })),
        }),
      });

      const json = (await res.json()) as {
        paymentUrl?: string;
        error?: string;
      };
      if (!res.ok || !json.paymentUrl) {
        setHireError(json.error ?? "Failed to hire talent.");
        setHiringSubmitting(false);
        requestAnimationFrame(() => hireErrorRef.current?.focus());
        return;
      }

      onClose();
      await onHired(json.paymentUrl);
    } catch {
      setHireError("Network error while creating milestone invoice.");
    } finally {
      setHiringSubmitting(false);
    }
  }

  const hireTokenConfig = hireAvailableTokens.find(
    (t) => t.symbol === hireTokenSymbol
  );
  const hireDecimals = hireTokenConfig?.decimals ?? 6;
  const oppProposalDecimals = resolveOpportunityDecimals(budgetMeta);
  const oppProposalSymbol = budgetMeta?.budgetTokenSymbol ?? hireTokenSymbol;

  let milestonesTotalUnits = 0n;
  let hasInvalidMilestoneAmount = false;
  for (const m of hireMilestones) {
    const trimmed = m.amount.trim();
    if (!trimmed) {
      hasInvalidMilestoneAmount = true;
      continue;
    }
    try {
      const parsed = parseTokenAmount(trimmed, hireDecimals);
      if (parsed <= 0n) {
        hasInvalidMilestoneAmount = true;
      } else {
        milestonesTotalUnits += parsed;
      }
    } catch {
      hasInvalidMilestoneAmount = true;
    }
  }

  const proposedUnits = proposal?.proposedBudgetUnits
    ? BigInt(proposal.proposedBudgetUnits)
    : null;
  const proposedFormatted =
    proposedUnits !== null
      ? formatCurrencyDisplay(
          proposedUnits,
          oppProposalDecimals,
          oppProposalSymbol
        )
      : null;
  const totalFormatted = formatCurrencyDisplay(
    milestonesTotalUnits,
    hireDecimals,
    hireTokenSymbol
  );
  const sameAssetComparison =
    proposedUnits !== null &&
    oppProposalSymbol === hireTokenSymbol &&
    oppProposalDecimals === hireDecimals;
  const diffUnits = sameAssetComparison
    ? milestonesTotalUnits - proposedUnits
    : null;

  return (
    <Dialog
      open={proposal !== null}
      onClose={() => {
        if (!hiringSubmitting) onClose();
      }}
      closedBy={hiringSubmitting ? "none" : "any"}
      ariaLabelledBy="hire-milestones-title"
      className="w-[min(94vw,600px)] p-6"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="hire-milestones-title" className="font-display text-xl font-bold">
            Hire &amp; set sequential milestones
          </h2>
          <p className="mt-1 text-xs text-[var(--hira-ink-secondary)]">
            Hiring{" "}
            <span className="font-semibold text-[var(--hira-ink)]">
              {proposal?.talentName ??
                formatShortWallet(proposal?.talentWalletAddress ?? "")}
            </span>{" "}
            unlocks direct contact and creates a sequential milestone invoice.
          </p>
        </div>
        <button
          type="button"
          aria-label="Close hire modal"
          onClick={onClose}
          className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] text-[var(--hira-ink-secondary)] hover:bg-[var(--hira-subtle)] hover:text-[var(--hira-ink)]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {hireError ? (
        <div
          ref={hireErrorRef}
          tabIndex={-1}
          role="alert"
          className="mt-4 flex items-start gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] p-3 text-xs text-[var(--hira-status-error-fg)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{hireError}</span>
        </div>
      ) : null}

      <form onSubmit={handleConfirmHire} noValidate className="mt-5 space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="hire-chain"
              className="block text-xs font-medium text-[var(--hira-ink)]"
            >
              Settlement network
            </label>
            <Select
              id="hire-chain"
              autoFocus
              value={hireChainId}
              onChange={(e) => {
                const nextChain = Number(e.target.value) as SupportedChainId;
                setHireChainId(nextChain);
                const tokens = getTokensForChain(nextChain);
                if (!tokens.some((t) => t.symbol === hireTokenSymbol)) {
                  setHireTokenSymbol(tokens[0]?.symbol ?? "USDC");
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
              htmlFor="hire-token"
              className="block text-xs font-medium text-[var(--hira-ink)]"
            >
              Settlement asset
            </label>
            <Select
              id="hire-token"
              value={hireTokenSymbol}
              onChange={(e) =>
                setHireTokenSymbol(e.target.value as SupportedTokenSymbol)
              }
              className="mt-1.5"
            >
              {hireAvailableTokens.map((t) => (
                <option key={t.symbol} value={t.symbol}>
                  {t.symbol}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-3.5 py-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[var(--hira-ink-secondary)]">
              Candidate proposed:{" "}
              <strong className="tabular-money font-semibold text-[var(--hira-ink)]">
                {proposedFormatted
                  ? `${proposedFormatted} ${oppProposalSymbol}`
                  : "Not specified"}
              </strong>
            </span>
            <span className="text-[var(--hira-ink-secondary)]">
              Milestones total:{" "}
              <strong className="tabular-money font-semibold text-[var(--hira-ink)]">
                {totalFormatted} {hireTokenSymbol}
              </strong>
            </span>
          </div>
          {hasInvalidMilestoneAmount ? (
            <p className="mt-1 text-[var(--hira-status-pending-fg)]">
              Enter a valid amount for every milestone to verify the total.
            </p>
          ) : sameAssetComparison && diffUnits === 0n ? (
            <p className="mt-1 font-medium text-[var(--hira-accent-text)]">
              Matches candidate proposed budget.
            </p>
          ) : sameAssetComparison && diffUnits !== null ? (
            <p className="mt-1 text-[var(--hira-status-pending-fg)]">
              Differs from proposal by{" "}
              <span className="tabular-money font-semibold">
                {diffUnits > 0n ? "+" : "-"}
                {formatCurrencyDisplay(
                  diffUnits > 0n ? diffUnits : -diffUnits,
                  hireDecimals,
                  hireTokenSymbol
                )}{" "}
                {hireTokenSymbol}
              </span>
              .
            </p>
          ) : proposedFormatted ? (
            <p className="mt-1 text-[var(--hira-ink-muted)]">
              Settling in {hireTokenSymbol} (proposal was quoted in{" "}
              {oppProposalSymbol}).
            </p>
          ) : null}
        </div>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--hira-ink)]">
              Sequential milestones (2 to 5)
            </span>
            {hireMilestones.length < 5 ? (
              <button
                type="button"
                onClick={() =>
                  setHireMilestones((prev) => [
                    ...prev,
                    {
                      id: `m-${Date.now()}`,
                      title: `Milestone ${prev.length + 1}`,
                      amount: "",
                    },
                  ])
                }
                className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-[var(--hira-radius-control)] px-2 text-xs font-medium text-[var(--hira-ink)] underline"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add milestone
              </button>
            ) : null}
          </div>

          {hireMilestones.map((milestone, idx) => {
            const titleMissing = milestone.title.trim().length === 0;
            const amountInvalid = (() => {
              const trimmed = milestone.amount.trim();
              if (!trimmed) return Boolean(hireError);
              try {
                return parseTokenAmount(trimmed, hireDecimals) <= 0n;
              } catch {
                return true;
              }
            })();

            return (
            <div
              key={milestone.id}
              className="flex flex-col gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-3 sm:flex-row sm:items-center"
            >
              <span className="tabular-money text-xs font-semibold text-[var(--hira-ink-muted)]">
                #{idx + 1}
              </span>
              <Input
                aria-label={`Milestone ${idx + 1} title`}
                aria-invalid={Boolean(hireError) && titleMissing ? "true" : "false"}
                value={milestone.title}
                onChange={(e) =>
                  setHireMilestones((prev) =>
                    prev.map((m) =>
                      m.id === milestone.id ? { ...m, title: e.target.value } : m
                    )
                  )
                }
                placeholder="Milestone title"
                className="min-h-11 flex-1 text-base md:text-sm"
              />
              <Input
                aria-label={`Milestone ${idx + 1} amount`}
                aria-invalid={amountInvalid ? "true" : "false"}
                type="text"
                inputMode="decimal"
                value={milestone.amount}
                onChange={(e) =>
                  setHireMilestones((prev) =>
                    prev.map((m) =>
                      m.id === milestone.id ? { ...m, amount: e.target.value } : m
                    )
                  )
                }
                placeholder={isRegionalToken(hireTokenSymbol) ? "5000000" : "500"}
                className="tabular-money min-h-11 w-full text-base sm:w-28 md:text-sm"
              />
              {hireMilestones.length > 2 ? (
                <button
                  type="button"
                  aria-label={`Remove milestone ${idx + 1}`}
                  onClick={() =>
                    setHireMilestones((prev) =>
                      prev.filter((m) => m.id !== milestone.id)
                    )
                  }
                  className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-[6px] text-[var(--hira-ink-muted)] hover:bg-[var(--hira-subtle)] hover:text-[var(--hira-danger-text)]"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              ) : null}
            </div>
            );
          })}
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-[var(--hira-border)] pt-4">
          <Button
            variant="outline"
            onClick={onClose}
            disabled={hiringSubmitting}
          >
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={hiringSubmitting}>
            {hiringSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Hiring &amp; creating invoice...
              </>
            ) : (
              "Confirm hire & create milestones"
            )}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
