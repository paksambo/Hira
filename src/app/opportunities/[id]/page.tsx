"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  Award,
  CheckCircle2,
  ExternalLink,
  FileCheck2,
  ImagePlus,
  Loader2,
  Lock,
  Mail,
  MessageSquare,
  Plus,
  Send,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  X,
} from "lucide-react";
import { usePrivySession } from "@/app/providers";
import { OpportunitiesHeader } from "@/components/opportunities/opportunities-header";
import { StatusBadge as BaseStatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PublicFooter } from "@/components/ui/public-footer";
import { Select } from "@/components/ui/select";
import { SkipLink } from "@/components/ui/skip-link";
import { Textarea } from "@/components/ui/textarea";
import { TokenIcon } from "@/components/ui/token-icon";
import {
  CLOUD_DOMAIN_ALLOWLIST,
  validateCloudAllowlistUrl,
} from "@/config/allowlist";
import {
  CHAIN_LIST,
  isSupportedChainId,
  type SupportedChainId,
} from "@/config/chains";
import {
  formatTokenOptionLabel,
  getTokenBySymbol,
  getTokensForChain,
  type SupportedTokenSymbol,
} from "@/config/tokens";
import type {
  OpportunityCategory,
  OpportunityJobType,
  OpportunityOrigin,
  ProposalStatus,
  SubmissionStatus,
} from "@/db/schema";
import { formatTokenAmount, parseTokenAmount } from "@/lib/money";
import {
  formatJobTypeLabel,
  getOpportunityEntityStatusMeta,
  pluralize,
} from "@/lib/status";
import { cn } from "@/lib/utils";
import {
  WATERMARK_TEXT,
  computeProofOfAuthorship,
  createWatermarkedPreview,
  type WatermarkedPreviewResult,
} from "@/lib/watermark";

