"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { usePrivy } from "@privy-io/react-auth";
import {
  AlertCircle,
  ArrowLeft,
  Award,
  Briefcase,
  CheckCircle2,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { usePrivyConfigured } from "@/app/providers";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CHAIN_LIST, type SupportedChainId } from "@/config/chains";
import {
  getTokensForChain,
  type SupportedTokenSymbol,
} from "@/config/tokens";
import type { OpportunityCategory, UserMode } from "@/db/schema";
import { parseTokenAmount } from "@/lib/money";
import { cn } from "@/lib/utils";

type NativeJobType = "BOUNTY" | "CONTRACT";

function NewOpportunityShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-[var(--hira-canvas)] text-[var(--hira-ink)]">
      <header className="border-b border-[var(--hira-border)] bg-[var(--hira-surface)]">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3.5 sm:px-6">
          <Link href="/" className="inline-flex items-center">
            <Image
              src="/brand/hira-logo-light.svg"
              alt="Hira"
              width={88}
              height={28}
              priority
              className="h-7 w-auto"
            />
          </Link>
          <div className="flex items-center gap-3">
            <Link
              href="/opportunities"
              className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to Opportunities
            </Link>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-2xl px-4 py-8 sm:px-6 sm:py-10">
        {children}
      </main>
    </div>
  );
}

