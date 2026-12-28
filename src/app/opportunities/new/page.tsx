"use client";

import { useEffect, useRef, useState } from "react";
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
import { useWalletAuthStatus } from "@/app/providers";
import { OpportunitiesHeader } from "@/components/opportunities/opportunities-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PublicFooter } from "@/components/ui/public-footer";
import { Select } from "@/components/ui/select";
import { SkipLink } from "@/components/ui/skip-link";
import { Textarea } from "@/components/ui/textarea";
import { TokenIcon } from "@/components/ui/token-icon";
import { CHAIN_LIST, type SupportedChainId } from "@/config/chains";
import {
  formatTokenOptionLabel,
  getTokensForChain,
  isRegionalToken,
  type SupportedTokenSymbol,
} from "@/config/tokens";
import type { OpportunityCategory, UserMode } from "@/db/schema";
import { useIdrxRate } from "@/hooks/use-idrx-rate";
import { formatUsdApproxFromIdrxInput } from "@/lib/fx-format";
import { readStoredWorkspaceMode } from "@/lib/workspace-mode";
import { parseTokenAmount } from "@/lib/money";
import { cn } from "@/lib/utils";

type NativeJobType = "BOUNTY" | "CONTRACT";

function NewOpportunityShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-[var(--hira-canvas)] text-[var(--hira-ink)]">
      <SkipLink />
      <OpportunitiesHeader activeRoute="new" returnTo="/opportunities/new" />
      <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
        <div className="mb-4">
          <Link
            href="/opportunities"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-[var(--hira-radius-control)] text-sm font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to opportunities
          </Link>
        </div>
        {children}
      </main>
      <PublicFooter maxWidth="6xl" />
    </div>
  );
}

const OPPORTUNITY_DRAFT_STORAGE_KEY = "hira_opportunity_draft_v1";

interface OpportunityFormDraft {
  jobType: NativeJobType;
  category: OpportunityCategory;
  title: string;
  companyName: string;
  description: string;
  tagsRaw: string;
  budgetAmount: string;
  chainId: SupportedChainId;
  tokenSymbol: SupportedTokenSymbol;
  deadlineAt: string;
  verifyFunds: boolean;
}