interface OpportunityDetail {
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

interface MilestoneDraft {
  id: string;
  title: string;
  amount: string;
}

function shortAddress(addr: string | null): string {
  if (!addr || addr.length < 10) return addr ?? "Unknown";
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

function resolveOpportunityDecimals(
  opp?: Pick<
    OpportunityDetail,
    "budgetDecimals" | "budgetChainId" | "budgetTokenSymbol"
  > | null
): number {
  if (typeof opp?.budgetDecimals === "number" && opp.budgetDecimals >= 0) {
    return opp.budgetDecimals;
  }
  if (opp?.budgetChainId && opp.budgetTokenSymbol) {
    const token = getTokenBySymbol(opp.budgetChainId, opp.budgetTokenSymbol);
    if (token) return token.decimals;
  }
  if (opp?.budgetTokenSymbol === "IDRX") return 2;
  if (opp?.budgetTokenSymbol === "DAI") return 18;
  return 6;
}

function formatUnitsSmart(
  units: string | null,
  decimals: number,
  maxFractionDigits = 2
): string {
  if (!units) return "0";
  return formatTokenAmount(units, decimals, maxFractionDigits);
}

function formatCompensation(opp: OpportunityDetail): string {
  if (opp.compensationText && opp.compensationText.trim().length > 0) {
    return opp.compensationText;
  }
  if (opp.budgetUnits) {
    const decimals = resolveOpportunityDecimals(opp);
    const maxFractionDigits = opp.budgetTokenSymbol === "IDRX" ? 0 : 2;
    const formatted = formatUnitsSmart(
      opp.budgetUnits,
      decimals,
      maxFractionDigits
    );
    return opp.budgetTokenSymbol
      ? `${formatted} ${opp.budgetTokenSymbol}`
      : `$${formatted}`;
  }
  return "Open rate";
}

function splitTwoMilestones(
  units: string | null,
  decimals: number
): MilestoneDraft[] {
  if (!units || !/^\d+$/.test(units) || BigInt(units) <= 0n) {
    return [
      { id: "m1", title: "Milestone 1: Kickoff & Initial Delivery", amount: "500" },
      { id: "m2", title: "Milestone 2: Final Sign-Off", amount: "500" },
    ];
  }
  const total = BigInt(units);
  const first = total / 2n;
  const second = total - first;
  const precision = Math.min(decimals, 6);
  return [
    {
      id: "m1",
      title: "Milestone 1: Initial Delivery",
      amount: formatTokenAmount(first, decimals, precision),
    },
    {
      id: "m2",
      title: "Milestone 2: Final Handover",
      amount: formatTokenAmount(second, decimals, precision),
    },
  ];
}

function StatusBadge({ status }: { status: string }) {
  const meta = getOpportunityEntityStatusMeta(status);
  return <BaseStatusBadge tone={meta.tone}>{meta.label}</BaseStatusBadge>;
}

function OpportunityDetailInner({
  authReady,
  authenticated,
  getAccessToken,
}: {
  authReady: boolean;
  authenticated: boolean;
  getAccessToken: () => Promise<string | null>;
}) {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const opportunityId = params.id;

  const [data, setData] = useState<OpportunityDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Bounty Submit Work Modal state
  const [submitOpen, setSubmitOpen] = useState(false);
  const [previewMode, setPreviewMode] = useState<"upload" | "link">("upload");
  const [watermarkResult, setWatermarkResult] =
    useState<WatermarkedPreviewResult | null>(null);
  const [watermarkedLoading, setWatermarkedLoading] = useState(false);
  const [previewLinkInput, setPreviewLinkInput] = useState("");
  const [previewSummary, setPreviewSummary] = useState("");
  const [masterUrl, setMasterUrl] = useState("");
  const [masterNote, setMasterNote] = useState("");
  const [computedProofHash, setComputedProofHash] = useState<string | null>(null);
  const [submissionError, setSubmissionError] = useState<string | null>(null);
  const [submissionFieldErrors, setSubmissionFieldErrors] = useState<{
    previewLink?: string;
    masterUrl?: string;
  }>({});
  const [submittingWork, setSubmittingWork] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  const submissionErrorRef = useRef<HTMLDivElement>(null);
  const previewLinkRef = useRef<HTMLInputElement>(null);
  const masterUrlRef = useRef<HTMLInputElement>(null);

  // Company Select Winner state
  const [winnerTargetSubmission, setWinnerTargetSubmission] =
    useState<SubmissionItem | null>(null);
  const [winnerModalError, setWinnerModalError] = useState<string | null>(null);
  const [winnerChainId, setWinnerChainId] = useState<SupportedChainId>(8453);
  const [winnerTokenSymbol, setWinnerTokenSymbol] =
    useState<SupportedTokenSymbol>("USDC");
  const [selectingWinnerId, setSelectingWinnerId] = useState<string | null>(null);
  const [verifyingFunds, setVerifyingFunds] = useState(false);
  const [actionBanner, setActionBanner] = useState<{
    message: string;
    paymentUrl?: string;
  } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Contract Proposal Modal state
  const proposalErrorRef = useRef<HTMLDivElement>(null);
  const pitchRef = useRef<HTMLTextAreaElement>(null);
  const portfolioRef = useRef<HTMLInputElement>(null);
  const proposedBudgetRef = useRef<HTMLInputElement>(null);
  const [proposalOpen, setProposalOpen] = useState(false);
  const [pitch, setPitch] = useState("");
  const [portfolioUrl, setPortfolioUrl] = useState("");
  const [proposedBudgetAmount, setProposedBudgetAmount] = useState("");
  const [proposalChainId, setProposalChainId] = useState<SupportedChainId>(8453);
  const [proposalTokenSymbol, setProposalTokenSymbol] =
    useState<SupportedTokenSymbol>("USDC");
  const [proposalError, setProposalError] = useState<string | null>(null);
  const [proposalFieldErrors, setProposalFieldErrors] = useState<{
    pitch?: string;
    portfolioUrl?: string;
    proposedBudgetAmount?: string;
  }>({});
  const [submittingProposal, setSubmittingProposal] = useState(false);

  // Company Hire & Set Milestones Modal state
  const hireErrorRef = useRef<HTMLDivElement>(null);
  const [hireTargetProposal, setHireTargetProposal] =
    useState<ProposalItem | null>(null);
  const [hireChainId, setHireChainId] = useState<SupportedChainId>(8453);
  const [hireTokenSymbol, setHireTokenSymbol] =
    useState<SupportedTokenSymbol>("USDC");
  const [hireMilestones, setHireMilestones] = useState<MilestoneDraft[]>([]);
  const [hireError, setHireError] = useState<string | null>(null);
  const [hiringSubmitting, setHiringSubmitting] = useState(false);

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
        const loadedOpp = json.opportunity;
        if (loadedOpp.budgetChainId && isSupportedChainId(loadedOpp.budgetChainId)) {
          const matchedChainId = loadedOpp.budgetChainId;
          setProposalChainId(matchedChainId);
          const chainTokens = getTokensForChain(matchedChainId);
          const matchedToken = chainTokens.find(
            (t) => t.symbol === loadedOpp.budgetTokenSymbol
          );
          if (matchedToken) {
            setProposalTokenSymbol(matchedToken.symbol);
          } else if (chainTokens[0]) {
            setProposalTokenSymbol(chainTokens[0].symbol);
          }
        }
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Unable to load opportunity."
        );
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
      void loadDetail();
      return;
    }
    if (authReady && authenticated) {
      void loadDetail({ background: true });
    }
  }, [opportunityId, authReady, authenticated, loadDetail]);

  function closeSubmitModal() {
    setSubmitOpen(false);
  }

  function closeProposalModal() {
    setProposalOpen(false);
  }

  function closeHireModal() {
    setHireTargetProposal(null);
  }

  function openWinnerModal(sub: SubmissionItem) {
    setWinnerModalError(null);
    const loadedOpp = data?.opportunity;
    const initialChain: SupportedChainId =
      loadedOpp?.budgetChainId && isSupportedChainId(loadedOpp.budgetChainId)
        ? loadedOpp.budgetChainId
        : 8453;
    const chainTokens = getTokensForChain(initialChain);
    const matchedToken = loadedOpp?.budgetTokenSymbol
      ? chainTokens.find((t) => t.symbol === loadedOpp.budgetTokenSymbol)
      : undefined;
    setWinnerChainId(initialChain);
    setWinnerTokenSymbol(matchedToken?.symbol ?? chainTokens[0]?.symbol ?? "USDC");
    setWinnerTargetSubmission(sub);
  }

  function closeWinnerModal() {
    if (selectingWinnerId) return;
    setWinnerTargetSubmission(null);
    setWinnerModalError(null);
  }

  // Compute live SHA-256 Proof-of-Authorship whenever preview + master URL are ready
  useEffect(() => {
    const previewValue =
      previewMode === "upload"
        ? watermarkResult?.sha256 ?? ""
        : previewLinkInput.trim();
    if (!previewValue || !masterUrl.trim() || !opportunityId) {
      setComputedProofHash(null);
      return;
    }
    let cancelled = false;
    void computeProofOfAuthorship({
      opportunityId,
      previewSha256OrUrl: previewValue,
      masterUrl: masterUrl.trim(),
      timestampIso: new Date().toISOString().slice(0, 13),
    }).then((hash) => {
      if (!cancelled) setComputedProofHash(hash);
    });
    return () => {
      cancelled = true;
    };
  }, [previewMode, watermarkResult, previewLinkInput, masterUrl, opportunityId]);

  async function handlePreviewFile(file: File | undefined) {
    if (!file) return;
    setSubmissionError(null);
    setWatermarkedLoading(true);
    try {
      const result = await createWatermarkedPreview(file);
      setWatermarkResult(result);
    } catch (err) {
      setWatermarkResult(null);
      setSubmissionError(
        err instanceof Error ? err.message : "Failed to watermark preview image."
      );
    } finally {
      setWatermarkedLoading(false);
    }
  }

  async function handleSubmitBountyWork(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmissionError(null);
    setSubmissionFieldErrors({});

    let previewUrl = "";
    if (previewMode === "upload") {
      if (!watermarkResult) {
        setSubmissionError("Upload a preview image to apply the automatic watermark.");
        requestAnimationFrame(() => submissionErrorRef.current?.focus());
        return;
      }
      previewUrl = watermarkResult.dataUrl;
    } else {
      const previewCheck = validateCloudAllowlistUrl(previewLinkInput);
      if (!previewCheck.ok || !previewCheck.normalizedUrl) {
        const msg =
          "Preview URL must be HTTPS from a supported file host (e.g. figma.com, loom.com, drive.google.com).";
        setSubmissionFieldErrors({ previewLink: msg });
        setSubmissionError(msg);
        previewLinkRef.current?.focus();
        return;
      }
      previewUrl = previewCheck.normalizedUrl;
    }

    const masterCheck = validateCloudAllowlistUrl(masterUrl);
    if (!masterCheck.ok || !masterCheck.normalizedUrl) {
      const msg = `Master deliverable URL must be HTTPS from a supported file host (${CLOUD_DOMAIN_ALLOWLIST.join(", ")}).`;
      setSubmissionFieldErrors({ masterUrl: msg });
      setSubmissionError(msg);
      masterUrlRef.current?.focus();
      return;
    }

    setSubmittingWork(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        router.push(`/auth?returnTo=/opportunities/${opportunityId}`);
        return;
      }

      const res = await fetch(`/api/opportunities/${opportunityId}/submissions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          previewUrl,
          previewSummary: previewSummary.trim() || undefined,
          masterUrl: masterCheck.normalizedUrl,
          masterNote: masterNote.trim() || undefined,
        }),
      });

      const json = (await res.json()) as {
        submission?: SubmissionItem;
        error?: string;
      };
      if (!res.ok || !json.submission) {
        setSubmissionError(json.error ?? "Failed to submit work.");
        setSubmittingWork(false);
        requestAnimationFrame(() => submissionErrorRef.current?.focus());
        return;
      }

      closeSubmitModal();
      setWatermarkResult(null);
      setPreviewLinkInput("");
      setPreviewSummary("");
      setMasterUrl("");
      setMasterNote("");
      setActionBanner({
        message: `Submission recorded with timestamped authorship proof (${json.submission.proofSha256.slice(0, 12)}...).`,
      });
      await loadDetail();
    } catch {
      setSubmissionError("Network error while submitting work.");
    } finally {
      setSubmittingWork(false);
    }
  }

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
      await loadDetail();
    } catch {
      setActionError("Network error while verifying funds.");
    } finally {
      setVerifyingFunds(false);
    }
  }

  async function handleSelectWinner(submissionId: string) {
    setActionError(null);
    setActionBanner(null);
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
        invoiceSlug?: string;
        error?: string;
      };

      if (!res.ok || !json.paymentUrl) {
        setWinnerModalError(json.error ?? "Failed to select winner.");
        return;
      }

      setWinnerTargetSubmission(null);
      setActionBanner({
        message:
          "Winner selected and checkout invoice created. Complete payment to unlock the master deliverable.",
        paymentUrl: json.paymentUrl,
      });
      await loadDetail();
    } catch {
      setWinnerModalError("Network error while creating winner invoice.");
    } finally {
      setSelectingWinnerId(null);
    }
  }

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

    const tokenConfig = getTokensForChain(proposalChainId).find(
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
        proposal?: ProposalItem;
        error?: string;
      };
      if (!res.ok || !json.proposal) {
        setProposalError(json.error ?? "Failed to send proposal.");
        setSubmittingProposal(false);
        requestAnimationFrame(() => proposalErrorRef.current?.focus());
        return;
      }

      closeProposalModal();
      setPitch("");
      setPortfolioUrl("");
      setProposedBudgetAmount("");
      setActionBanner({
        message: "Proposal sent to the hiring team.",
      });
      await loadDetail();
    } catch {
      setProposalError("Network error while sending proposal.");
    } finally {
      setSubmittingProposal(false);
    }
  }

  function openHireModal(proposal: ProposalItem) {
    setHireError(null);

    const opp = data?.opportunity;
    const initialChain: SupportedChainId =
      opp?.budgetChainId && isSupportedChainId(opp.budgetChainId)
        ? opp.budgetChainId
        : 8453;
    const chainTokens = getTokensForChain(initialChain);
    const matchedToken = opp?.budgetTokenSymbol
      ? chainTokens.find((t) => t.symbol === opp.budgetTokenSymbol)
      : undefined;
    const initialTokenSymbol: SupportedTokenSymbol =
      matchedToken?.symbol ?? "USDC";
    const initialDecimals =
      matchedToken?.decimals ?? resolveOpportunityDecimals(opp);

    setHireChainId(initialChain);
    setHireTokenSymbol(initialTokenSymbol);
    setHireMilestones(
      splitTwoMilestones(proposal.proposedBudgetUnits, initialDecimals)
    );
    setHireTargetProposal(proposal);
  }

  async function handleConfirmHire(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hireTargetProposal) return;
    setHireError(null);

    if (hireMilestones.length < 2 || hireMilestones.length > 5) {
      setHireError("Contract hiring requires between 2 and 5 sequential milestones.");
      requestAnimationFrame(() => hireErrorRef.current?.focus());
      return;
    }

    const tokenConfig = getTokensForChain(hireChainId).find(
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
          proposalId: hireTargetProposal.id,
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

      closeHireModal();
      setActionBanner({
        message:
          "Talent hired, sequential milestone invoice created, and direct contact unlocked.",
        paymentUrl: json.paymentUrl,
      });
      await loadDetail();
    } catch {
      setHireError("Network error while creating milestone invoice.");
    } finally {
      setHiringSubmitting(false);
    }
  }

  const opp = data?.opportunity;
  const viewer = data?.viewer;
  const submissions = data?.submissions ?? [];
  const proposals = data?.proposals ?? [];
  const winnerAvailableTokens = getTokensForChain(winnerChainId);
  const proposalAvailableTokens = getTokensForChain(proposalChainId);
  const hireAvailableTokens = getTokensForChain(hireChainId);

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
          <div className="flex items-center gap-2 rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-8 text-sm text-[var(--hira-ink-secondary)]">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            <span>Loading opportunity details...</span>
          </div>
        ) : error || !opp ? (
          <div
            role="alert"
            className="rounded-[var(--hira-radius-card)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] p-6 text-sm text-[var(--hira-status-error-fg)]"
          >
            <p className="font-semibold">{error ?? "Opportunity not found."}</p>
            <Link href="/opportunities" className="mt-3 inline-block underline">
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
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-[var(--hira-radius-pill)] border border-[var(--hira-border)] bg-[var(--hira-subtle)] px-3 py-1 text-xs font-medium text-[var(--hira-ink)]">
                    {formatJobTypeLabel(opp.jobType)}
                  </span>
                  <span className="rounded-[var(--hira-radius-pill)] border border-[var(--hira-border)] px-3 py-1 text-xs font-medium text-[var(--hira-ink-secondary)]">
                    {opp.category === "TECH" ? "Tech" : "Non-Tech"}
                  </span>
                  <span className="rounded-[var(--hira-radius-pill)] bg-[var(--hira-subtle)] px-3 py-1 text-xs text-[var(--hira-ink-secondary)]">
                    {opp.origin === "NATIVE" ? "On Hira" : opp.sourceName}
                  </span>
                  <StatusBadge status={opp.status} />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {opp.fundsVerified ? (
                    <span
                      title={
                        opp.fundsVerifiedAt
                          ? `Verified ${new Date(opp.fundsVerifiedAt).toLocaleString()}`
                          : "Verified at creation"
                      }
                      className="inline-flex items-center gap-1 rounded-[var(--hira-radius-pill)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] px-3 py-1 text-xs font-medium text-[var(--hira-status-paid-fg)]"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Funds verified
                      {opp.fundsVerifiedAt
                        ? ` (${new Date(opp.fundsVerifiedAt).toLocaleDateString()})`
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
                  {opp.deadlineAt ? (
                    <p className="tabular-money mt-1 text-xs text-[var(--hira-ink-muted)]">
                      Due {new Date(opp.deadlineAt).toLocaleDateString()}
                    </p>
                  ) : null}
                </div>
              </div>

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
                ) : opp.deadlineAt && new Date(opp.deadlineAt).getTime() <= Date.now() ? (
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
                    onClick={() => {
                      setSubmissionError(null);
                      setSubmissionFieldErrors({});
                      setSubmitOpen(true);
                    }}
                  >
                    <Upload className="h-4 w-4" aria-hidden="true" />
                    Submit work (protected preview)
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    size="lg"
                    onClick={() => {
                      setProposalError(null);
                      setProposalFieldErrors({});
                      setProposalOpen(true);
                    }}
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
                                      ? shortAddress(sub.talentWalletAddress)
                                      : "Participant")}
                                  {sub.isMine ? " (You)" : ""}
                                </p>
                                <p className="tabular-money text-xs text-[var(--hira-ink-muted)]">
                                  {new Date(sub.createdAt).toLocaleString()}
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
                                disabled={selectingWinnerId !== null}
                                onClick={() => openWinnerModal(sub)}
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
                              {prop.talentName ?? shortAddress(prop.talentWalletAddress)}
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
                                <dd className="flex items-center gap-1 font-semibold">
                                  <Mail className="h-3 w-3" aria-hidden="true" />
                                  {prop.contact.email ?? "Not provided"}
                                </dd>
                              </div>
                              <div>
                                <dt className="font-medium opacity-80">Telegram</dt>
                                <dd className="flex items-center gap-1 font-semibold">
                                  <MessageSquare className="h-3 w-3" aria-hidden="true" />
                                  {prop.contact.telegramHandle ?? "Not provided"}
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
                              onClick={() => openHireModal(prop)}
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

      {/* Native <dialog>: Bounty Dual-Layer Submit Work Modal */}
      <Dialog
        open={submitOpen}
        onClose={closeSubmitModal}
        ariaLabelledBy="submit-work-title"
        className="w-[min(94vw,620px)] p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="submit-work-title" className="font-display text-xl font-bold">
              Submit work (protected preview)
            </h2>
            <p className="mt-1 text-xs text-[var(--hira-ink-secondary)]">
              Separate your public watermarked preview from your encrypted master deliverable.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close submit work modal"
            onClick={closeSubmitModal}
            className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] text-[var(--hira-ink-secondary)] hover:bg-[var(--hira-subtle)] hover:text-[var(--hira-ink)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {submissionError ? (
          <div
            ref={submissionErrorRef}
            tabIndex={-1}
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] p-3 text-xs text-[var(--hira-status-error-fg)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{submissionError}</span>
          </div>
        ) : null}

        <form onSubmit={handleSubmitBountyWork} noValidate className="mt-5 space-y-5">
          {/* Box 1: Public Watermarked Preview */}
          <section className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[var(--hira-ink)]">
                1. Public preview (auto-watermarked)
              </h3>
              <div className="inline-flex gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-1">
                <button
                  type="button"
                  aria-pressed={previewMode === "upload"}
                  onClick={() => setPreviewMode("upload")}
                  className={cn(
                    "inline-flex min-h-11 cursor-pointer items-center rounded-[6px] px-3 py-2 text-xs font-medium transition-colors",
                    previewMode === "upload"
                      ? "bg-[var(--hira-cta-bg)] text-[var(--hira-cta-text)]"
                      : "text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
                  )}
                >
                  Upload image
                </button>
                <button
                  type="button"
                  aria-pressed={previewMode === "link"}
                  onClick={() => setPreviewMode("link")}
                  className={cn(
                    "inline-flex min-h-11 cursor-pointer items-center rounded-[6px] px-3 py-2 text-xs font-medium transition-colors",
                    previewMode === "link"
                      ? "bg-[var(--hira-cta-bg)] text-[var(--hira-cta-text)]"
                      : "text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
                  )}
                >
                  View-only URL
                </button>
              </div>
            </div>

            {previewMode === "upload" ? (
              <div className="mt-3">
                <label
                  htmlFor="bounty-preview-file"
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragActive(false);
                    const file = e.dataTransfer.files?.[0];
                    void handlePreviewFile(file);
                  }}
                  className={cn(
                    "flex cursor-pointer flex-col items-center justify-center rounded-[var(--hira-radius-control)] border border-dashed p-5 text-center transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--hira-accent-text)]",
                    dragActive
                      ? "border-[var(--hira-accent)] bg-[var(--hira-accent-soft)]"
                      : "border-[var(--hira-input-border)] bg-[var(--hira-surface)] hover:border-[var(--hira-input-border-hover)]"
                  )}
                >
                  <ImagePlus
                    className="h-6 w-6 text-[var(--hira-ink-muted)]"
                    aria-hidden="true"
                  />
                  <span className="mt-2 text-xs font-medium text-[var(--hira-ink)]">
                    Drop PNG, JPG, or WebP here, or click to browse
                  </span>
                  <span className="mt-1 text-xs text-[var(--hira-ink-muted)]">
                    Automatically stamped with &ldquo;{WATERMARK_TEXT}&rdquo; in your browser
                  </span>
                  <input
                    id="bounty-preview-file"
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="visually-hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      void handlePreviewFile(file);
                    }}
                  />
                </label>

                {watermarkedLoading ? (
                  <div className="mt-3 flex items-center gap-2 text-xs text-[var(--hira-ink-secondary)]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    <span>Applying diagonal canvas watermark...</span>
                  </div>
                ) : null}

                {watermarkResult ? (
                  <div className="mt-3 rounded-[8px] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={watermarkResult.dataUrl}
                      alt="Auto-watermarked preview"
                      width={watermarkResult.width}
                      height={watermarkResult.height}
                      className="max-h-48 h-auto w-full rounded-[6px] object-contain"
                    />
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--hira-ink-secondary)]">
                      <span className="tabular-money">
                        {watermarkResult.width}x{watermarkResult.height} ·{" "}
                        {Math.round(watermarkResult.sizeBytes / 1024)} KB ·{" "}
                        {watermarkResult.durationMs}ms
                      </span>
                      <span className="tabular-money text-[var(--hira-accent-text)]">
                        SHA-256: {watermarkResult.sha256.slice(0, 12)}...
                      </span>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="mt-3">
                <label
                  htmlFor="bounty-preview-url"
                  className="block text-xs font-medium text-[var(--hira-ink)]"
                >
                  Supported preview URL (Figma, Loom, Vimeo, Google Drive)
                </label>
                <Input
                  ref={previewLinkRef}
                  id="bounty-preview-url"
                  type="url"
                  value={previewLinkInput}
                  aria-invalid={submissionFieldErrors.previewLink ? "true" : "false"}
                  aria-describedby={
                    submissionFieldErrors.previewLink
                      ? "bounty-preview-url-error"
                      : undefined
                  }
                  onChange={(e) => {
                    setPreviewLinkInput(e.target.value);
                    if (submissionFieldErrors.previewLink) {
                      setSubmissionFieldErrors((prev) => ({
                        ...prev,
                        previewLink: undefined,
                      }));
                    }
                  }}
                  placeholder="https://www.figma.com/file/..."
                  className="mt-1.5"
                />
                {submissionFieldErrors.previewLink ? (
                  <p
                    id="bounty-preview-url-error"
                    className="mt-1.5 text-xs text-[var(--hira-status-error-fg)]"
                  >
                    {submissionFieldErrors.previewLink}
                  </p>
                ) : null}
              </div>
            )}

            <div className="mt-3">
              <label
                htmlFor="bounty-preview-summary"
                className="block text-xs font-medium text-[var(--hira-ink)]"
              >
                Summary note <span className="font-normal text-[var(--hira-ink-muted)]">(optional)</span>
              </label>
              <Input
                id="bounty-preview-summary"
                value={previewSummary}
                onChange={(e) => setPreviewSummary(e.target.value)}
                placeholder="Brief walkthrough of what is included in this submission"
                className="mt-1.5"
              />
            </div>
          </section>

          {/* Box 2: Locked Master Deliverable */}
          <section className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-4">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--hira-ink)]">
              <Lock className="h-4 w-4 text-[var(--hira-ink)]" aria-hidden="true" />
              2. Locked master deliverable (encrypted until paid)
            </h3>
            <p className="mt-1 text-xs text-[var(--hira-ink-muted)]">
              Supported file hosts: {CLOUD_DOMAIN_ALLOWLIST.join(", ")}
            </p>

            <div className="mt-3">
              <label
                htmlFor="bounty-master-url"
                className="block text-xs font-medium text-[var(--hira-ink)]"
              >
                Master link (HTTPS)
              </label>
              <Input
                ref={masterUrlRef}
                id="bounty-master-url"
                type="url"
                required
                value={masterUrl}
                aria-invalid={submissionFieldErrors.masterUrl ? "true" : "false"}
                aria-describedby={
                  submissionFieldErrors.masterUrl
                    ? "bounty-master-url-error"
                    : undefined
                }
                onChange={(e) => {
                  setMasterUrl(e.target.value);
                  if (submissionFieldErrors.masterUrl) {
                    setSubmissionFieldErrors((prev) => ({
                      ...prev,
                      masterUrl: undefined,
                    }));
                  }
                }}
                placeholder="https://github.com/org/repo or https://drive.google.com/..."
                className="mt-1.5"
              />
              {submissionFieldErrors.masterUrl ? (
                <p
                  id="bounty-master-url-error"
                  className="mt-1.5 text-xs text-[var(--hira-status-error-fg)]"
                >
                  {submissionFieldErrors.masterUrl}
                </p>
              ) : null}
            </div>

            <div className="mt-3">
              <label
                htmlFor="bounty-master-note"
                className="block text-xs font-medium text-[var(--hira-ink)]"
              >
                Access password or handover instructions{" "}
                <span className="font-normal text-[var(--hira-ink-muted)]">(optional)</span>
              </label>
              <Input
                id="bounty-master-note"
                value={masterNote}
                onChange={(e) => setMasterNote(e.target.value)}
                placeholder="Archive password or release branch notes"
                className="mt-1.5"
              />
            </div>

            {computedProofHash ? (
              <div className="mt-3 flex items-center gap-2 rounded-[6px] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] px-3 py-2 text-xs text-[var(--hira-status-paid-fg)]">
                <FileCheck2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="tabular-money truncate">
                  Timestamped authorship proof (SHA-256): {computedProofHash}
                </span>
              </div>
            ) : null}
          </section>

          <div className="flex items-center justify-end gap-3 border-t border-[var(--hira-border)] pt-4">
            <Button
              variant="outline"
              onClick={closeSubmitModal}
              disabled={submittingWork}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submittingWork}>
              {submittingWork ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Encrypting &amp; submitting...
                </>
              ) : (
                "Submit protected work"
              )}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Native <dialog>: Contract Send Proposal Modal */}
      <Dialog
        open={proposalOpen}
        onClose={closeProposalModal}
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
            onClick={closeProposalModal}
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

        <form onSubmit={handleSubmitProposal} noValidate className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="proposal-pitch"
              className="block text-sm font-medium text-[var(--hira-ink)]"
            >
              Pitch & execution plan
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
                placeholder="1500"
                className="tabular-money mt-1.5"
              />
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
              onClick={closeProposalModal}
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

      {/* Native <dialog>: Company Hire & Set Milestones Modal */}
      <Dialog
        open={hireTargetProposal !== null}
        onClose={closeHireModal}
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
                {hireTargetProposal?.talentName ??
                  shortAddress(hireTargetProposal?.talentWalletAddress ?? null)}
              </span>{" "}
              unlocks direct contact and creates a sequential milestone invoice.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close hire modal"
            onClick={closeHireModal}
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

          {(() => {
            const hireTokenConfig = hireAvailableTokens.find(
              (t) => t.symbol === hireTokenSymbol
            );
            const hireDecimals = hireTokenConfig?.decimals ?? 6;
            const oppProposalDecimals = resolveOpportunityDecimals(data?.opportunity);
            const oppProposalSymbol =
              data?.opportunity.budgetTokenSymbol ?? hireTokenSymbol;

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

            const proposedUnits = hireTargetProposal?.proposedBudgetUnits
              ? BigInt(hireTargetProposal.proposedBudgetUnits)
              : null;
            const proposedFormatted =
              proposedUnits !== null
                ? formatUnitsSmart(proposedUnits.toString(), oppProposalDecimals)
                : null;
            const totalFormatted = formatUnitsSmart(
              milestonesTotalUnits.toString(),
              hireDecimals
            );
            const sameAssetComparison =
              proposedUnits !== null &&
              oppProposalSymbol === hireTokenSymbol &&
              oppProposalDecimals === hireDecimals;
            const diffUnits = sameAssetComparison
              ? milestonesTotalUnits - proposedUnits
              : null;

            return (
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
                      {formatUnitsSmart(
                        (diffUnits > 0n ? diffUnits : -diffUnits).toString(),
                        hireDecimals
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
            );
          })()}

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
                        amount: "250",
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

            {hireMilestones.map((milestone, idx) => (
              <div
                key={milestone.id}
                className="flex flex-col gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-3 sm:flex-row sm:items-center"
              >
                <span className="tabular-money text-xs font-semibold text-[var(--hira-ink-muted)]">
                  #{idx + 1}
                </span>
                <Input
                  aria-label={`Milestone ${idx + 1} title`}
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
                  placeholder="500"
                  className="tabular-money min-h-11 w-full text-base md:text-sm sm:w-28"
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
            ))}
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-[var(--hira-border)] pt-4">
            <Button
              variant="outline"
              onClick={closeHireModal}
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

      {/* Native <dialog>: Confirm Bounty Winner & Payout Asset */}
      <Dialog
        open={winnerTargetSubmission !== null}
        onClose={closeWinnerModal}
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
              Selecting a winner closes this bounty to other submissions and creates a payment invoice. The encrypted master deliverable unlocks automatically when payment settles.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close winner confirmation"
            onClick={closeWinnerModal}
            disabled={selectingWinnerId !== null}
            className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] text-[var(--hira-ink-secondary)] hover:bg-[var(--hira-subtle)] hover:text-[var(--hira-ink)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {winnerTargetSubmission ? (
          <div className="mt-4 space-y-4">
            <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-3.5 text-xs">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[var(--hira-ink)]">
                    {winnerTargetSubmission.talentName ??
                      shortAddress(winnerTargetSubmission.talentWalletAddress)}
                  </p>
                  <p className="tabular-money mt-0.5 text-[var(--hira-ink-muted)]">
                    Proof SHA-256: {winnerTargetSubmission.proofSha256.slice(0, 16)}...
                  </p>
                </div>
                {data?.opportunity.budgetUnits ? (
                  <div className="shrink-0 text-right">
                    <span className="block text-[11px] text-[var(--hira-ink-muted)]">
                      Bounty reward
                    </span>
                    <span className="tabular-money inline-flex items-center gap-1 text-sm font-semibold text-[var(--hira-ink)]">
                      {data.opportunity.budgetTokenSymbol ? (
                        <TokenIcon
                          symbol={data.opportunity.budgetTokenSymbol}
                          size={15}
                        />
                      ) : null}
                      {formatUnitsSmart(
                        data.opportunity.budgetUnits,
                        resolveOpportunityDecimals(data.opportunity)
                      )}{" "}
                      {data.opportunity.budgetTokenSymbol ?? ""}
                    </span>
                  </div>
                ) : null}
              </div>

              {winnerTargetSubmission.previewUrl.startsWith("data:image/") ? (
                <div className="mt-3 aspect-[16/9] w-full overflow-hidden rounded-[6px] border border-[var(--hira-border)] bg-[var(--hira-surface)]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={winnerTargetSubmission.previewUrl}
                    alt="Selected winner preview"
                    width={640}
                    height={360}
                    className="h-full w-full object-contain"
                  />
                </div>
              ) : (
                <a
                  href={winnerTargetSubmission.previewUrl}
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
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{winnerModalError}</span>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[var(--hira-border)] pt-4">
              <Button
                variant="outline"
                autoFocus
                onClick={closeWinnerModal}
                disabled={selectingWinnerId !== null}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                disabled={selectingWinnerId !== null}
                onClick={() => void handleSelectWinner(winnerTargetSubmission.id)}
              >
                {selectingWinnerId === winnerTargetSubmission.id ? (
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
      <PublicFooter maxWidth="6xl" />
    </div>
  );
}

export default function OpportunityDetailPage() {
  const { ready, authenticated, getAccessToken } = usePrivySession();
  return (
    <OpportunityDetailInner
      authReady={ready}
      authenticated={authenticated}
      getAccessToken={getAccessToken}
    />
  );
}
