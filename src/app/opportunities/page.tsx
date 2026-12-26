"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePrivy } from "@privy-io/react-auth";
import {
  ArrowUpRight,
  Bot,
  Briefcase,
  CheckCircle2,
  FilePlus2,
  Loader2,
  Menu,
  Plus,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { usePrivyConfigured } from "@/app/providers";
import { Button } from "@/components/ui/button";
import { HiraLogo } from "@/components/ui/hira-logo";
import { PublicFooter } from "@/components/ui/public-footer";
import { SkipLink } from "@/components/ui/skip-link";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { getTokenBySymbol } from "@/config/tokens";
import type {
  OpportunityCategory,
  OpportunityJobType,
  OpportunityOrigin,
} from "@/db/schema";
import { computeBentoSpans } from "@/lib/bento-layout";
import { formatTokenAmount } from "@/lib/money";
import { formatJobTypeLabel, pluralize } from "@/lib/status";
import { cn } from "@/lib/utils";

interface OpportunityFeedItem {
  id: string;
  origin: OpportunityOrigin;
  creatorId: string | null;
  sourceName: string;
  sourceUrl: string | null;
  title: string;
  companyName: string;
  description: string;
  category: OpportunityCategory;
  jobType: OpportunityJobType;
  tags: string[];
  compensationText: string | null;
  budgetUnits: string | null;
  budgetChainId?: number | null;
  budgetTokenSymbol?: string | null;
  budgetDecimals?: number | null;
  fundsVerified: boolean;
  deadlineAt: string | null;
  publishedAt: string | null;
  status: string;
  reputation: {
    paidCount: number;
    totalBounties: number;
  };
}

interface DarkActionCardSpec {
  id: string;
  title: string;
  description: string;
  ctaLabel: string;
  href: string;
  icon: "invoice" | "telegram" | "agent";
}

const DARK_ACTION_CARDS: readonly DarkActionCardSpec[] = [
  {
    id: "dark-invoice",
    title: "Create a cross-border invoice",
    description:
      "Bill global clients with sequential milestones and payment-gated deliverable handover.",
    ctaLabel: "New invoice",
    href: "/invoices/new",
    icon: "invoice",
  },
  {
    id: "dark-telegram",
    title: "Connect Telegram settlement alerts",
    description:
      "Get a Telegram message as soon as an invoice or milestone settles.",
    ctaLabel: "Connect Telegram",
    href: "/settings?tab=telegram",
    icon: "telegram",
  },
  {
    id: "dark-agent",
    title: "Connect your AI agent",
    description:
      "Issue scoped read-and-draft keys so your assistant can scan roles and prepare invoice drafts.",
    ctaLabel: "Connect AI agent",
    href: "/settings?tab=agent",
    icon: "agent",
  },
];

const CATEGORY_OPTIONS: readonly { value: "ALL" | OpportunityCategory; label: string }[] = [
  { value: "ALL", label: "All" },
  { value: "TECH", label: "Tech" },
  { value: "NON_TECH", label: "Non-Tech" },
];

const JOB_TYPE_OPTIONS: readonly { value: "ALL" | OpportunityJobType; label: string }[] = [
  { value: "ALL", label: "All" },
  { value: "BOUNTY", label: "Bounty" },
  { value: "CONTRACT", label: "Contract" },
  { value: "FREELANCE", label: "Freelance" },
  { value: "REMOTE", label: "Remote" },
];

const ORIGIN_OPTIONS: readonly { value: "ALL" | OpportunityOrigin; label: string }[] = [
  { value: "ALL", label: "All" },
  { value: "NATIVE", label: "On Hira" },
  { value: "EXTERNAL", label: "External boards" },
];

function formatCompensation(item: OpportunityFeedItem): string {
  if (item.compensationText && item.compensationText.trim().length > 0) {
    return item.compensationText;
  }
  if (item.budgetUnits) {
    const tokenFromConfig =
      item.budgetChainId && item.budgetTokenSymbol
        ? getTokenBySymbol(item.budgetChainId, item.budgetTokenSymbol)
        : undefined;
    const decimals =
      typeof item.budgetDecimals === "number" && item.budgetDecimals >= 0
        ? item.budgetDecimals
        : tokenFromConfig
          ? tokenFromConfig.decimals
          : item.budgetTokenSymbol === "IDRX"
            ? 2
            : item.budgetTokenSymbol === "DAI"
              ? 18
              : 6;
    const maxFractionDigits = item.budgetTokenSymbol === "IDRX" ? 0 : 2;
    const formatted = formatTokenAmount(
      item.budgetUnits,
      decimals,
      maxFractionDigits
    );
    return item.budgetTokenSymbol
      ? `${formatted} ${item.budgetTokenSymbol}`
      : `$${formatted}`;
  }
  return "Open rate";
}

function HeaderSessionLinks({
  className,
  onNavigate,
}: {
  className?: string;
  onNavigate?: () => void;
}) {
  const { ready, authenticated } = usePrivy();
  if (ready && authenticated) {
    return (
      <Link
        href="/dashboard"
        onClick={onNavigate}
        className={cn(
          "inline-flex min-h-11 items-center justify-center rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3.5 py-2 text-sm font-medium text-[var(--hira-ink)] transition-colors hover:bg-[var(--hira-subtle)]",
          className
        )}
      >
        Dashboard
      </Link>
    );
  }
  return (
    <Link
      href="/auth?returnTo=/opportunities"
      onClick={onNavigate}
      className={cn(
        "inline-flex min-h-11 items-center justify-center rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3.5 py-2 text-sm font-medium text-[var(--hira-ink)] transition-colors hover:bg-[var(--hira-subtle)]",
        className
      )}
    >
      Sign in
    </Link>
  );
}

const MD_SPAN_CLASS: Record<6 | 12, string> = {
  6: "md:col-span-6",
  12: "md:col-span-12",
};

const LG_SPAN_CLASS: Record<4 | 6 | 12, string> = {
  4: "lg:col-span-4",
  6: "lg:col-span-6",
  12: "lg:col-span-12",
};

type FeedEntry =
  | { kind: "opportunity"; item: OpportunityFeedItem }
  | { kind: "action"; card: DarkActionCardSpec; key: string };

const PAGE_SIZE = 24;

export default function OpportunitiesPage() {
  const privyConfigured = usePrivyConfigured();

  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [category, setCategory] = useState<"ALL" | OpportunityCategory>("ALL");
  const [jobType, setJobType] = useState<"ALL" | OpportunityJobType>("ALL");
  const [origin, setOrigin] = useState<"ALL" | OpportunityOrigin>("ALL");

  const [opportunities, setOpportunities] = useState<OpportunityFeedItem[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const mobileMenuTriggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMobileMenuOpen(false);
        mobileMenuTriggerRef.current?.focus();
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [mobileMenuOpen]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const buildFeedParams = useCallback(
    (offset: number) => {
      const params = new URLSearchParams();
      if (category !== "ALL") params.set("category", category);
      if (jobType !== "ALL") params.set("jobType", jobType);
      if (origin !== "ALL") params.set("origin", origin);
      if (debouncedQuery) params.set("q", debouncedQuery);
      params.set("limit", String(PAGE_SIZE));
      if (offset > 0) params.set("offset", String(offset));
      return params;
    },
    [category, jobType, origin, debouncedQuery]
  );

  const feedRequestIdRef = useRef(0);
  const feedAbortRef = useRef<AbortController | null>(null);

  const fetchOpportunities = useCallback(async () => {
    feedAbortRef.current?.abort();
    const controller = new AbortController();
    feedAbortRef.current = controller;
    const requestId = ++feedRequestIdRef.current;

    setLoading(true);
    setError(null);
    setLoadMoreError(null);
    try {
      const params = buildFeedParams(0);

      const res = await fetch(`/api/opportunities?${params.toString()}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      const data = (await res.json()) as {
        opportunities?: OpportunityFeedItem[];
        hasMore?: boolean;
        error?: string;
      };
      if (controller.signal.aborted || requestId !== feedRequestIdRef.current) {
        return;
      }
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to load opportunities.");
      }
      const nextItems = data.opportunities ?? [];
      setOpportunities(nextItems);
      setHasMore(
        typeof data.hasMore === "boolean"
          ? data.hasMore
          : nextItems.length >= PAGE_SIZE
      );
    } catch (err) {
      if (controller.signal.aborted || requestId !== feedRequestIdRef.current) {
        return;
      }
      setError(
        err instanceof Error ? err.message : "Unable to load opportunities."
      );
    } finally {
      if (requestId === feedRequestIdRef.current) {
        setLoading(false);
      }
    }
  }, [buildFeedParams]);

  const handleLoadMore = useCallback(async () => {
    if (loadingMore || !hasMore) return;
    const activeFeedId = feedRequestIdRef.current;
    setLoadingMore(true);
    setLoadMoreError(null);
    try {
      const params = buildFeedParams(opportunities.length);
      const res = await fetch(`/api/opportunities?${params.toString()}`, {
        cache: "no-store",
      });
      const data = (await res.json()) as {
        opportunities?: OpportunityFeedItem[];
        hasMore?: boolean;
        error?: string;
      };
      if (activeFeedId !== feedRequestIdRef.current) {
        return;
      }
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to load more opportunities.");
      }
      const incoming = data.opportunities ?? [];
      setOpportunities((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        const unique = incoming.filter((item) => !seen.has(item.id));
        return [...prev, ...unique];
      });
      setHasMore(
        typeof data.hasMore === "boolean"
          ? data.hasMore
          : incoming.length >= PAGE_SIZE
      );
    } catch (err) {
      if (activeFeedId !== feedRequestIdRef.current) {
        return;
      }
      setLoadMoreError(
        err instanceof Error ? err.message : "Unable to load more opportunities."
      );
    } finally {
      if (activeFeedId === feedRequestIdRef.current) {
        setLoadingMore(false);
      }
    }
  }, [buildFeedParams, hasMore, loadingMore, opportunities.length]);

  useEffect(() => {
    void fetchOpportunities();
    return () => {
      feedAbortRef.current?.abort();
    };
  }, [fetchOpportunities]);

  const feedEntries = useMemo<FeedEntry[]>(() => {
    if (opportunities.length === 0) return [];
    const result: FeedEntry[] = [];
    let actionIndex = 0;

    opportunities.forEach((item, index) => {
      result.push({ kind: "opportunity", item });
      const position = index + 1;
      const shouldInject =
        (position === 6 || (position > 6 && (position - 6) % 7 === 0)) &&
        index < opportunities.length - 1;
      if (shouldInject) {
        const card = DARK_ACTION_CARDS[actionIndex % DARK_ACTION_CARDS.length];
        if (card) {
          result.push({
            kind: "action",
            card,
            key: `${card.id}-${position}`,
          });
          actionIndex += 1;
        }
      }
    });

    const tailCard = DARK_ACTION_CARDS[0];
    if (actionIndex === 0 && opportunities.length >= 2 && tailCard) {
      result.push({ kind: "action", card: tailCard, key: `${tailCard.id}-tail` });
    }

    return result;
  }, [opportunities]);

  const feedSpans = useMemo(
    () =>
      computeBentoSpans(
        feedEntries.map((entry) => ({
          preferWide:
            entry.kind === "opportunity" && entry.item.jobType === "BOUNTY",
        }))
      ),
    [feedEntries]
  );

  const activeFilterCount =
    (category !== "ALL" ? 1 : 0) +
    (jobType !== "ALL" ? 1 : 0) +
    (origin !== "ALL" ? 1 : 0);

  const hasActiveFilters = activeFilterCount > 0 || debouncedQuery.length > 0;

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--hira-canvas)] text-[var(--hira-ink)]">
      <SkipLink />

      <header className="border-b border-[var(--hira-border)] bg-[var(--hira-surface)]">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-3 sm:gap-4 sm:px-6">
          <div className="flex items-center gap-2.5 sm:gap-6">
            <button
              ref={mobileMenuTriggerRef}
              type="button"
              aria-label={
                mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"
              }
              aria-expanded={mobileMenuOpen}
              aria-controls="opportunities-mobile-nav"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3 text-xs font-medium text-[var(--hira-ink)] transition-colors hover:bg-[var(--hira-subtle)] md:hidden"
            >
              {mobileMenuOpen ? (
                <X className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Menu className="h-4 w-4" aria-hidden="true" />
              )}
              <span>Menu</span>
            </button>

            <Link
              href="/"
              aria-label="Hira home"
              className="inline-flex min-h-11 items-center"
            >
              <HiraLogo size={28} priority />
            </Link>

            <nav aria-label="Primary" className="hidden items-center gap-5 md:flex">
              <Link
                href="/opportunities"
                aria-current="page"
                className="inline-flex min-h-11 items-center text-sm font-semibold text-[var(--hira-ink)]"
              >
                Opportunities
              </Link>
              <Link
                href="/invoices"
                className="inline-flex min-h-11 items-center text-sm font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
              >
                Invoices
              </Link>
              <Link
                href="/settings?tab=agent"
                className="inline-flex min-h-11 items-center text-sm font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
              >
                AI agent
              </Link>
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <ThemeToggle variant="compact" className="hidden md:inline-flex" />
            {privyConfigured ? (
              <HeaderSessionLinks className="hidden sm:inline-flex" />
            ) : (
              <Link
                href="/auth?returnTo=/opportunities"
                className="hidden min-h-11 items-center rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3.5 py-2 text-sm font-medium text-[var(--hira-ink)] transition-colors hover:bg-[var(--hira-subtle)] sm:inline-flex"
              >
                Sign in
              </Link>
            )}
            <Link
              href="/opportunities/new"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-3 py-2 text-sm font-medium text-[var(--hira-cta-text)] transition-colors hover:bg-[var(--hira-cta-hover)] sm:px-4"
            >
              <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="sm:hidden">Post</span>
              <span className="hidden sm:inline">Post opportunity</span>
            </Link>
          </div>
        </div>

        {mobileMenuOpen ? (
          <nav
            id="opportunities-mobile-nav"
            aria-label="Mobile navigation"
            className="border-t border-[var(--hira-border)] bg-[var(--hira-surface)] px-4 py-3 md:hidden"
          >
            <ul className="space-y-1">
              <li>
                <Link
                  href="/opportunities"
                  aria-current="page"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex min-h-11 items-center justify-between rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-subtle)] px-3 text-sm font-semibold text-[var(--hira-ink)]"
                >
                  <span>Opportunities</span>
                  <span
                    className="h-1.5 w-1.5 rounded-full bg-[var(--hira-accent)]"
                    aria-hidden="true"
                  />
                </Link>
              </li>
              <li>
                <Link
                  href="/invoices"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex min-h-11 items-center rounded-[var(--hira-radius-control)] border border-transparent px-3 text-sm font-medium text-[var(--hira-ink-secondary)] hover:bg-[var(--hira-subtle)]/70 hover:text-[var(--hira-ink)]"
                >
                  Invoices
                </Link>
              </li>
              <li>
                <Link
                  href="/settings?tab=agent"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex min-h-11 items-center rounded-[var(--hira-radius-control)] border border-transparent px-3 text-sm font-medium text-[var(--hira-ink-secondary)] hover:bg-[var(--hira-subtle)]/70 hover:text-[var(--hira-ink)]"
                >
                  AI agent
                </Link>
              </li>
            </ul>

            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--hira-border)] pt-3">
              {privyConfigured ? (
                <HeaderSessionLinks
                  className="flex-1 sm:hidden"
                  onNavigate={() => setMobileMenuOpen(false)}
                />
              ) : (
                <Link
                  href="/auth?returnTo=/opportunities"
                  onClick={() => setMobileMenuOpen(false)}
                  className="inline-flex min-h-11 flex-1 items-center justify-center rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3.5 py-2 text-sm font-medium text-[var(--hira-ink)] hover:bg-[var(--hira-subtle)] sm:hidden"
                >
                  Sign in
                </Link>
              )}
              <ThemeToggle variant="compact" className="flex-1 justify-center" />
            </div>
          </nav>
        ) : null}
      </header>

      <main id="main-content" tabIndex={-1} className="flex-1">
        <section className="mx-auto max-w-6xl px-4 pt-6 pb-4 sm:px-6 sm:pt-8 sm:pb-5">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--hira-ink)] sm:text-4xl">
                Global opportunities
              </h1>
              <p className="mt-1.5 max-w-[65ch] text-sm text-[var(--hira-ink-secondary)] sm:text-base">
                Bounties with optional proof of funds, milestone contracts settled on Hira, and remote roles aggregated from RemoteOK, Remotive, and WeWorkRemotely.
              </p>
            </div>
            <p className="tabular-money text-xs font-medium text-[var(--hira-ink-muted)]">
              {loading
                ? "Loading feed..."
                : hasMore
                  ? `Showing ${opportunities.length}+ active listings`
                  : pluralize(opportunities.length, "active listing")}
            </p>
          </div>
        </section>

        <div className="border-y border-[var(--hira-border)] bg-[var(--hira-surface)]/95 md:sticky md:top-0 md:z-20 md:backdrop-blur-sm">
          <search className="mx-auto max-w-6xl px-4 py-2.5 sm:px-6">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setDebouncedQuery(searchInput.trim());
              }}
              className="flex flex-col gap-2.5"
            >
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex items-center gap-2 lg:flex-1 lg:max-w-sm">
                  <div className="relative flex-1">
                    <Search
                      className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--hira-ink-muted)]"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      aria-label="Search opportunities"
                      value={searchInput}
                      onChange={(e) => setSearchInput(e.target.value)}
                      placeholder="Search titles, skills, or companies..."
                      className="min-h-11 w-full rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] py-2 pr-3.5 pl-10 text-base md:text-sm text-[var(--hira-ink)] placeholder:text-[var(--hira-ink-muted)] hover:border-[var(--hira-border-hover)]"
                    />
                  </div>

                  <button
                    type="button"
                    aria-expanded={mobileFiltersOpen}
                    aria-controls="opportunities-filter-panel"
                    onClick={() => setMobileFiltersOpen((prev) => !prev)}
                    className={cn(
                      "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-[var(--hira-radius-control)] border px-3 text-xs font-medium transition-colors md:hidden",
                      mobileFiltersOpen || activeFilterCount > 0
                        ? "border-[var(--hira-ink)] bg-[var(--hira-subtle)] text-[var(--hira-ink)]"
                        : "border-[var(--hira-border)] bg-[var(--hira-surface)] text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
                    )}
                  >
                    <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                    <span>Filters</span>
                    {activeFilterCount > 0 ? (
                      <span className="tabular-money inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--hira-cta-bg)] px-1.5 text-[11px] font-semibold text-[var(--hira-cta-text)]">
                        {activeFilterCount}
                      </span>
                    ) : null}
                  </button>
                </div>

                <div
                  id="opportunities-filter-panel"
                  className={cn(
                    "flex-col gap-3 md:flex lg:flex-row lg:items-center",
                    mobileFiltersOpen ? "flex" : "hidden"
                  )}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <div
                      role="group"
                      aria-label="Category filter"
                      className="inline-flex flex-wrap gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-1"
                    >
                      {CATEGORY_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          aria-pressed={category === opt.value}
                          onClick={() => setCategory(opt.value)}
                          className={cn(
                            "min-h-11 cursor-pointer rounded-[6px] px-3 text-xs font-medium transition-colors",
                            category === opt.value
                              ? "bg-[var(--hira-cta-bg)] text-[var(--hira-cta-text)]"
                              : "text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    <div
                      role="group"
                      aria-label="Origin filter"
                      className="inline-flex flex-wrap gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-1"
                    >
                      {ORIGIN_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          aria-pressed={origin === opt.value}
                          onClick={() => setOrigin(opt.value)}
                          className={cn(
                            "min-h-11 cursor-pointer rounded-[6px] px-3 text-xs font-medium transition-colors",
                            origin === opt.value
                              ? "bg-[var(--hira-cta-bg)] text-[var(--hira-cta-text)]"
                              : "text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <div
                className={cn(
                  "flex-wrap items-center justify-between gap-2 md:flex",
                  mobileFiltersOpen ? "flex" : "hidden"
                )}
              >
                <div
                  role="group"
                  aria-label="Work type filter"
                  className="flex flex-wrap items-center gap-2"
                >
                  {JOB_TYPE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={jobType === opt.value}
                      onClick={() => setJobType(opt.value)}
                      className={cn(
                        "min-h-11 cursor-pointer rounded-[var(--hira-radius-pill)] border px-3.5 text-xs font-medium transition-colors",
                        jobType === opt.value
                          ? "border-[var(--hira-cta-bg)] bg-[var(--hira-cta-bg)] text-[var(--hira-cta-text)]"
                          : "border-[var(--hira-border)] bg-[var(--hira-surface)] text-[var(--hira-ink-secondary)] hover:border-[var(--hira-border-hover)] hover:text-[var(--hira-ink)]"
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {hasActiveFilters ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchInput("");
                      setDebouncedQuery("");
                      setCategory("ALL");
                      setJobType("ALL");
                      setOrigin("ALL");
                    }}
                    className="min-h-11 cursor-pointer rounded-[var(--hira-radius-control)] px-2.5 text-xs font-medium text-[var(--hira-ink-secondary)] underline hover:text-[var(--hira-ink)]"
                  >
                    Reset filters
                  </button>
                ) : null}
              </div>
            </form>
          </search>
        </div>

        <div
          id="opportunities-feed"
          className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8"
        >
          {error ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-4 rounded-[var(--hira-radius-card)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] p-5 text-sm text-[var(--hira-status-error-fg)]"
            >
              <span>{error}</span>
              <Button variant="outline" size="sm" onClick={() => void fetchOpportunities()}>
                Try again
              </Button>
            </div>
          ) : null}

          {loading ? (
            <div className="grid grid-cols-12 gap-4" aria-busy="true" aria-label="Loading opportunities">
              {[0, 1, 2, 3, 4].map((idx) => (
                <div
                  key={idx}
                  className={cn(
                    "col-span-12 h-52 animate-pulse rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5",
                    idx < 2
                      ? "md:col-span-6 lg:col-span-6"
                      : idx === 4
                        ? "md:col-span-12 lg:col-span-4"
                        : "md:col-span-6 lg:col-span-4"
                  )}
                />
              ))}
            </div>
          ) : !error && feedEntries.length === 0 ? (
            <div className="rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-10 text-center">
              <Briefcase
                className="mx-auto h-8 w-8 text-[var(--hira-ink-muted)]"
                aria-hidden="true"
              />
              <h2 className="mt-3 font-display text-lg font-semibold text-[var(--hira-ink)]">
                No matching opportunities found
              </h2>
              <p className="mt-1 text-sm text-[var(--hira-ink-secondary)]">
                Try widening your filters or post a new bounty or contract directly on Hira.
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                {hasActiveFilters ? (
                  <Button
                    variant="outline"
                    onClick={() => {
                      setSearchInput("");
                      setDebouncedQuery("");
                      setCategory("ALL");
                      setJobType("ALL");
                      setOrigin("ALL");
                    }}
                  >
                    Clear filters
                  </Button>
                ) : null}
                <Link
                  href="/opportunities/new"
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-4 py-2 text-sm font-medium text-[var(--hira-cta-text)] hover:bg-[var(--hira-cta-hover)]"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Post opportunity
                </Link>
              </div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-12 gap-4">
                {feedEntries.map((entry, idx) => {
                const span = feedSpans[idx] ?? { mdSpan: 6, lgSpan: 4 };
                const spanClasses = cn(
                  "col-span-12",
                  MD_SPAN_CLASS[span.mdSpan],
                  LG_SPAN_CLASS[span.lgSpan]
                );

                if (entry.kind === "action") {
                  const ActionIcon =
                    entry.card.icon === "invoice"
                      ? FilePlus2
                      : entry.card.icon === "telegram"
                        ? Send
                        : Bot;

                  return (
                    <aside
                      key={entry.key}
                      className={cn(
                        "flex flex-col justify-between rounded-[var(--hira-radius-card)] border border-[var(--hira-promo-border)] bg-[var(--hira-promo-bg)] p-5 text-[var(--hira-promo-fg)]",
                        spanClasses
                      )}
                    >
                      <div>
                        <div className="inline-flex h-9 w-9 items-center justify-center rounded-[var(--hira-radius-control)] bg-[var(--hira-promo-surface)] text-[var(--hira-promo-accent)]">
                          <ActionIcon className="h-4 w-4" aria-hidden="true" />
                        </div>
                        <h2 className="mt-4 font-display text-lg font-semibold text-[var(--hira-promo-fg)]">
                          {entry.card.title}
                        </h2>
                        <p className="mt-1.5 text-sm leading-relaxed text-[var(--hira-promo-muted)]">
                          {entry.card.description}
                        </p>
                      </div>
                      <div className="mt-5">
                        <Link
                          href={entry.card.href}
                          className="inline-flex min-h-11 w-full items-center justify-center rounded-[var(--hira-radius-control)] bg-[var(--hira-promo-cta-bg)] px-4 py-2 text-sm font-medium text-[var(--hira-promo-cta-fg)] transition-colors hover:bg-[var(--hira-promo-cta-hover)]"
                        >
                          {entry.card.ctaLabel}
                        </Link>
                      </div>
                    </aside>
                  );
                }

                const { item } = entry;
                const isBounty = item.jobType === "BOUNTY";
                const isNative = item.origin === "NATIVE";
                const compensation = formatCompensation(item);

                return (
                  <article
                    key={item.id}
                    className={cn(
                      "hira-card hira-card-interactive flex flex-col justify-between rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5",
                      spanClasses
                    )}
                  >
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-[var(--hira-radius-pill)] border border-[var(--hira-border)] bg-[var(--hira-subtle)] px-2.5 py-0.5 text-xs font-medium text-[var(--hira-ink)]">
                            {formatJobTypeLabel(item.jobType)}
                          </span>
                          <span className="rounded-[var(--hira-radius-pill)] border border-[var(--hira-border)] px-2.5 py-0.5 text-xs font-medium text-[var(--hira-ink-secondary)]">
                            {item.category === "TECH" ? "Tech" : "Non-Tech"}
                          </span>
                          <span className="rounded-[var(--hira-radius-pill)] bg-[var(--hira-subtle)] px-2.5 py-0.5 text-xs text-[var(--hira-ink-secondary)]">
                            {isNative ? "On Hira" : item.sourceName}
                          </span>
                        </div>

                        {item.fundsVerified ? (
                          <span className="inline-flex items-center gap-1 rounded-[var(--hira-radius-pill)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] px-2.5 py-0.5 text-xs font-medium text-[var(--hira-status-paid-fg)]">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Funds verified
                          </span>
                        ) : null}
                      </div>

                      <div className="mt-4 flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-medium text-[var(--hira-ink-secondary)]">
                            {item.companyName}
                          </p>
                          <h2 className="mt-1 line-clamp-2 font-display text-lg font-semibold leading-snug text-[var(--hira-ink)]">
                            <Link
                              href={`/opportunities/${item.id}`}
                              className="hover:underline"
                            >
                              {item.title}
                            </Link>
                          </h2>
                        </div>

                        {isBounty ? (
                          <div className="shrink-0 text-right">
                            <p className="tabular-money text-xl font-bold text-[var(--hira-accent-text)]">
                              {compensation}
                            </p>
                            {isNative ? (
                              <p className="tabular-money mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-[var(--hira-ink-secondary)]">
                                <ShieldCheck
                                  className="h-3.5 w-3.5 text-[var(--hira-accent)]"
                                  aria-hidden="true"
                                />
                                {item.reputation.totalBounties > 0
                                  ? `Paid ${item.reputation.paidCount}/${item.reputation.totalBounties}`
                                  : "New poster"}
                              </p>
                            ) : null}
                          </div>
                        ) : null}
                      </div>

                      {!isBounty ? (
                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                          <p className="tabular-money text-sm font-semibold text-[var(--hira-ink)]">
                            {compensation}
                          </p>
                          {isNative && item.reputation.totalBounties > 0 ? (
                            <p className="tabular-money text-xs text-[var(--hira-ink-secondary)]">
                              Paid {item.reputation.paidCount}/{item.reputation.totalBounties}
                            </p>
                          ) : null}
                        </div>
                      ) : null}

                      {item.tags.length > 0 ? (
                        <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Tags">
                          {item.tags.slice(0, 4).map((tag) => (
                            <li
                              key={tag}
                              className="rounded-[6px] bg-[var(--hira-subtle)] px-2 py-0.5 text-xs text-[var(--hira-ink-secondary)]"
                            >
                              {tag}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>

                    <div
                      className={cn(
                        "mt-5 flex items-center gap-2 border-t border-[var(--hira-border)] pt-3",
                        !isNative && item.sourceUrl ? "justify-between" : "justify-end"
                      )}
                    >
                      {!isNative && item.sourceUrl ? (
                        <Link
                          href={`/opportunities/${item.id}`}
                          className="inline-flex min-h-11 items-center text-xs font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)] hover:underline"
                        >
                          View details
                        </Link>
                      ) : null}

                      {isNative ? (
                        <Link
                          href={`/opportunities/${item.id}`}
                          className="inline-flex min-h-11 items-center rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-3.5 py-2 text-xs font-medium text-[var(--hira-cta-text)] transition-colors hover:bg-[var(--hira-cta-hover)]"
                        >
                          {isBounty ? "Submit work" : "Send proposal"}
                        </Link>
                      ) : item.sourceUrl ? (
                        <a
                          href={item.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3.5 py-2 text-xs font-medium text-[var(--hira-ink)] transition-colors hover:bg-[var(--hira-subtle)]"
                        >
                          <span>Apply</span>
                          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </a>
                      ) : (
                        <Link
                          href={`/opportunities/${item.id}`}
                          className="inline-flex min-h-11 items-center rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3.5 py-2 text-xs font-medium text-[var(--hira-ink)] transition-colors hover:bg-[var(--hira-subtle)]"
                        >
                          View details
                        </Link>
                      )}
                    </div>
                  </article>
                );
              })}
              </div>

              {loadMoreError ? (
                <div
                  role="alert"
                  className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] px-4 py-3 text-sm text-[var(--hira-status-error-fg)]"
                >
                  <span>{loadMoreError}</span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void handleLoadMore()}
                  >
                    Try again
                  </Button>
                </div>
              ) : null}

              {hasMore ? (
                <div className="mt-8 flex justify-center">
                  <Button
                    variant="outline"
                    size="lg"
                    disabled={loadingMore}
                    onClick={() => void handleLoadMore()}
                  >
                    {loadingMore ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        Loading more...
                      </>
                    ) : (
                      "Load more opportunities"
                    )}
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </div>
      </main>

      <PublicFooter maxWidth="6xl" />
    </div>
  );
}
