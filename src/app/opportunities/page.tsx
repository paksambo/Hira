"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePrivy } from "@privy-io/react-auth";
import {
  ArrowRight,
  ArrowUpRight,
  Bot,
  Briefcase,
  CheckCircle2,
  FilePlus2,
  Plus,
  Search,
  Send,
  ShieldCheck,
} from "lucide-react";
import { usePrivyConfigured } from "@/app/providers";
import { Button } from "@/components/ui/button";
import { HiraLogo } from "@/components/ui/hira-logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import type {
  OpportunityCategory,
  OpportunityJobType,
  OpportunityOrigin,
} from "@/db/schema";
import { formatTokenAmount } from "@/lib/money";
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
    title: "Create a 0.3% Cross-Border Invoice",
    description:
      "Bill global clients with sequential milestones and payment-gated deliverable handover.",
    ctaLabel: "New Invoice",
    href: "/invoices/new",
    icon: "invoice",
  },
  {
    id: "dark-telegram",
    title: "Connect Instant Telegram Alerts",
    description:
      "Get notified immediately when client settlements clear or new bounties match your stack.",
    ctaLabel: "Connect Telegram",
    href: "/settings",
    icon: "telegram",
  },
  {
    id: "dark-agent",
    title: "Connect Your AI Agent (SKILL.md)",
    description:
      "Issue scoped read-and-draft keys so your assistant can scan roles and prepare invoice drafts.",
    ctaLabel: "Configure Agent",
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
  { value: "NATIVE", label: "Native on Hira" },
  { value: "EXTERNAL", label: "External" },
];

function formatCompensation(item: OpportunityFeedItem): string {
  if (item.compensationText && item.compensationText.trim().length > 0) {
    return item.compensationText;
  }
  if (item.budgetUnits) {
    const decimals =
      typeof item.budgetDecimals === "number" && item.budgetDecimals >= 0
        ? item.budgetDecimals
        : item.budgetUnits.length >= 18
          ? 18
          : 6;
    const formatted = formatTokenAmount(item.budgetUnits, decimals, 2);
    return item.budgetTokenSymbol
      ? `${formatted} ${item.budgetTokenSymbol}`
      : `$${formatted}`;
  }
  return "Open rate";
}

function formatJobTypeLabel(jobType: OpportunityJobType): string {
  switch (jobType) {
    case "BOUNTY":
      return "Bounty";
    case "CONTRACT":
      return "Contract";
    case "FREELANCE":
      return "Freelance";
    case "REMOTE":
      return "Remote";
  }
}

function HeaderSessionLinks() {
  const { ready, authenticated } = usePrivy();
  if (ready && authenticated) {
    return (
      <Link
        href="/dashboard"
        className="inline-flex min-h-11 items-center rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3.5 py-2 text-sm font-medium text-[var(--hira-ink)] transition-colors hover:bg-[var(--hira-subtle)]"
      >
        Dashboard
      </Link>
    );
  }
  return (
    <Link
      href="/auth?returnTo=/opportunities"
      className="inline-flex min-h-11 items-center rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3.5 py-2 text-sm font-medium text-[var(--hira-ink)] transition-colors hover:bg-[var(--hira-subtle)]"
    >
      Sign in
    </Link>
  );
}

type FeedEntry =
  | { kind: "opportunity"; item: OpportunityFeedItem }
  | { kind: "action"; card: DarkActionCardSpec; key: string };