function NewOpportunityInner() {
  const router = useRouter();
  const { ready, authenticated, getAccessToken } = usePrivy();

  const [checkingAuth, setCheckingAuth] = useState(true);
  const [userMode, setUserMode] = useState<UserMode | null>(null);

  const [jobType, setJobType] = useState<NativeJobType>("BOUNTY");
  const [category, setCategory] = useState<OpportunityCategory>("TECH");
  const [title, setTitle] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [description, setDescription] = useState("");
  const [tagsRaw, setTagsRaw] = useState("");
  const [budgetAmount, setBudgetAmount] = useState("");
  const [chainId, setChainId] = useState<SupportedChainId>(8453);
  const [tokenSymbol, setTokenSymbol] = useState<SupportedTokenSymbol>("USDC");
  const [deadlineAt, setDeadlineAt] = useState("");
  const [verifyFunds, setVerifyFunds] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const availableTokens = getTokensForChain(chainId);

  useEffect(() => {
    if (!ready) return;
    if (!authenticated) {
      setCheckingAuth(false);
      return;
    }

    let cancelled = false;
    async function loadProfile() {
      try {
        const token = await getAccessToken();
        if (!token) return;
        const res = await fetch("/api/me", {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          user?: {
            displayName: string | null;
            defaultMode: UserMode;
          };
        };
        if (!cancelled && data.user) {
          setUserMode(data.user.defaultMode);
          if (data.user.displayName) {
            setCompanyName((prev) => prev || data.user!.displayName || "");
          }
        }
      } finally {
        if (!cancelled) setCheckingAuth(false);
      }
    }

    void loadProfile();
    return () => {
      cancelled = true;
    };
  }, [ready, authenticated, getAccessToken]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    if (title.trim().length < 4) {
      setFormError("Enter a clear opportunity title (at least 4 characters).");
      return;
    }
    if (companyName.trim().length < 2) {
      setFormError("Enter your company or organization name.");
      return;
    }
    if (description.trim().length < 20) {
      setFormError(
        "Provide a clear brief and acceptance expectations (at least 20 characters)."
      );
      return;
    }

    const selectedToken = availableTokens.find((t) => t.symbol === tokenSymbol);
    if (!selectedToken) {
      setFormError("Select a supported settlement asset.");
      return;
    }

    const trimmedBudget = budgetAmount.trim();
    if (!trimmedBudget) {
      setFormError("Enter a reward or target budget amount.");
      return;
    }

    try {
      const units = parseTokenAmount(trimmedBudget, selectedToken.decimals);
      if (units <= 0n) {
        setFormError("Budget amount must be greater than zero.");
        return;
      }
    } catch {
      setFormError(
        `Enter a valid ${selectedToken.symbol} amount (up to ${selectedToken.decimals} decimals).`
      );
      return;
    }

    const tags = tagsRaw
      .split(",")
      .map((tag) => tag.trim())
      .filter((tag) => tag.length > 0)
      .slice(0, 8);

    setSubmitting(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        router.replace("/auth?returnTo=/opportunities/new");
        return;
      }

      const res = await fetch("/api/opportunities", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: title.trim(),
          companyName: companyName.trim(),
          description: description.trim(),
          category,
          jobType,
          tags,
          budgetAmount: trimmedBudget,
          chainId,
          tokenSymbol,
          compensationText: `${trimmedBudget} ${tokenSymbol}`,
          deadlineAt: deadlineAt ? new Date(deadlineAt).toISOString() : undefined,
          verifyFunds: jobType === "BOUNTY" ? verifyFunds : false,
        }),
      });

      const data = (await res.json()) as {
        opportunity?: { id: string };
        error?: string;
      };

      if (!res.ok || !data.opportunity) {
        setFormError(data.error ?? "Unable to publish opportunity.");
        setSubmitting(false);
        return;
      }

      router.push(`/opportunities/${data.opportunity.id}`);
    } catch {
      setFormError("Network error while publishing opportunity. Please try again.");
      setSubmitting(false);
    }
  }

  if (checkingAuth) {
    return (
      <NewOpportunityShell>
        <div className="flex items-center gap-2 text-sm text-[var(--hira-ink-secondary)]">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          <span>Loading workspace...</span>
        </div>
      </NewOpportunityShell>
    );
  }

  if (!authenticated) {
    return (
      <NewOpportunityShell>
        <div className="rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-8">
          <h1 className="font-display text-2xl font-bold text-[var(--hira-ink)]">
            Sign in to post an opportunity
          </h1>
          <p className="mt-2 text-sm text-[var(--hira-ink-secondary)]">
            Company accounts can publish fixed-reward bounties with optional balance verification or milestone contracts.
          </p>
          <div className="mt-6">
            <Link
              href="/auth?returnTo=/opportunities/new"
              className="inline-flex min-h-11 items-center rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-5 py-2.5 text-sm font-medium text-[var(--hira-cta-text)] hover:bg-[var(--hira-cta-hover)]"
            >
              Continue to Sign In
            </Link>
          </div>
        </div>
      </NewOpportunityShell>
    );
  }

  return (
    <NewOpportunityShell>
      <div className="rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 sm:p-8">
        <h1 className="font-display text-2xl font-bold text-[var(--hira-ink)]">
          Post a Native Opportunity
        </h1>
        <p className="mt-1.5 text-sm text-[var(--hira-ink-secondary)]">
          Launch a Bounty for preview-protected submissions or a Contract for proposals and sequential milestones.
        </p>

        {userMode === "TALENT" ? (
          <div className="mt-4 rounded-[var(--hira-radius-control)] border border-[#FDE68A] bg-[var(--hira-status-pending-bg)] px-3.5 py-2.5 text-xs text-[var(--hira-status-pending-fg)]">
            Your default profile mode is Talent. You can switch to Company mode anytime in{" "}
            <Link href="/settings" className="font-semibold underline">
              Settings
            </Link>
            .
          </div>
        ) : null}

        {formError ? (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2.5 rounded-[var(--hira-radius-control)] border border-[#FECACA] bg-[var(--hira-status-error-bg)] px-3.5 py-3 text-sm text-[var(--hira-status-error-fg)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{formError}</span>
          </div>
        ) : null}

        <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-5">
          <fieldset>
            <legend className="text-sm font-medium text-[var(--hira-ink)]">
              Opportunity format
            </legend>
            <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label
                htmlFor="type-bounty"
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-[var(--hira-radius-control)] border p-3.5 transition-colors",
                  jobType === "BOUNTY"
                    ? "border-[var(--hira-ink)] bg-[var(--hira-subtle)]"
                    : "border-[var(--hira-border)] bg-[var(--hira-surface)] hover:border-[#A1A1AA]"
                )}
              >
                <input
                  id="type-bounty"
                  type="radio"
                  name="jobType"
                  value="BOUNTY"
                  checked={jobType === "BOUNTY"}
                  onChange={() => setJobType("BOUNTY")}
                  className="mt-1 h-4 w-4 shrink-0"
                />
                <span>
                  <span className="flex items-center gap-1.5 text-sm font-semibold text-[var(--hira-ink)]">
                    <Award className="h-4 w-4 text-[var(--hira-accent)]" aria-hidden="true" />
                    Bounty
                  </span>
                  <span className="mt-0.5 block text-xs text-[var(--hira-ink-secondary)]">
                    Review watermarked previews, select a winner, and unlock the master deliverable on payout.
                  </span>
                </span>
              </label>

              <label
                htmlFor="type-contract"
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-[var(--hira-radius-control)] border p-3.5 transition-colors",
                  jobType === "CONTRACT"
                    ? "border-[var(--hira-ink)] bg-[var(--hira-subtle)]"
                    : "border-[var(--hira-border)] bg-[var(--hira-surface)] hover:border-[#A1A1AA]"
                )}
              >
                <input
                  id="type-contract"
                  type="radio"
                  name="jobType"
                  value="CONTRACT"
                  checked={jobType === "CONTRACT"}
                  onChange={() => setJobType("CONTRACT")}
                  className="mt-1 h-4 w-4 shrink-0"
                />
                <span>
                  <span className="flex items-center gap-1.5 text-sm font-semibold text-[var(--hira-ink)]">
                    <Briefcase className="h-4 w-4" aria-hidden="true" />
                    Contract
                  </span>
                  <span className="mt-0.5 block text-xs text-[var(--hira-ink-secondary)]">
                    Receive proposals and portfolios, then hire with sequential milestones and direct contact.
                  </span>
                </span>
              </label>
            </div>
          </fieldset>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="opp-category"
                className="block text-sm font-medium text-[var(--hira-ink)]"
              >
                Category
              </label>
              <select
                id="opp-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as OpportunityCategory)}
                className="mt-1.5 flex min-h-12 w-full rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3.5 py-2.5 text-base text-[var(--hira-ink)]"
              >
                <option value="TECH">Tech (Engineering, Data, Security)</option>
                <option value="NON_TECH">Non-Tech (Design, Content, Ops, Growth)</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="opp-company"
                className="block text-sm font-medium text-[var(--hira-ink)]"
              >
                Company or team name
              </label>
              <Input
                id="opp-company"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="e.g. Northstar Labs"
                required
                className="mt-1.5"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="opp-title"
              className="block text-sm font-medium text-[var(--hira-ink)]"
            >
              Opportunity title
            </label>
            <Input
              id="opp-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                jobType === "BOUNTY"
                  ? "e.g. Design responsive onboarding illustrations"
                  : "e.g. Senior Full-Stack Engineer (Next.js + Postgres)"
              }
              required
              className="mt-1.5"
            />
          </div>

          <div>
            <label
              htmlFor="opp-description"
              className="block text-sm font-medium text-[var(--hira-ink)]"
            >
              Scope & deliverable expectations
            </label>
            <textarea
              id="opp-description"
              rows={5}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Outline requirements, evaluation criteria, and expected deliverable format."
              required
              className="mt-1.5 w-full rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3.5 py-2.5 text-sm leading-relaxed text-[var(--hira-ink)] placeholder:text-[var(--hira-ink-muted)] hover:border-[#A1A1AA]"
            />
          </div>

          <fieldset className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-4">
            <legend className="px-1 text-xs font-medium text-[var(--hira-ink-secondary)]">
              Budget & settlement asset
            </legend>
            <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="opp-budget"
                  className="block text-xs font-medium text-[var(--hira-ink)]"
                >
                  Amount
                </label>
                <Input
                  id="opp-budget"
                  type="text"
                  inputMode="decimal"
                  value={budgetAmount}
                  onChange={(e) => setBudgetAmount(e.target.value)}
                  placeholder="2500"
                  className="tabular-money mt-1.5"
                />
              </div>

              <div>
                <label
                  htmlFor="opp-chain"
                  className="block text-xs font-medium text-[var(--hira-ink)]"
                >
                  Network
                </label>
                <select
                  id="opp-chain"
                  value={chainId}
                  onChange={(e) => {
                    const nextChain = Number(e.target.value) as SupportedChainId;
                    setChainId(nextChain);
                    const nextTokens = getTokensForChain(nextChain);
                    if (!nextTokens.some((t) => t.symbol === tokenSymbol)) {
                      setTokenSymbol(nextTokens[0]?.symbol ?? "USDC");
                    }
                  }}
                  className="mt-1.5 flex min-h-12 w-full rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3 py-2.5 text-sm text-[var(--hira-ink)]"
                >
                  {CHAIN_LIST.map((chain) => (
                    <option key={chain.id} value={chain.id}>
                      {chain.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="opp-token"
                  className="block text-xs font-medium text-[var(--hira-ink)]"
                >
                  Asset
                </label>
                <select
                  id="opp-token"
                  value={tokenSymbol}
                  onChange={(e) =>
                    setTokenSymbol(e.target.value as SupportedTokenSymbol)
                  }
                  className="mt-1.5 flex min-h-12 w-full rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3 py-2.5 text-sm text-[var(--hira-ink)]"
                >
                  {availableTokens.map((token) => (
                    <option key={token.symbol} value={token.symbol}>
                      {token.symbol}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </fieldset>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="opp-tags"
                className="block text-sm font-medium text-[var(--hira-ink)]"
              >
                Tags <span className="font-normal text-[var(--hira-ink-muted)]">(comma separated)</span>
              </label>
              <Input
                id="opp-tags"
                value={tagsRaw}
                onChange={(e) => setTagsRaw(e.target.value)}
                placeholder="TypeScript, UI Design, Research"
                className="mt-1.5"
              />
            </div>

            <div>
              <label
                htmlFor="opp-deadline"
                className="block text-sm font-medium text-[var(--hira-ink)]"
              >
                Deadline <span className="font-normal text-[var(--hira-ink-muted)]">(optional)</span>
              </label>
              <Input
                id="opp-deadline"
                type="date"
                value={deadlineAt}
                onChange={(e) => setDeadlineAt(e.target.value)}
                className="mt-1.5"
              />
            </div>
          </div>

          {jobType === "BOUNTY" ? (
            <label
              htmlFor="opp-verify-funds"
              className="flex cursor-pointer items-start gap-3 rounded-[var(--hira-radius-control)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] p-4"
            >
              <input
                id="opp-verify-funds"
                type="checkbox"
                checked={verifyFunds}
                onChange={(e) => setVerifyFunds(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0"
              />
              <span className="text-sm">
                <span className="flex items-center gap-1.5 font-semibold text-[var(--hira-status-paid-fg)]">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  Verify funds (read-only balance check)
                </span>
                <span className="mt-1 block text-xs leading-relaxed text-[var(--hira-status-paid-fg)]">
                  Verifies your connected wallet holds at least the reward amount on {CHAIN_LIST.find((c) => c.id === chainId)?.name} to earn the Funds Verified badge. Zero funds are moved or locked.
                </span>
              </span>
            </label>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--hira-border)] pt-5">
            <p className="flex items-center gap-1.5 text-xs text-[var(--hira-ink-muted)]">
              <ShieldCheck className="h-4 w-4 text-[var(--hira-accent)]" aria-hidden="true" />
              Direct non-custodial payouts settle at a flat 0.3% fee.
            </p>
            <Button type="submit" variant="primary" size="lg" disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Publishing...
                </>
              ) : (
                "Publish Opportunity"
              )}
            </Button>
          </div>
        </form>
      </div>
    </NewOpportunityShell>
  );
}

export default function NewOpportunityPage() {
  const privyConfigured = usePrivyConfigured();
  if (!privyConfigured) {
    return (
      <NewOpportunityShell>
        <div className="rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 text-sm text-[var(--hira-ink-secondary)]">
          Configure Privy credentials in{" "}
          <code className="font-mono text-xs">.env.local</code> to post opportunities.
        </div>
      </NewOpportunityShell>
    );
  }
  return <NewOpportunityInner />;
}
