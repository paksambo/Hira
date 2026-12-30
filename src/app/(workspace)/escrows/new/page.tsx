"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  Loader2,
  Plus,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { isAddress } from "viem";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useWorkspace } from "@/components/workspace/workspace-context";
import {
  getEscrowChainList,
  isTestnetsEnabled,
  type EscrowChainId,
} from "@/config/chains";
import {
  ESCROW_DEFAULT_MAX_REVISIONS,
  ESCROW_DEFAULT_REVIEW_WINDOW_SECONDS,
} from "@/config/escrow-contracts";
import {
  getEscrowTokensForChain,
  type SupportedTokenSymbol,
} from "@/config/tokens";
import type { EscrowFundingMode } from "@/db/schema";
import { parseTokenAmount } from "@/lib/money";

interface DraftMilestone {
  id: string;
  title: string;
  amount: string;
}

export default function NewEscrowPage() {
  const router = useRouter();
  const { getAccessToken } = useWorkspace();

  const chains = getEscrowChainList();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [payeeAddress, setPayeeAddress] = useState("");
  const [chainId, setChainId] = useState<EscrowChainId>(
    isTestnetsEnabled() ? 84532 : 8453
  );
  const [tokenSymbol, setTokenSymbol] = useState<SupportedTokenSymbol>("USDC");
  const [fundingMode, setFundingMode] = useState<EscrowFundingMode>(
    "SEQUENTIAL_PER_MILESTONE"
  );
  const [reviewWindowSeconds, setReviewWindowSeconds] = useState<number>(
    ESCROW_DEFAULT_REVIEW_WINDOW_SECONDS
  );
  const [maxRevisions, setMaxRevisions] = useState<number>(
    ESCROW_DEFAULT_MAX_REVISIONS
  );
  const [milestones, setMilestones] = useState<DraftMilestone[]>([
    { id: "m-1", title: "Milestone 1: Architecture & Setup", amount: "" },
    { id: "m-2", title: "Milestone 2: Final Delivery", amount: "" },
  ]);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const availableTokens = getEscrowTokensForChain(chainId);
  const selectedToken =
    availableTokens.find((t) => t.symbol === tokenSymbol) ?? availableTokens[0];

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (title.trim().length < 2) {
      setError("Enter a clear contract title.");
      return;
    }
    if (!isAddress(payeeAddress.trim())) {
      setError("Enter a valid EVM wallet address for talent.");
      return;
    }
    if (!selectedToken) {
      setError("Select a supported settlement stablecoin.");
      return;
    }

    for (const m of milestones) {
      if (m.title.trim().length < 2) {
        setError("Every milestone needs a title.");
        return;
      }
      try {
        const units = parseTokenAmount(m.amount.trim(), selectedToken.decimals);
        if (units <= 0n) {
          setError("Every milestone amount must be greater than zero.");
          return;
        }
      } catch {
        setError(`Invalid amount on "${m.title}".`);
        return;
      }
    }

    setSubmitting(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        setError("Sign in to create an escrow contract.");
        return;
      }

      const res = await fetch("/api/escrows", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim() || null,
          payeeAddress: payeeAddress.trim(),
          chainId,
          tokenAddress: selectedToken.address,
          tokenSymbol: selectedToken.symbol,
          fundingMode,
          reviewWindowSeconds,
          maxRevisions,
          milestones: milestones.map((m) => ({
            title: m.title.trim(),
            amount: m.amount.trim(),
          })),
        }),
      });

      const json = (await res.json()) as { escrowUrl?: string; error?: string };
      if (!res.ok || !json.escrowUrl) {
        setError(json.error ?? "Failed to create escrow contract.");
        return;
      }
      router.push(json.escrowUrl);
    } catch {
      setError("Network error while creating escrow contract.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6">
      <div>
        <Link
          href="/escrows"
          className="inline-flex min-h-11 items-center gap-1.5 text-xs font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to escrows
        </Link>
        <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-[var(--hira-ink)]">
          New Milestone Escrow Contract
        </h1>
        <p className="mt-1 text-sm text-[var(--hira-ink-secondary)]">
          Configure milestones, review window, revision limit, and settlement asset
          before deploying on-chain.
        </p>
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

      <form
        onSubmit={handleSubmit}
        className="hira-card space-y-5 rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6"
      >
        <div>
          <label htmlFor="escrow-title" className="block text-sm font-medium">
            Contract title
          </label>
          <Input
            id="escrow-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Q2 Smart Contract Audit & Dashboard Integration"
            className="mt-1.5"
          />
        </div>

        <div>
          <label htmlFor="escrow-desc" className="block text-sm font-medium">
            Scope of work (hashed on-chain as contractSpecHash)
          </label>
          <Textarea
            id="escrow-desc"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Define acceptance criteria, deliverable format, and milestone expectations."
            className="mt-1.5"
          />
        </div>

        <div>
          <label htmlFor="escrow-payee" className="block text-sm font-medium">
            Talent payout wallet address
          </label>
          <Input
            id="escrow-payee"
            value={payeeAddress}
            onChange={(e) => setPayeeAddress(e.target.value)}
            placeholder="0x..."
            className="tabular-money mt-1.5"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="escrow-chain" className="block text-xs font-medium">
              Vault network
            </label>
            <Select
              id="escrow-chain"
              value={chainId}
              onChange={(e) => {
                const next = Number(e.target.value) as EscrowChainId;
                setChainId(next);
                const tokens = getEscrowTokensForChain(next);
                if (tokens[0]) setTokenSymbol(tokens[0].symbol);
              }}
              className="mt-1.5"
            >
              {chains.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label htmlFor="escrow-token" className="block text-xs font-medium">
              Vault stablecoin
            </label>
            <Select
              id="escrow-token"
              value={tokenSymbol}
              onChange={(e) =>
                setTokenSymbol(e.target.value as SupportedTokenSymbol)
              }
              className="mt-1.5"
            >
              {availableTokens.map((t) => (
                <option key={t.address} value={t.symbol}>
                  {t.symbol} ({t.name})
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="escrow-funding" className="block text-xs font-medium">
              Funding mode
            </label>
            <Select
              id="escrow-funding"
              value={fundingMode}
              onChange={(e) =>
                setFundingMode(e.target.value as EscrowFundingMode)
              }
              className="mt-1.5"
            >
              <option value="SEQUENTIAL_PER_MILESTONE">Per milestone</option>
              <option value="UPFRONT_FULL">Upfront full lock</option>
            </Select>
          </div>
          <div>
            <label htmlFor="escrow-review" className="block text-xs font-medium">
              Auto-release window
            </label>
            <Select
              id="escrow-review"
              value={reviewWindowSeconds}
              onChange={(e) => setReviewWindowSeconds(Number(e.target.value))}
              className="mt-1.5"
            >
              {isTestnetsEnabled() ? (
                <option value={300}>5 minutes (Testnet)</option>
              ) : null}
              <option value={3 * 86_400}>3 days</option>
              <option value={7 * 86_400}>7 days</option>
              <option value={14 * 86_400}>14 days</option>
            </Select>
          </div>
          <div>
            <label htmlFor="escrow-revisions" className="block text-xs font-medium">
              Max revisions
            </label>
            <Select
              id="escrow-revisions"
              value={maxRevisions}
              onChange={(e) => setMaxRevisions(Number(e.target.value))}
              className="mt-1.5"
            >
              <option value={0}>0 revisions</option>
              <option value={1}>1 revision</option>
              <option value={2}>2 revisions</option>
              <option value={3}>3 revisions</option>
              <option value={5}>5 revisions</option>
            </Select>
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold">Milestones (1 to 10)</span>
            {milestones.length < 10 ? (
              <button
                type="button"
                onClick={() =>
                  setMilestones((prev) => [
                    ...prev,
                    {
                      id: `m-${Date.now()}`,
                      title: `Milestone ${prev.length + 1}`,
                      amount: "",
                    },
                  ])
                }
                className="inline-flex min-h-11 cursor-pointer items-center gap-1 px-2 text-xs font-medium underline"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add milestone
              </button>
            ) : null}
          </div>

          {milestones.map((m, idx) => (
            <div
              key={m.id}
              className="flex flex-col gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-3 sm:flex-row sm:items-center"
            >
              <span className="tabular-money text-xs font-semibold text-[var(--hira-ink-muted)]">
                #{idx + 1}
              </span>
              <Input
                value={m.title}
                onChange={(e) =>
                  setMilestones((prev) =>
                    prev.map((row) =>
                      row.id === m.id ? { ...row, title: e.target.value } : row
                    )
                  )
                }
                placeholder="Milestone deliverable title"
                className="flex-1"
              />
              <Input
                type="text"
                inputMode="decimal"
                value={m.amount}
                onChange={(e) =>
                  setMilestones((prev) =>
                    prev.map((row) =>
                      row.id === m.id ? { ...row, amount: e.target.value } : row
                    )
                  )
                }
                placeholder={`Amount (${tokenSymbol})`}
                className="tabular-money w-full sm:w-36"
              />
              {milestones.length > 1 ? (
                <button
                  type="button"
                  aria-label={`Remove milestone ${idx + 1}`}
                  onClick={() =>
                    setMilestones((prev) =>
                      prev.filter((row) => row.id !== m.id)
                    )
                  }
                  className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-[6px] text-[var(--hira-ink-muted)] hover:bg-[var(--hira-subtle)]"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          ))}
        </div>

        <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-3 text-xs text-[var(--hira-ink-secondary)]">
          <strong>Transparent Escrow Fees:</strong> 0.5% protocol fee only when
          milestone funds release to talent. 0% fee on refunds or Tier 1 mutual
          split settlements. 2.0% arbiter fee applies only if escalated to Tier 2
          arbitration.
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-[var(--hira-border)] pt-4">
          <Link href="/escrows">
            <Button variant="outline">Cancel</Button>
          </Link>
          <Button type="submit" variant="primary" disabled={submitting}>
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Preparing contract...
              </>
            ) : (
              <>
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                Create escrow contract
              </>
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}