export default function OpportunitiesPage() {
  const privyConfigured = usePrivyConfigured();

  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [category, setCategory] = useState<"ALL" | OpportunityCategory>("ALL");
  const [jobType, setJobType] = useState<"ALL" | OpportunityJobType>("ALL");
  const [origin, setOrigin] = useState<"ALL" | OpportunityOrigin>("ALL");

  const [opportunities, setOpportunities] = useState<OpportunityFeedItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const fetchOpportunities = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (category !== "ALL") params.set("category", category);
      if (jobType !== "ALL") params.set("jobType", jobType);
      if (origin !== "ALL") params.set("origin", origin);
      if (debouncedQuery) params.set("q", debouncedQuery);
      params.set("limit", "60");

      const res = await fetch(`/api/opportunities?${params.toString()}`, {
        cache: "no-store",
      });
      const data = (await res.json()) as {
        opportunities?: OpportunityFeedItem[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to load opportunities.");
      }
      setOpportunities(data.opportunities ?? []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load opportunities."
      );
    } finally {
      setLoading(false);
    }
  }, [category, jobType, origin, debouncedQuery]);

  useEffect(() => {
    void fetchOpportunities();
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

  const hasActiveFilters =
    category !== "ALL" ||
    jobType !== "ALL" ||
    origin !== "ALL" ||
    debouncedQuery.length > 0;

  return (
    <div className="min-h-dvh bg-[var(--hira-canvas)] text-[var(--hira-ink)]">
      <a href="#opportunities-feed" className="visually-hidden">
        Skip to opportunities feed
      </a>

      <header className="border-b border-[var(--hira-border)] bg-[var(--hira-surface)]">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-6">
            <Link href="/" className="inline-flex items-center">
              <HiraLogo width={88} height={28} priority />
            </Link>
            <nav aria-label="Primary" className="hidden items-center gap-5 sm:flex">
              <Link
                href="/opportunities"
                className="text-sm font-semibold text-[var(--hira-ink)]"
              >
                Opportunities
              </Link>
              <Link
                href="/invoices/new"
                className="text-sm font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
              >
                Invoices
              </Link>
              <Link
                href="/settings?tab=agent"
                className="text-sm font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
              >
                Connect Agent
              </Link>
            </nav>
          </div>

          <div className="flex items-center gap-2.5">
            <ThemeToggle variant="compact" className="min-h-11" />
            {privyConfigured ? (
              <HeaderSessionLinks />
            ) : (
              <Link
                href="/auth?returnTo=/opportunities"
                className="inline-flex min-h-11 items-center rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3.5 py-2 text-sm font-medium text-[var(--hira-ink)] transition-colors hover:bg-[var(--hira-subtle)]"
              >
                Sign in
              </Link>
            )}
            <Link
              href="/opportunities/new"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-4 py-2 text-sm font-medium text-[var(--hira-cta-text)] transition-colors hover:bg-[var(--hira-cta-hover)]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Post Opportunity</span>
            </Link>
          </div>
        </div>
      </header>

      <section className="mx-auto max-w-6xl px-4 pt-8 pb-5 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl font-bold tracking-tight text-[var(--hira-ink)] sm:text-4xl">
              Global Opportunities
            </h1>
            <p className="mt-1.5 max-w-[65ch] text-sm text-[var(--hira-ink-secondary)] sm:text-base">
              Verified bounties, milestone contracts, and curated global remote roles with flat 0.3% cross-border settlement.
            </p>
          </div>
          <p className="tabular-money text-xs font-medium text-[var(--hira-ink-muted)]">
            {loading ? "Loading feed..." : `${opportunities.length} active listings`}
          </p>
        </div>
      </section>

      <div className="sticky top-0 z-20 border-y border-[var(--hira-border)] bg-[var(--hira-surface)]/95 backdrop-blur-sm">
        <search className="mx-auto max-w-6xl px-4 py-3 sm:px-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setDebouncedQuery(searchInput.trim());
            }}
            className="flex flex-col gap-3"
          >
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="relative flex-1 lg:max-w-sm">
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

              <div className="flex flex-wrap items-center gap-2">
                <div
                  role="group"
                  aria-label="Category filter"
                  className="inline-flex rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-1"
                >
                  {CATEGORY_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={category === opt.value}
                      onClick={() => setCategory(opt.value)}
                      className={cn(
                        "min-h-9 cursor-pointer rounded-[6px] px-3 text-xs font-medium transition-colors",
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
                  className="inline-flex rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-1"
                >
                  {ORIGIN_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={origin === opt.value}
                      onClick={() => setOrigin(opt.value)}
                      className={cn(
                        "min-h-9 cursor-pointer rounded-[6px] px-3 text-xs font-medium transition-colors",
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

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                role="group"
                aria-label="Work type filter"
                className="flex flex-wrap items-center gap-1.5"
              >
                {JOB_TYPE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={jobType === opt.value}
                    onClick={() => setJobType(opt.value)}
                    className={cn(
                      "min-h-9 cursor-pointer rounded-[var(--hira-radius-pill)] border px-3.5 text-xs font-medium transition-colors",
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
                  className="min-h-9 cursor-pointer px-2 text-xs font-medium text-[var(--hira-ink-secondary)] underline hover:text-[var(--hira-ink)]"
                >
                  Reset filters
                </button>
              ) : null}
            </div>
          </form>
        </search>
      </div>

      <main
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
                  "h-52 animate-pulse rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5",
                  idx < 2 ? "col-span-12 md:col-span-6" : "col-span-12 md:col-span-4"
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
                Post Opportunity
              </Link>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-12 gap-4">
            {feedEntries.map((entry) => {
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
                    className="col-span-12 flex flex-col justify-between rounded-[var(--hira-radius-card)] border border-[var(--hira-promo-border)] bg-[var(--hira-promo-bg)] p-5 text-[var(--hira-promo-fg)] md:col-span-4"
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
                        className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-[var(--hira-radius-control)] bg-[var(--hira-promo-cta-bg)] px-4 py-2 text-sm font-medium text-[var(--hira-promo-cta-fg)] transition-colors hover:bg-[var(--hira-promo-cta-hover)]"
                      >
                        <span>{entry.card.ctaLabel}</span>
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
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
                    "flex flex-col justify-between rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 transition-colors hover:border-[var(--hira-border-hover)]",
                    isBounty ? "col-span-12 md:col-span-6" : "col-span-12 md:col-span-4"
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
                          {isNative ? "Native on Hira" : item.sourceName}
                        </span>
                      </div>

                      {item.fundsVerified ? (
                        <span className="inline-flex items-center gap-1 rounded-[var(--hira-radius-pill)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] px-2.5 py-0.5 text-xs font-medium text-[var(--hira-status-paid-fg)]">
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Funds Verified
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
                              Paid {item.reputation.paidCount}/{item.reputation.totalBounties}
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

                  <div className="mt-5 flex items-center justify-between gap-2 border-t border-[var(--hira-border)] pt-3.5">
                    <Link
                      href={`/opportunities/${item.id}`}
                      className="text-xs font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)] hover:underline"
                    >
                      View details
                    </Link>

                    {isNative ? (
                      <Link
                        href={`/opportunities/${item.id}`}
                        className="inline-flex min-h-10 items-center gap-1.5 rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-3.5 py-2 text-xs font-medium text-[var(--hira-cta-text)] transition-colors hover:bg-[var(--hira-cta-hover)]"
                      >
                        <span>{isBounty ? "Submit Work" : "Send Proposal"}</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    ) : item.sourceUrl ? (
                      <a
                        href={item.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-10 items-center gap-1.5 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3.5 py-2 text-xs font-medium text-[var(--hira-ink)] transition-colors hover:bg-[var(--hira-subtle)]"
                      >
                        <span>Apply</span>
                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    ) : (
                      <Link
                        href={`/opportunities/${item.id}`}
                        className="inline-flex min-h-10 items-center gap-1.5 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3.5 py-2 text-xs font-medium text-[var(--hira-ink)] transition-colors hover:bg-[var(--hira-subtle)]"
                      >
                        <span>Open</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
