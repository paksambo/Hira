"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  Award,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileCheck2,
  Globe,
  Lock,
  Mail,
  MessageSquare,
  Send,
  ShieldCheck,
  Upload,
  UserCheck,
} from "lucide-react";
import { usePrivySession } from "@/app/providers";
import { BountySubmitDialog } from "@/components/opportunities/bounty-submit-dialog";
import {
  HireMilestonesDialog,
  ProposalSubmitDialog,
} from "@/components/opportunities/contract-dialogs";
import { OpportunitiesHeader } from "@/components/opportunities/opportunities-header";
import { WinnerConfirmDialog } from "@/components/opportunities/winner-confirm-dialog";
import { OpportunityDetailContentSkeleton } from "@/components/skeletons/public-skeletons";
import { StatusBadge as BaseStatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { PublicFooter } from "@/components/ui/public-footer";
import { SkipLink } from "@/components/ui/skip-link";
import type {
  OpportunityCategory,
  OpportunityJobType,
  OpportunityOrigin,
  ProposalStatus,
  SubmissionStatus,
} from "@/db/schema";
import {
  formatOpportunityBudget,
  formatUnitsSmart,
  resolveOpportunityDecimals,
} from "@/lib/opportunity-format";
import {
  formatRelativeTimestamp,
  formatUtcDateLabel,
} from "@/lib/opportunity-lifecycle";
import { formatShortWallet } from "@/lib/privy-wallet";
import {
  formatJobTypeLabel,
  getOpportunityEntityStatusMeta,
  pluralize,
} from "@/lib/status";
import { cn } from "@/lib/utils";

export interface OpportunityDetail {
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
  fundsVerifiedAt?: string | null;
  deadlineAt: string | null;
  publishedAt: string | null;
  scrapedAt?: string | null;
  updatedAt?: string | null;
  status: string;
  reputation: {
    paidCount: number;
    totalBounties: number;
  };
}

interface SubmissionItem {
  id: string;
  opportunityId: string;
  talentId: string;
  talentName: string | null;
  talentWalletAddress: string | null;
  previewUrl: string;
  previewSummary: string | null;
  proofSha256: string;
  status: SubmissionStatus;
  invoiceId: string | null;
  invoiceSlug: string | null;
  isMine: boolean;
  createdAt: string;
}

interface ProposalContact {
  displayName: string | null;
  email: string | null;
  telegramHandle: string | null;
  walletAddress: string | null;
}

interface ProposalItem {
  id: string;
  opportunityId: string;
  talentId: string;
  talentName: string | null;
  talentWalletAddress: string | null;
  pitch: string;
  portfolioUrl: string;
  proposedBudgetUnits: string;
  status: ProposalStatus;
  invoiceId: string | null;
  invoiceSlug: string | null;
  isMine: boolean;
  contact: ProposalContact | null;
  createdAt: string;
}

interface OpportunityDetailResponse {
  opportunity: OpportunityDetail;
  viewer: {
    userId: string | null;
    isCreator: boolean;
  };
  submissions: SubmissionItem[];
  proposals: ProposalItem[];
  counts: {
    submissions: number;
    proposals: number;
  };
}

function formatCompensation(opp: OpportunityDetail): string {
  if (opp.compensationText && opp.compensationText.trim().length > 0) {
    return opp.compensationText;
  }
  if (opp.budgetUnits) {
    const formatted = formatOpportunityBudget(opp.budgetUnits, opp);
    return opp.budgetTokenSymbol
      ? `${formatted} ${opp.budgetTokenSymbol}`
      : `$${formatted}`;
  }
  return "Open rate";
}

function StatusBadge({ status }: { status: string }) {
  const meta = getOpportunityEntityStatusMeta(status);
  return <BaseStatusBadge tone={meta.tone}>{meta.label}</BaseStatusBadge>;
}

function OpportunityDetailInner({
  initialOpportunity,
  initialNowIso,
  authReady,
  authenticated,
  getAccessToken,
}: {
  initialOpportunity: OpportunityDetail | null;
  initialNowIso: string;
  authReady: boolean;
  authenticated: boolean;
  getAccessToken: () => Promise<string | null>;
}) {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const opportunityId = initialOpportunity?.id ?? params.id;

  const [data, setData] = useState<OpportunityDetailResponse | null>(
    initialOpportunity
      ? {
          opportunity: initialOpportunity,
          viewer: { userId: null, isCreator: false },
          submissions: [],
          proposals: [],
          counts: { submissions: 0, proposals: 0 },
        }
      : null
  );
  const [loading, setLoading] = useState(!initialOpportunity);
  const [error, setError] = useState<string | null>(null);

  const [submitOpen, setSubmitOpen] = useState(false);
  const [winnerTargetSubmission, setWinnerTargetSubmission] =
    useState<SubmissionItem | null>(null);
  const [proposalOpen, setProposalOpen] = useState(false);
  const [hireTargetProposal, setHireTargetProposal] =
    useState<ProposalItem | null>(null);

  const [verifyingFunds, setVerifyingFunds] = useState(false);
  const [actionBanner, setActionBanner] = useState<{
    message: string;
    paymentUrl?: string;
  } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const referenceNow = useMemo(() => new Date(initialNowIso), [initialNowIso]);

  const loadDetail = useCallback(
    async (options?: { background?: boolean }) => {
      if (!opportunityId) return;
      if (!options?.background) {
        setLoading(true);
      }
      setError(null);
      try {
        const headers: Record<string, string> = {};
        if (authenticated) {
          const token = await getAccessToken();
          if (token) headers.Authorization = `Bearer ${token}`;
        }
        const res = await fetch(`/api/opportunities/${opportunityId}`, {
          headers,
          cache: "no-store",
        });
        const json = (await res.json()) as OpportunityDetailResponse & {
          error?: string;
        };
        if (!res.ok) {
          throw new Error(json.error ?? "Failed to load opportunity.");
        }
        setData(json);
      } catch (err) {
        if (!options?.background) {
          setError(
            err instanceof Error ? err.message : "Unable to load opportunity."
          );
        }
      } finally {
        setLoading(false);
      }
    },
    [opportunityId, authenticated, getAccessToken]
  );

  const initialLoadedOppIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!opportunityId) return;
    if (initialLoadedOppIdRef.current !== opportunityId) {
      initialLoadedOppIdRef.current = opportunityId;
      void loadDetail({ background: Boolean(initialOpportunity) });
      return;
    }
    if (authReady && authenticated) {
      void loadDetail({ background: true });
    }
  }, [opportunityId, authReady, authenticated, initialOpportunity, loadDetail]);

  async function handleVerifyFunds() {
    setActionError(null);
    setActionBanner(null);
    setVerifyingFunds(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        router.push(`/auth?returnTo=/opportunities/${opportunityId}`);
        return;
      }

      const res = await fetch(`/api/opportunities/${opportunityId}/verify-funds`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({}),
      });

      const json = (await res.json()) as {
        fundsVerified?: boolean;
        proofOfFunds?: { reason?: string; tokenSymbol?: string };
        error?: string;
      };

      if (!res.ok) {
        setActionError(json.error ?? "Unable to verify bounty funds.");
        return;
      }

      setActionBanner({
        message: json.fundsVerified
          ? "Balance check passed. Funds Verified timestamp updated."
          : `Balance check did not confirm sufficient ${json.proofOfFunds?.tokenSymbol ?? "stablecoin"} funds.`,
      });
      await loadDetail({ background: true });
    } catch {
      setActionError("Network error while verifying funds.");
    } finally {
      setVerifyingFunds(false);
    }
  }

  const opp = data?.opportunity;
  const viewer = data?.viewer;
  const submissions = data?.submissions ?? [];
  const proposals = data?.proposals ?? [];

  const updatedIso = opp ? (opp.updatedAt ?? opp.scrapedAt ?? opp.publishedAt) : null;
  const updatedRelative = formatRelativeTimestamp(updatedIso, referenceNow);
  const updatedDateLabel = formatUtcDateLabel(updatedIso);
  const publishedDateLabel = formatUtcDateLabel(opp?.publishedAt);
  const deadlineDateLabel = formatUtcDateLabel(opp?.deadlineAt);
  const isPastDeadline = Boolean(
    opp?.deadlineAt && new Date(opp.deadlineAt).getTime() <= referenceNow.getTime()
  );

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--hira-canvas)] text-[var(--hira-ink)]">
      <SkipLink />
      <OpportunitiesHeader
        activeRoute="detail"
        returnTo={`/opportunities/${opportunityId}`}
      />

      <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6">
        <div className="mb-4">
          <Link
            href="/opportunities"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-[var(--hira-radius-control)] text-sm font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            All opportunities
          </Link>
        </div>
        {loading ? (
          <OpportunityDetailContentSkeleton />
        ) : error || !opp ? (
          <div
            role="alert"
            className="rounded-[var(--hira-radius-card)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] p-6 text-sm text-[var(--hira-status-error-fg)]"
          >
            <h1 className="font-display text-lg font-semibold">
              {error ?? "Opportunity not found."}
            </h1>
            <Link
              href="/opportunities"
              className="mt-3 inline-flex min-h-11 items-center underline"
            >
              Return to opportunities
            </Link>
          </div>
        ) : (
          <div className="space-y-6">
            {actionBanner ? (
              <div
                role="status"
                className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--hira-radius-card)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] p-4 text-sm text-[var(--hira-status-paid-fg)]"
              >
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{actionBanner.message}</span>
                </div>
                {actionBanner.paymentUrl ? (
                  <Link
                    href={actionBanner.paymentUrl}
                    className="inline-flex min-h-11 items-center rounded-[var(--hira-radius-control)] bg-[var(--hira-accent-bg)] px-4 py-2 text-xs font-semibold text-[var(--hira-accent-fg)] hover:bg-[var(--hira-accent-hover)]"
                  >
                    Open checkout
                  </Link>
                ) : null}
              </div>
            ) : null}

            {actionError ? (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] p-4 text-sm text-[var(--hira-status-error-fg)]"
              >
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{actionError}</span>
              </div>
            ) : null}

            <section className="rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 sm:p-8">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="rounded-[var(--hira-radius-pill)] border border-[var(--hira-border)] bg-[var(--hira-subtle)] px-3 py-1 text-xs font-medium text-[var(--hira-ink)]">
                    {formatJobTypeLabel(opp.jobType)}
                  </span>
                  <StatusBadge status={opp.status} />
                  <span className="text-xs text-[var(--hira-ink-muted)]">
                    {opp.origin === "NATIVE" ? "On Hira" : opp.sourceName} ·{" "}
                    {opp.category === "TECH" ? "Tech" : "Non-Tech"}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {opp.fundsVerified ? (
                    <span
                      title={
                        opp.fundsVerifiedAt
                          ? `Verified ${formatUtcDateLabel(opp.fundsVerifiedAt) ?? opp.fundsVerifiedAt}`
                          : "Verified at creation"
                      }
                      className="inline-flex items-center gap-1 rounded-[var(--hira-radius-pill)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] px-3 py-1 text-xs font-medium text-[var(--hira-status-paid-fg)]"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Funds verified
                      {opp.fundsVerifiedAt
                        ? ` (${formatUtcDateLabel(opp.fundsVerifiedAt) ?? ""})`
                        : ""}
                    </span>
                  ) : null}
                  {opp.origin === "NATIVE" ? (
                    <span className="tabular-money inline-flex items-center gap-1.5 rounded-[var(--hira-radius-pill)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-3 py-1 text-xs font-medium text-[var(--hira-ink)]">
                      <ShieldCheck
                        className="h-3.5 w-3.5 text-[var(--hira-accent)]"
                        aria-hidden="true"
                      />
                      {opp.reputation.totalBounties > 0
                        ? `Paid ${opp.reputation.paidCount}/${opp.reputation.totalBounties}`
                        : "New poster"}
                    </span>
                  ) : null}
                </div>
              </div>

              <div className="mt-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="text-sm font-medium text-[var(--hira-ink-secondary)]">
                    {opp.companyName}
                  </p>
                  <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-[var(--hira-ink)] sm:text-3xl">
                    {opp.title}
                  </h1>
                </div>

                <div className="shrink-0 sm:text-right">
                  <p className="text-xs font-medium text-[var(--hira-ink-muted)]">
                    {opp.jobType === "BOUNTY" ? "Bounty reward" : "Budget / rate"}
                  </p>
                  <p
                    className={cn(
                      "tabular-money mt-0.5 text-2xl font-bold",
                      opp.jobType === "BOUNTY"
                        ? "text-[var(--hira-accent-text)]"
                        : "text-[var(--hira-ink)]"
                    )}
                  >
                    {formatCompensation(opp)}
                  </p>
                  {deadlineDateLabel ? (
                    <p className="tabular-money mt-1 text-xs text-[var(--hira-ink-muted)]">
                      Due{" "}
                      <time dateTime={opp.deadlineAt ?? undefined}>
                        {deadlineDateLabel}
                      </time>
                    </p>
                  ) : null}
                </div>
              </div>

              <dl
                aria-label="Listing source and update timestamps"
                className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-4 py-2.5 text-xs text-[var(--hira-ink-secondary)]"
              >
                <div className="inline-flex items-center gap-1.5">
                  <Globe className="h-3.5 w-3.5 shrink-0 text-[var(--hira-ink-muted)]" aria-hidden="true" />
                  <dt className="text-[var(--hira-ink-muted)]">Source:</dt>
                  <dd className="font-medium text-[var(--hira-ink)]">
                    {opp.origin === "EXTERNAL" && opp.sourceUrl ? (
                      <a
                        href={opp.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 underline hover:text-[var(--hira-accent-text)]"
                      >
                        <span>{opp.sourceName}</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    ) : (
                      opp.sourceName
                    )}
                  </dd>
                </div>

                {opp.publishedAt && publishedDateLabel ? (
                  <div className="inline-flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5 shrink-0 text-[var(--hira-ink-muted)]" aria-hidden="true" />
                    <dt className="text-[var(--hira-ink-muted)]">Published:</dt>
                    <dd className="font-medium text-[var(--hira-ink)]">
                      <time dateTime={opp.publishedAt}>{publishedDateLabel}</time>
                    </dd>
                  </div>
                ) : null}

                {updatedIso && updatedDateLabel ? (
                  <div className="inline-flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5 shrink-0 text-[var(--hira-ink-muted)]" aria-hidden="true" />
                    <dt className="text-[var(--hira-ink-muted)]">Last updated:</dt>
                    <dd className="font-medium text-[var(--hira-ink)]">
                      <time dateTime={updatedIso} title={updatedDateLabel}>
                        {updatedRelative ? `${updatedRelative} (${updatedDateLabel})` : updatedDateLabel}
                      </time>
                    </dd>
                  </div>
                ) : null}
              </dl>

              <div className="mt-6 max-w-[75ch] whitespace-pre-line text-sm leading-relaxed text-[var(--hira-ink-secondary)] sm:text-base">
                {opp.description}
              </div>

              {opp.tags.length > 0 ? (
                <ul className="mt-5 flex flex-wrap gap-2" aria-label="Skills and tags">
                  {opp.tags.map((tag) => (
                    <li
                      key={tag}
                      className="rounded-[6px] bg-[var(--hira-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--hira-ink-secondary)]"
                    >
                      {tag}
                    </li>
                  ))}
                </ul>
              ) : null}

              <div className="mt-7 flex flex-wrap items-center justify-between gap-4 border-t border-[var(--hira-border)] pt-5">
                {opp.origin === "EXTERNAL" ? (
                  opp.sourceUrl ? (
                    <a
                      href={opp.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 items-center gap-2 rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-5 py-2.5 text-sm font-medium text-[var(--hira-cta-text)] hover:bg-[var(--hira-cta-hover)]"
                    >
                      <span>Apply on {opp.sourceName}</span>
                      <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                    </a>
                  ) : null
                ) : viewer?.isCreator ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 w-full">
                    <p className="text-sm font-medium text-[var(--hira-ink-secondary)]">
                      You posted this {opp.jobType.toLowerCase()}. Review incoming entries below.
                    </p>
                    {opp.jobType === "BOUNTY" && opp.status === "ACTIVE" ? (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={verifyingFunds}
                        onClick={handleVerifyFunds}
                      >
                        <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                        {verifyingFunds
                          ? "Checking balance..."
                          : opp.fundsVerified
                            ? "Re-verify funds"
                            : "Verify funds"}
                      </Button>
                    ) : null}
                  </div>
                ) : opp.status !== "ACTIVE" ? (
                  <p className="text-sm text-[var(--hira-ink-muted)]">
                    This opportunity is closed to new entries.
                  </p>
                ) : isPastDeadline ? (
                  <p className="text-sm text-[var(--hira-ink-muted)]">
                    The deadline for this opportunity has passed.
                  </p>
                ) : !authenticated ? (
                  <Link
                    href={`/auth?returnTo=/opportunities/${opp.id}`}
                    className="inline-flex min-h-11 items-center rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-5 py-2.5 text-sm font-medium text-[var(--hira-cta-text)] hover:bg-[var(--hira-cta-hover)]"
                  >
                    {opp.jobType === "BOUNTY"
                      ? "Sign in to submit work"
                      : "Sign in to send proposal"}
                  </Link>
                ) : opp.jobType === "BOUNTY" ? (
                  <Button
                    variant="primary"
                    size="lg"
                    onClick={() => setSubmitOpen(true)}
                  >
                    <Upload className="h-4 w-4" aria-hidden="true" />
                    Submit work (protected preview)
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    size="lg"
                    onClick={() => setProposalOpen(true)}
                  >
                    <Send className="h-4 w-4" aria-hidden="true" />
                    Send proposal
                  </Button>
                )}

                {opp.origin === "NATIVE" ? (
                  <p className="tabular-money text-xs text-[var(--hira-ink-muted)]">
                    {opp.jobType === "BOUNTY"
                      ? pluralize(data?.counts.submissions ?? 0, "submission")
                      : pluralize(data?.counts.proposals ?? 0, "proposal")}
                  </p>
                ) : null}
              </div>
            </section>

            {/* Native Bounty Submissions & Company Review Panel */}
            {opp.origin === "NATIVE" && opp.jobType === "BOUNTY" ? (
              <section className="rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 sm:p-8">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h2 className="font-display text-xl font-bold text-[var(--hira-ink)]">
                      {viewer?.isCreator ? "Review submissions" : "Bounty submissions"}
                    </h2>
                    <p className="mt-1 text-sm text-[var(--hira-ink-secondary)]">
                      Public previews are watermarked with a timestamped SHA-256 authorship proof. Master links unlock automatically when the winner invoice settles.
                    </p>
                  </div>
                </div>

                {submissions.length === 0 ? (
                  <p className="mt-6 rounded-[var(--hira-radius-control)] border border-dashed border-[var(--hira-border)] p-6 text-center text-sm text-[var(--hira-ink-muted)]">
                    No submissions yet.
                  </p>
                ) : (
                  <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
                    {submissions.map((sub) => {
                      const isDataImage = sub.previewUrl.startsWith("data:image/");
                      return (
                        <article
                          key={sub.id}
                          className="flex flex-col justify-between rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-4"
                        >
                          <div>
                            <div className="flex items-center justify-between gap-2">
                              <div>
                                <p className="text-sm font-semibold text-[var(--hira-ink)]">
                                  {sub.talentName ??
                                    (sub.talentWalletAddress
                                      ? formatShortWallet(sub.talentWalletAddress)
                                      : "Participant")}
                                  {sub.isMine ? " (You)" : ""}
                                </p>
                                <p className="tabular-money text-xs text-[var(--hira-ink-muted)]">
                                  {formatUtcDateLabel(sub.createdAt) ?? sub.createdAt}
                                </p>
                              </div>
                              <StatusBadge status={sub.status} />
                            </div>

                            {isDataImage ? (
                              <div className="mt-3 aspect-[4/3] w-full overflow-hidden rounded-[8px] border border-[var(--hira-border)] bg-[var(--hira-surface)]">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={sub.previewUrl}
                                  alt="Watermarked bounty preview"
                                  width={800}
                                  height={600}
                                  className="h-full w-full object-contain"
                                />
                              </div>
                            ) : (
                              <a
                                href={sub.previewUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="mt-3 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-[var(--hira-ink)] underline"
                              >
                                <span>Open preview link</span>
                                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                              </a>
                            )}

                            {sub.previewSummary ? (
                              <p className="mt-3 text-sm text-[var(--hira-ink-secondary)]">
                                {sub.previewSummary}
                              </p>
                            ) : null}

                            <div className="mt-3 inline-flex items-center gap-1.5 rounded-[6px] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-2.5 py-1 text-xs text-[var(--hira-ink-secondary)]">
                              <FileCheck2
                                className="h-3.5 w-3.5 text-[var(--hira-accent)]"
                                aria-hidden="true"
                              />
                              <span className="tabular-money">
                                Authorship proof (SHA-256): {sub.proofSha256.slice(0, 14)}...
                              </span>
                            </div>
                          </div>

                          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--hira-border)] pt-3">
                            <span className="inline-flex items-center gap-1 text-xs text-[var(--hira-ink-muted)]">
                              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                              {sub.status === "PAID"
                                ? "Master deliverable unlocked"
                                : "Master deliverable encrypted"}
                            </span>

                            {(viewer?.isCreator || sub.isMine) && sub.invoiceSlug ? (
                              <Link
                                href={`/pay/${sub.invoiceSlug}`}
                                className="inline-flex min-h-11 items-center rounded-[var(--hira-radius-control)] bg-[var(--hira-accent-bg)] px-3.5 py-2 text-xs font-medium text-[var(--hira-accent-fg)] hover:bg-[var(--hira-accent-hover)]"
                              >
                                {sub.status === "PAID"
                                  ? "View unlocked handover"
                                  : "Pay winner invoice"}
                              </Link>
                            ) : viewer?.isCreator &&
                              opp.status === "ACTIVE" &&
                              sub.status === "SUBMITTED" ? (
                              <Button
                                variant="primary"
                                size="sm"
                                onClick={() => setWinnerTargetSubmission(sub)}
                              >
                                <Award className="h-3.5 w-3.5" aria-hidden="true" />
                                Select winner &amp; pay
                              </Button>
                            ) : null}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            ) : null}

            {/* Native Contract Proposals & Hire Panel */}
            {opp.origin === "NATIVE" && opp.jobType === "CONTRACT" ? (
              <section className="rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 sm:p-8">
                <h2 className="font-display text-xl font-bold text-[var(--hira-ink)]">
                  {viewer?.isCreator ? "Candidate proposals" : "Your proposals"}
                </h2>
                <p className="mt-1 text-sm text-[var(--hira-ink-secondary)]">
                  Hiring creates a sequential milestone invoice and reveals direct contact handles for both parties.
                </p>

                {proposals.length === 0 ? (
                  <p className="mt-6 rounded-[var(--hira-radius-control)] border border-dashed border-[var(--hira-border)] p-6 text-center text-sm text-[var(--hira-ink-muted)]">
                    {viewer?.isCreator
                      ? "No proposals submitted yet."
                      : "You have not sent a proposal for this contract yet."}
                  </p>
                ) : (
                  <div className="mt-6 space-y-4">
                    {proposals.map((prop) => (
                      <article
                        key={prop.id}
                        className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-5"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <p className="text-sm font-semibold text-[var(--hira-ink)]">
                              {prop.talentName ??
                                (prop.talentWalletAddress
                                  ? formatShortWallet(prop.talentWalletAddress)
                                  : "Participant")}
                              {prop.isMine ? " (You)" : ""}
                            </p>
                            <p className="tabular-money mt-0.5 text-xs text-[var(--hira-ink-muted)]">
                              Proposed budget:{" "}
                              {opp.budgetTokenSymbol
                                ? `${formatUnitsSmart(
                                    prop.proposedBudgetUnits,
                                    resolveOpportunityDecimals(opp),
                                    opp.budgetTokenSymbol === "IDRX" ? 0 : 2
                                  )} ${opp.budgetTokenSymbol}`
                                : `${formatUnitsSmart(
                                    prop.proposedBudgetUnits,
                                    resolveOpportunityDecimals(opp)
                                  )} USD`}
                            </p>
                          </div>
                          <StatusBadge status={prop.status} />
                        </div>

                        <p className="mt-3 whitespace-pre-line text-sm text-[var(--hira-ink-secondary)]">
                          {prop.pitch}
                        </p>

                        <div className="mt-3 flex flex-wrap items-center gap-4">
                          <a
                            href={prop.portfolioUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-11 items-center gap-1.5 text-xs font-medium text-[var(--hira-ink)] underline"
                          >
                            <span>View portfolio</span>
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          </a>
                        </div>

                        {prop.status === "HIRED" && prop.contact ? (
                          <div className="mt-4 rounded-[var(--hira-radius-control)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] p-4">
                            <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--hira-status-paid-fg)]">
                              <UserCheck className="h-4 w-4" aria-hidden="true" />
                              Direct contact unlocked
                            </p>
                            <dl className="mt-2 grid grid-cols-1 gap-2 text-xs text-[var(--hira-status-paid-fg)] sm:grid-cols-3">
                              <div>
                                <dt className="font-medium opacity-80">Name</dt>
                                <dd className="font-semibold">
                                  {prop.contact.displayName ?? "Workspace member"}
                                </dd>
                              </div>
                              <div>
                                <dt className="font-medium opacity-80">Email</dt>
                                <dd className="mt-0.5 flex flex-wrap items-center gap-1.5 font-semibold">
                                  <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                  {prop.contact.email ? (
                                    <>
                                      <a
                                        href={`mailto:${prop.contact.email}`}
                                        className="break-all underline hover:opacity-80"
                                      >
                                        {prop.contact.email}
                                      </a>
                                      <CopyButton
                                        variant="unstyled"
                                        value={prop.contact.email}
                                        aria-label={`Copy email ${prop.contact.email}`}
                                        copiedAnnouncement="Email address copied to clipboard."
                                        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-[6px] px-2 hover:bg-[var(--hira-surface)]/40"
                                      />
                                    </>
                                  ) : (
                                    "Not provided"
                                  )}
                                </dd>
                              </div>
                              <div>
                                <dt className="font-medium opacity-80">Telegram</dt>
                                <dd className="mt-0.5 flex flex-wrap items-center gap-1.5 font-semibold">
                                  <MessageSquare className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                  {prop.contact.telegramHandle ? (
                                    <>
                                      <a
                                        href={`https://t.me/${prop.contact.telegramHandle.replace(/^@/, "")}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="underline hover:opacity-80"
                                      >
                                        {prop.contact.telegramHandle.startsWith("@")
                                          ? prop.contact.telegramHandle
                                          : `@${prop.contact.telegramHandle}`}
                                      </a>
                                      <CopyButton
                                        variant="unstyled"
                                        value={prop.contact.telegramHandle}
                                        aria-label={`Copy Telegram handle ${prop.contact.telegramHandle}`}
                                        copiedAnnouncement="Telegram handle copied to clipboard."
                                        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-[6px] px-2 hover:bg-[var(--hira-surface)]/40"
                                      />
                                    </>
                                  ) : (
                                    "Not provided"
                                  )}
                                </dd>
                              </div>
                            </dl>
                          </div>
                        ) : null}

                        <div className="mt-4 flex flex-wrap items-center justify-end gap-3 border-t border-[var(--hira-border)] pt-3">
                          {prop.invoiceSlug ? (
                            <Link
                              href={`/pay/${prop.invoiceSlug}`}
                              className="inline-flex min-h-11 items-center rounded-[var(--hira-radius-control)] bg-[var(--hira-accent-bg)] px-4 py-2 text-xs font-medium text-[var(--hira-accent-fg)] hover:bg-[var(--hira-accent-hover)]"
                            >
                              Open milestone checkout
                            </Link>
                          ) : viewer?.isCreator &&
                            opp.status === "ACTIVE" &&
                            prop.status === "PENDING" ? (
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => setHireTargetProposal(prop)}
                            >
                              Hire &amp; set milestones
                            </Button>
                          ) : null}
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            ) : null}
          </div>
        )}
      </main>

      <BountySubmitDialog
        open={submitOpen}
        opportunityId={opportunityId}
        onClose={() => setSubmitOpen(false)}
        getAccessToken={getAccessToken}
        onSubmitted={async (proofSha256) => {
          setActionBanner({
            message: `Submission recorded with timestamped authorship proof (${proofSha256.slice(0, 12)}...).`,
          });
          await loadDetail({ background: true });
        }}
      />

      <ProposalSubmitDialog
        open={proposalOpen}
        opportunityId={opportunityId}
        budgetMeta={opp}
        onClose={() => setProposalOpen(false)}
        getAccessToken={getAccessToken}
        onSubmitted={async () => {
          setActionBanner({
            message: "Proposal sent to the hiring team.",
          });
          await loadDetail({ background: true });
        }}
      />

      <HireMilestonesDialog
        proposal={hireTargetProposal}
        opportunityId={opportunityId}
        budgetMeta={opp}
        onClose={() => setHireTargetProposal(null)}
        getAccessToken={getAccessToken}
        onHired={async (paymentUrl) => {
          setActionBanner({
            message:
              "Talent hired, sequential milestone invoice created, and direct contact unlocked.",
            paymentUrl,
          });
          await loadDetail({ background: true });
        }}
      />

      <WinnerConfirmDialog
        submission={winnerTargetSubmission}
        opportunityId={opportunityId}
        budgetUnits={opp?.budgetUnits ?? null}
        budgetMeta={opp}
        onClose={() => setWinnerTargetSubmission(null)}
        getAccessToken={getAccessToken}
        onWinnerSelected={async (paymentUrl) => {
          setActionBanner({
            message:
              "Winner selected and checkout invoice created. Complete payment to unlock the master deliverable.",
            paymentUrl,
          });
          await loadDetail({ background: true });
        }}
      />

      <PublicFooter maxWidth="6xl" />
    </div>
  );
}

export function OpportunityDetailClient({
  initialOpportunity,
  initialNowIso,
}: {
  readonly initialOpportunity: OpportunityDetail | null;
  readonly initialNowIso: string;
}) {
  const { ready, authenticated, getAccessToken } = usePrivySession();
  return (
    <OpportunityDetailInner
      initialOpportunity={initialOpportunity}
      initialNowIso={initialNowIso}
      authReady={ready}
      authenticated={authenticated}
      getAccessToken={getAccessToken}
    />
  );
}