function NewOpportunityInner() {
  const router = useRouter();
  const { ready, authenticated, getAccessToken } = usePrivy();

  const [checkingAuth, setCheckingAuth] = useState(true);
  const [userMode, setUserMode] = useState<UserMode | null>(null);
  const [draftRestored, setDraftRestored] = useState(false);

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

  const draftLoadedRef = useRef(false);

  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(OPPORTUNITY_DRAFT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<OpportunityFormDraft>;
        const hasContent = Boolean(
          parsed.title?.trim() ||
            parsed.description?.trim() ||
            parsed.budgetAmount?.trim() ||
            parsed.tagsRaw?.trim()
        );
        if (hasContent) {
          if (parsed.jobType === "BOUNTY" || parsed.jobType === "CONTRACT") {
            setJobType(parsed.jobType);
          }
          if (parsed.category === "TECH" || parsed.category === "NON_TECH") {
            setCategory(parsed.category);
          }
          if (typeof parsed.title === "string") setTitle(parsed.title);
          if (typeof parsed.companyName === "string") setCompanyName(parsed.companyName);
          if (typeof parsed.description === "string") setDescription(parsed.description);
          if (typeof parsed.tagsRaw === "string") setTagsRaw(parsed.tagsRaw);
          if (typeof parsed.budgetAmount === "string") setBudgetAmount(parsed.budgetAmount);
          if (typeof parsed.chainId === "number") {
            const tokens = getTokensForChain(parsed.chainId as SupportedChainId);
            if (tokens.length > 0) {
              setChainId(parsed.chainId as SupportedChainId);
              if (
                typeof parsed.tokenSymbol === "string" &&
                tokens.some((t) => t.symbol === parsed.tokenSymbol)
              ) {
                setTokenSymbol(parsed.tokenSymbol as SupportedTokenSymbol);
              }
            }
          }
          if (typeof parsed.deadlineAt === "string") setDeadlineAt(parsed.deadlineAt);
          if (typeof parsed.verifyFunds === "boolean") setVerifyFunds(parsed.verifyFunds);
          setDraftRestored(true);
        }
      }
    } catch {
      // Ignore corrupt or unavailable sessionStorage.
    } finally {
      draftLoadedRef.current = true;
    }
  }, []);

  useEffect(() => {
    if (!draftLoadedRef.current) return;
    try {
      const hasContent = Boolean(
        title.trim() ||
          description.trim() ||
          budgetAmount.trim() ||
          tagsRaw.trim()
      );
      if (!hasContent) {
        window.sessionStorage.removeItem(OPPORTUNITY_DRAFT_STORAGE_KEY);
        return;
      }
      const draft: OpportunityFormDraft = {
        jobType,
        category,
        title,
        companyName,
        description,
        tagsRaw,
        budgetAmount,
        chainId,
        tokenSymbol,
        deadlineAt,
        verifyFunds,
      };
      window.sessionStorage.setItem(
        OPPORTUNITY_DRAFT_STORAGE_KEY,
        JSON.stringify(draft)
      );
    } catch {
      // Ignore storage quota errors.
    }
  }, [
    jobType,
    category,
    title,
    companyName,
    description,
    tagsRaw,
    budgetAmount,
    chainId,
    tokenSymbol,
    deadlineAt,
    verifyFunds,
  ]);

  function handleDiscardDraft() {
    setJobType("BOUNTY");
    setCategory("TECH");
    setTitle("");
    setDescription("");
    setTagsRaw("");
    setBudgetAmount("");
    setChainId(8453);
    setTokenSymbol("USDC");
    setDeadlineAt("");
    setVerifyFunds(true);
    setFieldErrors({});
    setFormError(null);
    setDraftRestored(false);
    try {
      window.sessionStorage.removeItem(OPPORTUNITY_DRAFT_STORAGE_KEY);
    } catch {
      // Ignore storage errors.
    }
  }

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    companyName?: string;
    title?: string;
    description?: string;
    budgetAmount?: string;
    deadlineAt?: string;
  }>({});

  const formErrorRef = useRef<HTMLDivElement>(null);
  const companyRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const descriptionRef = useRef<HTMLTextAreaElement>(null);
  const budgetRef = useRef<HTMLInputElement>(null);
  const deadlineRef = useRef<HTMLInputElement>(null);

  const todayLocalIso = (() => {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  })();

  const availableTokens = getTokensForChain(chainId);
  const isRegionalAsset = isRegionalToken(tokenSymbol);
  const { idrxPerUsd } = useIdrxRate(isRegionalAsset);
  const idrxUsdApprox = isRegionalAsset
    ? formatUsdApproxFromIdrxInput(budgetAmount, idrxPerUsd)
    : null;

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
          setUserMode(readStoredWorkspaceMode() ?? data.user.defaultMode);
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
    setFieldErrors({});

    const nextErrors: {
      companyName?: string;
      title?: string;
      description?: string;
      budgetAmount?: string;
      deadlineAt?: string;
    } = {};

    if (companyName.trim().length < 2) {
      nextErrors.companyName = "Enter your company or organization name.";
    }
    if (title.trim().length < 4) {
      nextErrors.title = "Enter a clear opportunity title (at least 4 characters).";
    }
    if (description.trim().length < 20) {
      nextErrors.description =
        "Provide a clear brief and acceptance expectations (at least 20 characters).";
    }

    const selectedToken = availableTokens.find((t) => t.symbol === tokenSymbol);
    const trimmedBudget = budgetAmount.trim();
    if (!selectedToken) {
      nextErrors.budgetAmount = "Select a supported settlement asset.";
    } else if (!trimmedBudget) {
      nextErrors.budgetAmount = "Enter a reward or target budget amount.";
    } else {
      try {
        const units = parseTokenAmount(trimmedBudget, selectedToken.decimals);
        if (units <= 0n) {
          nextErrors.budgetAmount = "Budget amount must be greater than zero.";
        }
      } catch {
        nextErrors.budgetAmount = `Enter a valid ${selectedToken.symbol} amount (up to ${selectedToken.decimals} decimals).`;
      }
    }

    let serializedDeadline: string | undefined;
    if (deadlineAt.trim()) {
      const localEndOfDay = new Date(`${deadlineAt.trim()}T23:59:59`);
      if (
        !Number.isFinite(localEndOfDay.getTime()) ||
        localEndOfDay.getTime() <= Date.now()
      ) {
        nextErrors.deadlineAt = "Deadline must be today or a future date.";
      } else {
        serializedDeadline = localEndOfDay.toISOString();
      }
    }

    const errorCount = Object.keys(nextErrors).length;
    if (errorCount > 0) {
      setFieldErrors(nextErrors);
      setFormError(
        errorCount === 1
          ? (Object.values(nextErrors)[0] ?? "Check the highlighted field.")
          : `Please fix the ${errorCount} highlighted fields below before publishing.`
      );
      if (nextErrors.companyName) companyRef.current?.focus();
      else if (nextErrors.title) titleRef.current?.focus();
      else if (nextErrors.description) descriptionRef.current?.focus();
      else if (nextErrors.budgetAmount) budgetRef.current?.focus();
      else if (nextErrors.deadlineAt) deadlineRef.current?.focus();
      else requestAnimationFrame(() => formErrorRef.current?.focus());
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
          deadlineAt: serializedDeadline,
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
        requestAnimationFrame(() => formErrorRef.current?.focus());
        return;
      }

      try {
        window.sessionStorage.removeItem(OPPORTUNITY_DRAFT_STORAGE_KEY);
      } catch {
        // Ignore storage errors.
      }
      router.push(`/opportunities/${data.opportunity.id}`);
    } catch {
      setFormError("Network error while publishing opportunity. Please try again.");
      setSubmitting(false);
      requestAnimationFrame(() => formErrorRef.current?.focus());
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
              Sign in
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
          Post an opportunity
        </h1>
        <p className="mt-1.5 text-sm text-[var(--hira-ink-secondary)]">
          Launch a bounty for preview-protected submissions or a contract for proposals and sequential milestones.
        </p>

        {draftRestored ? (
          <div
            role="status"
            className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-3.5 py-2 text-xs text-[var(--hira-ink-secondary)]"
          >
            <span>Restored your unsaved opportunity draft from this session.</span>
            <button
              type="button"
              onClick={handleDiscardDraft}
              className="inline-flex min-h-11 cursor-pointer items-center font-medium text-[var(--hira-ink)] underline"
            >
              Discard draft
            </button>
          </div>
        ) : null}

        {userMode === "TALENT" ? (
          <div className="mt-4 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-pending-border)] bg-[var(--hira-status-pending-bg)] px-3.5 py-2.5 text-xs text-[var(--hira-status-pending-fg)]">
            You are currently in Talent mode. You can still publish this opportunity now, or switch your default mode to Company in{" "}
            <Link href="/settings" className="font-semibold underline">
              Settings
            </Link>
            .
          </div>
        ) : null}

        {formError ? (
          <div
            ref={formErrorRef}
            tabIndex={-1}
            role="alert"
            className="mt-5 flex items-start gap-2.5 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] px-3.5 py-3 text-sm text-[var(--hira-status-error-fg)]"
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
                  "flex cursor-pointer items-start gap-3 rounded-[var(--hira-radius-control)] border p-3.5 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--hira-accent-text)]",
                  jobType === "BOUNTY"
                    ? "border-[var(--hira-ink)] bg-[var(--hira-subtle)]"
                    : "border-[var(--hira-border)] bg-[var(--hira-surface)] hover:border-[var(--hira-border-hover)]"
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
                  "flex cursor-pointer items-start gap-3 rounded-[var(--hira-radius-control)] border p-3.5 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--hira-accent-text)]",
                  jobType === "CONTRACT"
                    ? "border-[var(--hira-ink)] bg-[var(--hira-subtle)]"
                    : "border-[var(--hira-border)] bg-[var(--hira-surface)] hover:border-[var(--hira-border-hover)]"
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
              <Select
                id="opp-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as OpportunityCategory)}
                className="mt-1.5 min-h-12"
              >
                <option value="TECH">Tech (Engineering, Data, Security)</option>
                <option value="NON_TECH">Non-Tech (Design, Content, Ops, Growth)</option>
              </Select>
            </div>

            <div>
              <label
                htmlFor="opp-company"
                className="block text-sm font-medium text-[var(--hira-ink)]"
              >
                Company or team name
              </label>
              <Input
                ref={companyRef}
                id="opp-company"
                autoComplete="organization"
                value={companyName}
                aria-invalid={fieldErrors.companyName ? "true" : "false"}
                aria-describedby={
                  fieldErrors.companyName ? "opp-company-error" : undefined
                }
                onChange={(e) => {
                  setCompanyName(e.target.value);
                  if (fieldErrors.companyName) {
                    setFieldErrors((prev) => ({
                      ...prev,
                      companyName: undefined,
                    }));
                  }
                }}
                placeholder="Your company or team name"
                required
                className="mt-1.5"
              />
              {fieldErrors.companyName ? (
                <p
                  id="opp-company-error"
                  className="mt-1.5 text-xs text-[var(--hira-status-error-fg)]"
                >
                  {fieldErrors.companyName}
                </p>
              ) : null}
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
              ref={titleRef}
              id="opp-title"
              value={title}
              aria-invalid={fieldErrors.title ? "true" : "false"}
              aria-describedby={
                fieldErrors.title ? "opp-title-error" : undefined
              }
              onChange={(e) => {
                setTitle(e.target.value);
                if (fieldErrors.title) {
                  setFieldErrors((prev) => ({ ...prev, title: undefined }));
                }
              }}
              placeholder={
                jobType === "BOUNTY"
                  ? "e.g. Design responsive onboarding illustrations"
                  : "e.g. Senior Full-Stack Engineer (Next.js + Postgres)"
              }
              required
              className="mt-1.5"
            />
            {fieldErrors.title ? (
              <p
                id="opp-title-error"
                className="mt-1.5 text-xs text-[var(--hira-status-error-fg)]"
              >
                {fieldErrors.title}
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="opp-description"
              className="block text-sm font-medium text-[var(--hira-ink)]"
            >
              Scope & deliverable expectations
            </label>
            <Textarea
              ref={descriptionRef}
              id="opp-description"
              rows={5}
              value={description}
              aria-invalid={fieldErrors.description ? "true" : "false"}
              aria-describedby={
                fieldErrors.description ? "opp-description-error" : undefined
              }
              onChange={(e) => {
                setDescription(e.target.value);
                if (fieldErrors.description) {
                  setFieldErrors((prev) => ({
                    ...prev,
                    description: undefined,
                  }));
                }
              }}
              placeholder="Outline requirements, evaluation criteria, and expected deliverable format."
              required
              className="mt-1.5"
            />
            {fieldErrors.description ? (
              <p
                id="opp-description-error"
                className="mt-1.5 text-xs text-[var(--hira-status-error-fg)]"
              >
                {fieldErrors.description}
              </p>
            ) : null}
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
                  ref={budgetRef}
                  id="opp-budget"
                  type="text"
                  inputMode="decimal"
                  value={budgetAmount}
                  aria-invalid={fieldErrors.budgetAmount ? "true" : "false"}
                  aria-describedby={
                    fieldErrors.budgetAmount ? "opp-budget-error" : undefined
                  }
                  onChange={(e) => {
                    setBudgetAmount(e.target.value);
                    if (fieldErrors.budgetAmount) {
                      setFieldErrors((prev) => ({
                        ...prev,
                        budgetAmount: undefined,
                      }));
                    }
                  }}
                  placeholder="2500"
                  className="tabular-money mt-1.5"
                />
                {fieldErrors.budgetAmount ? (
                  <p
                    id="opp-budget-error"
                    className="mt-1.5 text-xs text-[var(--hira-status-error-fg)]"
                  >
                    {fieldErrors.budgetAmount}
                  </p>
                ) : null}
              </div>

              <div>
                <label
                  htmlFor="opp-chain"
                  className="block text-xs font-medium text-[var(--hira-ink)]"
                >
                  Network
                </label>
                <Select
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
                  className="mt-1.5 min-h-12"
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
                  htmlFor="opp-token"
                  className="block text-xs font-medium text-[var(--hira-ink)]"
                >
                  Asset
                </label>
                <div className="relative mt-1.5">
                  <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2">
                    <TokenIcon symbol={tokenSymbol} size={18} />
                  </span>
                  <Select
                    id="opp-token"
                    value={tokenSymbol}
                    onChange={(e) =>
                      setTokenSymbol(e.target.value as SupportedTokenSymbol)
                    }
                    className="min-h-12 pl-9"
                  >
                    {availableTokens.map((token) => (
                      <option key={token.symbol} value={token.symbol}>
                        {formatTokenOptionLabel(token)}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
            </div>
            {isRegionalAsset ? (
              <p className="mt-2.5 text-xs text-[var(--hira-ink-secondary)]">
                {idrxUsdApprox ? (
                  <>
                    Approx.{" "}
                    <span className="tabular-money font-semibold text-[var(--hira-accent-text)]">
                      {idrxUsdApprox} USD
                    </span>{" "}
                    ·{" "}
                  </>
                ) : null}
                IDRX is pegged to Indonesian Rupiah. Global payers can still
                settle using USDC, USDT, or DAI.
              </p>
            ) : null}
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
                ref={deadlineRef}
                id="opp-deadline"
                type="date"
                min={todayLocalIso}
                value={deadlineAt}
                aria-invalid={fieldErrors.deadlineAt ? "true" : "false"}
                aria-describedby={
                  fieldErrors.deadlineAt ? "opp-deadline-error" : undefined
                }
                onChange={(e) => {
                  setDeadlineAt(e.target.value);
                  if (fieldErrors.deadlineAt) {
                    setFieldErrors((prev) => ({ ...prev, deadlineAt: undefined }));
                  }
                }}
                className="mt-1.5"
              />
              {fieldErrors.deadlineAt ? (
                <p
                  id="opp-deadline-error"
                  className="mt-1.5 text-xs text-[var(--hira-status-error-fg)]"
                >
                  {fieldErrors.deadlineAt}
                </p>
              ) : null}
            </div>
          </div>

          {jobType === "BOUNTY" ? (
            <label
              htmlFor="opp-verify-funds"
              className="flex cursor-pointer items-start gap-3 rounded-[var(--hira-radius-control)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] p-4 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--hira-accent-text)]"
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
                  Verifies your connected wallet holds at least the reward amount on {CHAIN_LIST.find((c) => c.id === chainId)?.name} to earn the Funds verified badge. Zero funds are moved or locked.
                </span>
              </span>
            </label>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--hira-border)] pt-5">
            <p className="flex items-center gap-1.5 text-xs text-[var(--hira-ink-muted)]">
              <ShieldCheck className="h-4 w-4 text-[var(--hira-accent)]" aria-hidden="true" />
              Non-custodial payouts: 0% direct transfers · 0.3% swaps &amp; bridges.
            </p>
            <Button type="submit" variant="primary" size="lg" disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Publishing...
                </>
              ) : (
                "Publish opportunity"
              )}
            </Button>
          </div>
        </form>
      </div>
    </NewOpportunityShell>
  );
}

export default function NewOpportunityPage() {
  const walletAuthStatus = useWalletAuthStatus();

  if (walletAuthStatus === "loading") {
    return (
      <NewOpportunityShell>
        <div className="hira-card rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 sm:p-8">
          <h1 className="font-display text-2xl font-bold text-[var(--hira-ink)]">
            Post an opportunity
          </h1>
          <div className="mt-4 flex items-center gap-2 text-sm text-[var(--hira-ink-secondary)]">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            <span>Checking your session...</span>
          </div>
        </div>
      </NewOpportunityShell>
    );
  }

  if (walletAuthStatus === "unconfigured") {
    return (
      <NewOpportunityShell>
        <div className="rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 text-sm text-[var(--hira-ink-secondary)]">
          <h1 className="font-display text-2xl font-bold text-[var(--hira-ink)]">
            Post an opportunity
          </h1>
          <p className="mt-3">
            {process.env.NODE_ENV === "production" ? (
              "Posting opportunities is temporarily unavailable. Refresh the page or try again shortly."
            ) : (
              <>
                Configure Privy credentials in{" "}
                <code className="font-mono text-xs">.env.local</code> to post opportunities.
              </>
            )}
          </p>
        </div>
      </NewOpportunityShell>
    );
  }
  return <NewOpportunityInner />;
}
