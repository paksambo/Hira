"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Link2,
  Loader2,
  Lock,
  Plus,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { isAddress } from "viem";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { HiraLogo } from "@/components/ui/hira-logo";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { TokenIcon } from "@/components/ui/token-icon";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { CLOUD_DOMAIN_ALLOWLIST, validateCloudAllowlistUrl } from "@/config/allowlist";
import { CHAIN_LIST, getChainConfig, type SupportedChainId } from "@/config/chains";
import {
  formatTokenOptionLabel,
  getTokenBySymbol,
  getTokensForChain,
  isRegionalToken,
  type SupportedTokenSymbol,
} from "@/config/tokens";
import type { PaymentType } from "@/db/schema";
import { useIdrxRate } from "@/hooks/use-idrx-rate";
import { formatUsdApproxFromIdrxUnits } from "@/lib/fx-format";
import { HIRA_PLATFORM_FEE_BPS } from "@/lib/fees";
import {
  applyFeeBps,
  formatCurrencyDisplay,
  formatTokenAmount,
  parseTokenAmount,
  sumMilestoneUnits,
} from "@/lib/money";
import { NON_CUSTODIAL_SETTLEMENT_NOTE } from "@/lib/status";
import { cn } from "@/lib/utils";

interface MilestoneDraft {
  id: string;
  title: string;
  amount: string;
  handoverUrl: string;
  handoverNote: string;
}

const EXPIRY_OPTIONS = [
  { days: 3, label: "3 days" },
  { days: 7, label: "7 days (Default)" },
  { days: 14, label: "14 days" },
  { days: 30, label: "30 days" },
] as const;

const INVOICE_DRAFT_STORAGE_KEY = "hira:invoice-draft:v1";

interface StoredInvoiceDraft {
  duplicatedFrom?: string;
  paymentType?: PaymentType;
  title?: string;
  description?: string;
  recipientAddress?: string;
  targetChainId?: number;
  targetTokenSymbol?: string;
  expiryDays?: number;
  fullAmount?: string;
  fullHandoverUrl?: string;
  fullHandoverNote?: string;
  milestones?: MilestoneDraft[];
}

function createMilestoneDraft(index: number): MilestoneDraft {
  return {
    id: `ms-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`,
    title: `Milestone ${index}`,
    amount: "",
    handoverUrl: "",
    handoverNote: "",
  };
}

export default function NewInvoicePage() {
  const { user, getAccessToken } = useWorkspace();

  const initialChainId: SupportedChainId =
    user.defaultPayoutChainId && getChainConfig(user.defaultPayoutChainId)
      ? (user.defaultPayoutChainId as SupportedChainId)
      : 8453;
  const initialTokens = getTokensForChain(initialChainId);
  const initialTokenSymbol: SupportedTokenSymbol =
    user.defaultPayoutToken &&
    initialTokens.some((t) => t.symbol === user.defaultPayoutToken)
      ? (user.defaultPayoutToken as SupportedTokenSymbol)
      : (initialTokens[0]?.symbol ?? "USDC");

  const [paymentType, setPaymentType] = useState<PaymentType>("FULL");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [recipientAddress, setRecipientAddress] = useState(
    user.walletAddress ?? ""
  );
  const [targetChainId, setTargetChainId] =
    useState<SupportedChainId>(initialChainId);
  const [targetTokenSymbol, setTargetTokenSymbol] =
    useState<SupportedTokenSymbol>(initialTokenSymbol);
  const [expiryDays, setExpiryDays] = useState<number>(7);

  // FULL mode inputs
  const [fullAmount, setFullAmount] = useState("");
  const [fullHandoverUrl, setFullHandoverUrl] = useState("");
  const [fullHandoverNote, setFullHandoverNote] = useState("");

  // MILESTONE mode inputs (2..5 sequential milestones)
  const [milestones, setMilestones] = useState<MilestoneDraft[]>([
    { ...createMilestoneDraft(1), title: "Milestone 1: Kickoff & Setup" },
    { ...createMilestoneDraft(2), title: "Milestone 2: Final Delivery" },
  ]);
  const [draftNotice, setDraftNotice] = useState<string | null>(null);
  const draftHydratedRef = useRef(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    title?: string;
    recipientAddress?: string;
    fullAmount?: string;
    fullHandoverUrl?: string;
    milestones?: Record<string, { title?: string; amount?: string; handoverUrl?: string }>;
  }>({});
  const [createdResult, setCreatedResult] = useState<{
    slug: string;
    paymentUrl: string;
    title: string;
    totalFormatted: string;
    tokenSymbol: string;
    chainName: string;
    stepCount: number;
  } | null>(null);

  const successCardRef = useRef<HTMLDivElement>(null);
  const errorSummaryRef = useRef<HTMLDivElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const recipientInputRef = useRef<HTMLInputElement>(null);
  const fullAmountRef = useRef<HTMLInputElement>(null);
  const fullHandoverUrlRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (draftHydratedRef.current) return;
    draftHydratedRef.current = true;
    try {
      const raw = window.sessionStorage.getItem(INVOICE_DRAFT_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as StoredInvoiceDraft;
      if (!parsed || typeof parsed !== "object") return;
      if (parsed.paymentType === "FULL" || parsed.paymentType === "MILESTONE") {
        setPaymentType(parsed.paymentType);
      }
      if (typeof parsed.title === "string") setTitle(parsed.title);
      if (typeof parsed.description === "string") setDescription(parsed.description);
      if (typeof parsed.recipientAddress === "string" && parsed.recipientAddress) {
        setRecipientAddress(parsed.recipientAddress);
      }
      if (typeof parsed.targetChainId === "number" && getChainConfig(parsed.targetChainId)) {
        const nextChain = parsed.targetChainId as SupportedChainId;
        setTargetChainId(nextChain);
        const tokens = getTokensForChain(nextChain);
        if (
          typeof parsed.targetTokenSymbol === "string" &&
          tokens.some((t) => t.symbol === parsed.targetTokenSymbol)
        ) {
          setTargetTokenSymbol(parsed.targetTokenSymbol as SupportedTokenSymbol);
        }
      }
      if (
        typeof parsed.expiryDays === "number" &&
        EXPIRY_OPTIONS.some((o) => o.days === parsed.expiryDays)
      ) {
        setExpiryDays(parsed.expiryDays);
      }
      if (typeof parsed.fullAmount === "string") setFullAmount(parsed.fullAmount);
      if (typeof parsed.fullHandoverUrl === "string") {
        setFullHandoverUrl(parsed.fullHandoverUrl);
      }
      if (typeof parsed.fullHandoverNote === "string") {
        setFullHandoverNote(parsed.fullHandoverNote);
      }
      if (Array.isArray(parsed.milestones) && parsed.milestones.length >= 2) {
        setMilestones(
          parsed.milestones.slice(0, 5).map((m, idx) => ({
            id: typeof m.id === "string" ? m.id : `ms-restored-${idx}`,
            title: typeof m.title === "string" ? m.title : `Milestone ${idx + 1}`,
            amount: typeof m.amount === "string" ? m.amount : "",
            handoverUrl: typeof m.handoverUrl === "string" ? m.handoverUrl : "",
            handoverNote: typeof m.handoverNote === "string" ? m.handoverNote : "",
          }))
        );
      }
      if (typeof parsed.duplicatedFrom === "string" && parsed.duplicatedFrom) {
        setDraftNotice(`Duplicated from "${parsed.duplicatedFrom}". Review amounts and add fresh deliverables before creating.`);
      } else if (parsed.title || parsed.fullAmount || parsed.milestones?.some((m) => m.amount)) {
        setDraftNotice("Restored your unsaved invoice draft from this session.");
      }
    } catch {
      // Ignore malformed session drafts.
    }
  }, []);

  useEffect(() => {
    if (!draftHydratedRef.current || createdResult) return;
    const hasContent =
      Boolean(title.trim()) ||
      Boolean(description.trim()) ||
      Boolean(fullAmount.trim()) ||
      Boolean(fullHandoverUrl.trim()) ||
      milestones.some(
        (m) => Boolean(m.amount.trim()) || Boolean(m.handoverUrl.trim())
      );
    try {
      if (!hasContent) {
        window.sessionStorage.removeItem(INVOICE_DRAFT_STORAGE_KEY);
        return;
      }
      const payload: StoredInvoiceDraft = {
        paymentType,
        title,
        description,
        recipientAddress,
        targetChainId,
        targetTokenSymbol,
        expiryDays,
        fullAmount,
        fullHandoverUrl,
        fullHandoverNote,
        milestones,
      };
      window.sessionStorage.setItem(
        INVOICE_DRAFT_STORAGE_KEY,
        JSON.stringify(payload)
      );
    } catch {
      // Ignore storage quota errors.
    }
  }, [
    createdResult,
    paymentType,
    title,
    description,
    recipientAddress,
    targetChainId,
    targetTokenSymbol,
    expiryDays,
    fullAmount,
    fullHandoverUrl,
    fullHandoverNote,
    milestones,
  ]);

  useEffect(() => {
    if (!createdResult) return;
    try {
      window.sessionStorage.removeItem(INVOICE_DRAFT_STORAGE_KEY);
    } catch {
      // Ignore storage errors.
    }
    requestAnimationFrame(() => {
      successCardRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
      successCardRef.current?.focus();
    });
  }, [createdResult]);

  function handleResetForAnother() {
    try {
      window.sessionStorage.removeItem(INVOICE_DRAFT_STORAGE_KEY);
    } catch {
      // Ignore storage errors.
    }
    setCreatedResult(null);
    setDraftNotice(null);
    setError(null);
    setFieldErrors({});
    setTitle("");
    setDescription("");
    setFullAmount("");
    setFullHandoverUrl("");
    setFullHandoverNote("");
    setMilestones([
      { ...createMilestoneDraft(1), title: "Milestone 1: Kickoff & Setup" },
      { ...createMilestoneDraft(2), title: "Milestone 2: Final Delivery" },
    ]);
    requestAnimationFrame(() => titleInputRef.current?.focus());
  }

  const availableTokens = useMemo(
    () => getTokensForChain(targetChainId),
    [targetChainId]
  );

  const selectedToken = useMemo(
    () =>
      getTokenBySymbol(targetChainId, targetTokenSymbol) ??
      availableTokens[0],
    [targetChainId, targetTokenSymbol, availableTokens]
  );

  const selectedChain = getChainConfig(targetChainId);
  const isRegionalSelected = Boolean(
    selectedToken && isRegionalToken(selectedToken)
  );
  const { idrxPerUsd } = useIdrxRate(isRegionalSelected);

  const parsedPreview = useMemo(() => {
    const decimals = selectedToken?.decimals ?? 6;
    if (paymentType === "FULL") {
      try {
        const units = fullAmount.trim()
          ? parseTokenAmount(fullAmount.trim(), decimals)
          : 0n;
        return {
          totalUnits: units,
          valid: units > 0n,
          steps: [
            {
              order: 1,
              title: title.trim() || "Invoice Settlement",
              units,
              hasHandover: Boolean(fullHandoverUrl.trim()),
            },
          ],
        };
      } catch {
        return {
          totalUnits: 0n,
          valid: false,
          steps: [
            {
              order: 1,
              title: title.trim() || "Invoice Settlement",
              units: 0n,
              hasHandover: Boolean(fullHandoverUrl.trim()),
            },
          ],
        };
      }
    }

    const parsedSteps = milestones.map((m, idx) => {
      let units = 0n;
      try {
        if (m.amount.trim()) {
          units = parseTokenAmount(m.amount.trim(), decimals);
        }
      } catch {
        units = 0n;
      }
      return {
        order: idx + 1,
        title: m.title.trim() || `Milestone ${idx + 1}`,
        units,
        hasHandover: Boolean(m.handoverUrl.trim()),
      };
    });

    const totalUnits = sumMilestoneUnits(parsedSteps.map((s) => s.units));
    const allPositive = parsedSteps.every((s) => s.units > 0n);

    return {
      totalUnits,
      valid: allPositive && totalUnits > 0n,
      steps: parsedSteps,
    };
  }, [
    paymentType,
    fullAmount,
    fullHandoverUrl,
    title,
    milestones,
    selectedToken?.decimals,
  ]);

  const feeEstimate = useMemo(() => {
    if (parsedPreview.totalUnits <= 0n) return null;
    return applyFeeBps(parsedPreview.totalUnits, HIRA_PLATFORM_FEE_BPS);
  }, [parsedPreview.totalUnits]);

  function handleAddMilestone() {
    if (milestones.length >= 5) return;
    setMilestones((prev) => [...prev, createMilestoneDraft(prev.length + 1)]);
  }

  function handleRemoveMilestone(id: string) {
    if (milestones.length <= 2) return;
    setMilestones((prev) => prev.filter((m) => m.id !== id));
  }

  function updateMilestone(
    id: string,
    patch: Partial<Omit<MilestoneDraft, "id">>
  ) {
    setMilestones((prev) =>
      prev.map((m) => (m.id === id ? { ...m, ...patch } : m))
    );
    setFieldErrors((prev) => {
      if (!prev.milestones?.[id]) return prev;
      const nextMs = { ...prev.milestones };
      const current = { ...nextMs[id] };
      if ("title" in patch) delete current.title;
      if ("amount" in patch) delete current.amount;
      if ("handoverUrl" in patch) delete current.handoverUrl;
      nextMs[id] = current;
      return { ...prev, milestones: nextMs };
    });
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setFieldErrors({});

    if (!selectedToken) {
      setError("Select a supported settlement network and asset.");
      requestAnimationFrame(() => errorSummaryRef.current?.focus());
      return;
    }

    const nextFieldErrors: {
      title?: string;
      recipientAddress?: string;
      fullAmount?: string;
      fullHandoverUrl?: string;
      milestones?: Record<string, { title?: string; amount?: string; handoverUrl?: string }>;
    } = {};
    let firstInvalidFocus: (() => void) | null = null;
    let firstErrorMessage: string | null = null;
    let errorCount = 0;

    const recordError = (msg: string, focusFn: () => void) => {
      errorCount += 1;
      if (!firstErrorMessage) {
        firstErrorMessage = msg;
        firstInvalidFocus = focusFn;
      }
    };

    const cleanTitle = title.trim();
    if (cleanTitle.length < 2) {
      const msg = "Enter an invoice title of at least 2 characters.";
      nextFieldErrors.title = msg;
      recordError(msg, () => titleInputRef.current?.focus());
    }

    const cleanRecipient = recipientAddress.trim();
    if (!isAddress(cleanRecipient)) {
      const msg = "Enter a valid EVM recipient wallet address starting with 0x.";
      nextFieldErrors.recipientAddress = msg;
      recordError(msg, () => recipientInputRef.current?.focus());
    }

    let milestonePayload: Array<{
      title: string;
      amountUnits: string;
      handoverUrl?: string;
      handoverNote?: string;
    }> = [];

    if (paymentType === "FULL") {
      let amountUnitsBigInt: bigint | null = null;
      try {
        amountUnitsBigInt = parseTokenAmount(
          fullAmount.trim(),
          selectedToken.decimals
        );
        if (amountUnitsBigInt <= 0n) {
          const msg = "Invoice amount must be greater than zero.";
          nextFieldErrors.fullAmount = msg;
          recordError(msg, () => fullAmountRef.current?.focus());
        }
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : "Enter a valid positive invoice amount.";
        nextFieldErrors.fullAmount = msg;
        recordError(msg, () => fullAmountRef.current?.focus());
      }

      const trimmedUrl = fullHandoverUrl.trim();
      if (trimmedUrl) {
        const allowCheck = validateCloudAllowlistUrl(trimmedUrl);
        if (!allowCheck.ok) {
          const msg = `Handover URL must use HTTPS on a supported file host (${CLOUD_DOMAIN_ALLOWLIST.join(", ")}).`;
          nextFieldErrors.fullHandoverUrl = msg;
          recordError(msg, () => fullHandoverUrlRef.current?.focus());
        }
      }

      if (amountUnitsBigInt && amountUnitsBigInt > 0n) {
        milestonePayload = [
          {
            title: cleanTitle,
            amountUnits: amountUnitsBigInt.toString(),
            ...(trimmedUrl ? { handoverUrl: trimmedUrl } : {}),
            ...(fullHandoverNote.trim()
              ? { handoverNote: fullHandoverNote.trim() }
              : {}),
          },
        ];
      }
    } else {
      if (milestones.length < 2 || milestones.length > 5) {
        recordError(
          "Milestone invoices require between 2 and 5 sequential milestones.",
          () => errorSummaryRef.current?.focus()
        );
      } else {
        const msErrors: Record<
          string,
          { title?: string; amount?: string; handoverUrl?: string }
        > = {};

        for (let i = 0; i < milestones.length; i++) {
          const ms = milestones[i]!;
          const currentMsErr: {
            title?: string;
            amount?: string;
            handoverUrl?: string;
          } = {};

          const msTitle = ms.title.trim();
          if (msTitle.length < 2) {
            const msg = `Milestone ${i + 1} needs a descriptive title.`;
            currentMsErr.title = msg;
            recordError(msg, () =>
              document.getElementById(`ms-title-${ms.id}`)?.focus()
            );
          }

          let amountUnitsBigInt: bigint | null = null;
          try {
            amountUnitsBigInt = parseTokenAmount(
              ms.amount.trim(),
              selectedToken.decimals
            );
            if (amountUnitsBigInt <= 0n) {
              const msg = `Milestone ${i + 1} amount must be greater than zero.`;
              currentMsErr.amount = msg;
              recordError(msg, () =>
                document.getElementById(`ms-amount-${ms.id}`)?.focus()
              );
            }
          } catch (err) {
            const msg = `Milestone ${i + 1}: ${
              err instanceof Error ? err.message : "Enter a valid amount."
            }`;
            currentMsErr.amount = msg;
            recordError(msg, () =>
              document.getElementById(`ms-amount-${ms.id}`)?.focus()
            );
          }

          const trimmedUrl = ms.handoverUrl.trim();
          if (trimmedUrl) {
            const allowCheck = validateCloudAllowlistUrl(trimmedUrl);
            if (!allowCheck.ok) {
              const msg = `Milestone ${i + 1} handover URL must use HTTPS on a supported file host (${CLOUD_DOMAIN_ALLOWLIST.join(", ")}).`;
              currentMsErr.handoverUrl = msg;
              recordError(msg, () =>
                document.getElementById(`ms-url-${ms.id}`)?.focus()
              );
            }
          }

          if (Object.keys(currentMsErr).length > 0) {
            msErrors[ms.id] = currentMsErr;
          } else if (amountUnitsBigInt && amountUnitsBigInt > 0n) {
            milestonePayload.push({
              title: msTitle,
              amountUnits: amountUnitsBigInt.toString(),
              ...(trimmedUrl ? { handoverUrl: trimmedUrl } : {}),
              ...(ms.handoverNote.trim()
                ? { handoverNote: ms.handoverNote.trim() }
                : {}),
            });
          }
        }

        if (Object.keys(msErrors).length > 0) {
          nextFieldErrors.milestones = msErrors;
        }
      }
    }

    if (errorCount > 0) {
      setFieldErrors(nextFieldErrors);
      setError(
        errorCount === 1
          ? firstErrorMessage
          : `Please fix ${errorCount} highlighted fields before creating the invoice.`
      );
      requestAnimationFrame(() => firstInvalidFocus?.());
      return;
    }

    setSubmitting(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        setError("Session expired. Please sign in again.");
        setSubmitting(false);
        requestAnimationFrame(() => errorSummaryRef.current?.focus());
        return;
      }

      const expiresAt = new Date(
        Date.now() + expiryDays * 24 * 60 * 60 * 1000
      ).toISOString();

      const res = await fetch("/api/invoices", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          mode: "INVOICE",
          paymentType,
          title: cleanTitle,
          description: description.trim() || undefined,
          recipientAddress: cleanRecipient.toLowerCase(),
          targetChainId,
          targetTokenAddress: selectedToken.address,
          targetTokenSymbol: selectedToken.symbol,
          targetTokenDecimals: selectedToken.decimals,
          expiresAt,
          milestones: milestonePayload,
        }),
      });

      const data = (await res.json()) as {
        invoice?: { slug: string };
        paymentUrl?: string;
        error?: string;
      };

      if (!res.ok || !data.invoice) {
        setError(data.error ?? "Could not create invoice. Please check your inputs.");
        setSubmitting(false);
        requestAnimationFrame(() => errorSummaryRef.current?.focus());
        return;
      }

      const slug = data.invoice.slug;
      const totalFormatted = formatTokenAmount(
        parsedPreview.totalUnits,
        selectedToken.decimals,
        isRegionalSelected ? 0 : 2
      );
      setCreatedResult({
        slug,
        paymentUrl: data.paymentUrl ?? `/pay/${slug}`,
        title: cleanTitle,
        totalFormatted,
        tokenSymbol: selectedToken.symbol,
        chainName: selectedChain?.name ?? `Chain ${targetChainId}`,
        stepCount: milestonePayload.length,
      });
    } catch {
      setError("Network error while creating invoice. Please try again.");
      requestAnimationFrame(() => errorSummaryRef.current?.focus());
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link
            href="/invoices"
            className="inline-flex min-h-11 items-center gap-1.5 text-xs font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to invoices
          </Link>
          <h1 className="mt-2 font-display text-2xl font-bold text-[var(--hira-ink)] sm:text-3xl">
            Create invoice
          </h1>
          <p className="mt-1 text-sm text-[var(--hira-ink-secondary)]">
            Set a single payout or 2 to 5 sequential milestones with payment-gated file handover.
          </p>
        </div>
      </div>

      {createdResult ? (
        <section
          ref={successCardRef}
          tabIndex={-1}
          aria-labelledby="invoice-ready-title"
          className="rounded-[var(--hira-radius-card)] border border-[var(--hira-accent-border)] bg-[var(--hira-surface)] p-6 sm:p-8"
        >
          <div className="flex items-start gap-3.5">
            <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--hira-accent-soft)] text-[var(--hira-accent)]">
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <h2
                id="invoice-ready-title"
                className="font-display text-xl font-bold text-[var(--hira-ink)]"
              >
                Invoice link ready
              </h2>
              <p className="mt-1 text-sm text-[var(--hira-ink-secondary)]">
                Share this link with your client. Encrypted deliverables stay locked until payment settles on-chain.
              </p>

              <dl className="mt-4 grid grid-cols-1 gap-3 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-4 text-xs sm:grid-cols-3">
                <div>
                  <dt className="text-[var(--hira-ink-muted)]">Invoice</dt>
                  <dd className="mt-0.5 font-semibold text-[var(--hira-ink)]">
                    {createdResult.title}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--hira-ink-muted)]">Total</dt>
                  <dd className="tabular-money mt-0.5 inline-flex items-center gap-1.5 font-semibold text-[var(--hira-ink)]">
                    <TokenIcon symbol={createdResult.tokenSymbol} size={15} />
                    {createdResult.totalFormatted} {createdResult.tokenSymbol}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--hira-ink-muted)]">Settlement</dt>
                  <dd className="mt-0.5 font-medium text-[var(--hira-ink)]">
                    {createdResult.chainName} ({createdResult.stepCount}{" "}
                    {createdResult.stepCount === 1 ? "stage" : "milestones"})
                  </dd>
                </div>
              </dl>

              <div className="mt-4 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-3.5 py-2.5">
                <span className="block text-[11px] font-medium text-[var(--hira-ink-muted)]">
                  Hosted checkout URL
                </span>
                <p className="tabular-money mt-0.5 break-all text-xs font-medium text-[var(--hira-ink)]">
                  {createdResult.paymentUrl}
                </p>
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-2.5">
                <CopyButton
                  variant="primary"
                  size="sm"
                  getValue={() =>
                    createdResult.paymentUrl.startsWith("http")
                      ? createdResult.paymentUrl
                      : `${window.location.origin}${createdResult.paymentUrl}`
                  }
                  label="Copy payment link"
                  copiedLabel="Copied link"
                  copiedAnnouncement="Payment link copied to clipboard."
                />
                <Link
                  href={`/pay/${createdResult.slug}`}
                  className="inline-flex min-h-11 items-center rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-4 py-2 text-xs font-medium text-[var(--hira-ink)] hover:bg-[var(--hira-subtle)]"
                >
                  Open checkout
                </Link>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleResetForAnother}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Create another invoice
                </Button>
                <Link
                  href="/invoices"
                  className="inline-flex min-h-11 items-center rounded-[var(--hira-radius-control)] px-3 py-2 text-xs font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)] hover:underline"
                >
                  View all invoices
                </Link>
              </div>
            </div>
          </div>
        </section>
      ) : (
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left Column: Invoice Builder Form */}
        <form
          onSubmit={handleSubmit}
          noValidate
          className="space-y-6 rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 sm:p-6 xl:col-span-7"
        >
          {draftNotice ? (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-3.5 py-2.5 text-xs text-[var(--hira-ink-secondary)]"
            >
              <span>{draftNotice}</span>
              <button
                type="button"
                onClick={handleResetForAnother}
                className="inline-flex min-h-11 items-center rounded-[var(--hira-radius-control)] px-2.5 font-medium text-[var(--hira-ink)] underline hover:text-[var(--hira-accent-text)]"
              >
                Discard draft
              </button>
            </div>
          ) : null}

          {error ? (
            <div
              ref={errorSummaryRef}
              tabIndex={-1}
              role="alert"
              className="flex items-start gap-2.5 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] px-3.5 py-3 text-sm text-[var(--hira-status-error-fg)]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          ) : null}

          <fieldset>
            <legend className="text-sm font-medium text-[var(--hira-ink)]">
              Payment structure
            </legend>
            <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label
                htmlFor="type-full"
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-[var(--hira-radius-control)] border p-3.5 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--hira-accent-text)]",
                  paymentType === "FULL"
                    ? "border-[var(--hira-ink)] bg-[var(--hira-subtle)]"
                    : "border-[var(--hira-border)] bg-[var(--hira-surface)] hover:border-[var(--hira-border-hover)]"
                )}
              >
                <input
                  id="type-full"
                  type="radio"
                  name="paymentType"
                  value="FULL"
                  checked={paymentType === "FULL"}
                  onChange={() => setPaymentType("FULL")}
                  className="mt-1 h-4 w-4 shrink-0"
                />
                <span>
                  <span className="block text-sm font-semibold text-[var(--hira-ink)]">
                    Full payment
                  </span>
                  <span className="mt-0.5 block text-xs text-[var(--hira-ink-secondary)]">
                    Single lump-sum payout with optional file unlock.
                  </span>
                </span>
              </label>

              <label
                htmlFor="type-milestone"
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-[var(--hira-radius-control)] border p-3.5 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--hira-accent-text)]",
                  paymentType === "MILESTONE"
                    ? "border-[var(--hira-ink)] bg-[var(--hira-subtle)]"
                    : "border-[var(--hira-border)] bg-[var(--hira-surface)] hover:border-[var(--hira-border-hover)]"
                )}
              >
                <input
                  id="type-milestone"
                  type="radio"
                  name="paymentType"
                  value="MILESTONE"
                  checked={paymentType === "MILESTONE"}
                  onChange={() => setPaymentType("MILESTONE")}
                  className="mt-1 h-4 w-4 shrink-0"
                />
                <span>
                  <span className="block text-sm font-semibold text-[var(--hira-ink)]">
                    Sequential milestones
                  </span>
                  <span className="mt-0.5 block text-xs text-[var(--hira-ink-secondary)]">
                    2 to 5 stages settled strictly in order.
                  </span>
                </span>
              </label>
            </div>
          </fieldset>

          <div className="space-y-4">
            <div>
              <label
                htmlFor="invoice-title"
                className="block text-sm font-medium text-[var(--hira-ink)]"
              >
                Invoice title <span className="text-[var(--hira-danger-text)]">*</span>
              </label>
              <Input
                ref={titleInputRef}
                id="invoice-title"
                name="title"
                required
                minLength={2}
                maxLength={120}
                placeholder="e.g. Design System & Landing Sprint"
                value={title}
                aria-invalid={fieldErrors.title ? "true" : "false"}
                aria-describedby={
                  fieldErrors.title ? "invoice-title-error" : undefined
                }
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (fieldErrors.title) {
                    setFieldErrors((prev) => ({ ...prev, title: undefined }));
                  }
                }}
                className="mt-1.5"
              />
              {fieldErrors.title ? (
                <p
                  id="invoice-title-error"
                  className="mt-1.5 text-xs text-[var(--hira-status-error-fg)]"
                >
                  {fieldErrors.title}
                </p>
              ) : null}
            </div>

            <div>
              <label
                htmlFor="invoice-description"
                className="block text-sm font-medium text-[var(--hira-ink)]"
              >
                Scope / notes{" "}
                <span className="font-normal text-[var(--hira-ink-muted)]">
                  (optional)
                </span>
              </label>
              <Textarea
                id="invoice-description"
                name="description"
                rows={3}
                maxLength={600}
                placeholder="Deliverables included, timeline, or billing reference..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="mt-1.5"
              />
            </div>

            <div>
              <label
                htmlFor="recipient-address"
                className="block text-sm font-medium text-[var(--hira-ink)]"
              >
                Recipient payout address <span className="text-[var(--hira-danger-text)]">*</span>
              </label>
              <Input
                ref={recipientInputRef}
                id="recipient-address"
                name="recipientAddress"
                required
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="0x..."
                value={recipientAddress}
                aria-invalid={fieldErrors.recipientAddress ? "true" : "false"}
                aria-describedby={
                  fieldErrors.recipientAddress
                    ? "recipient-address-error"
                    : undefined
                }
                onChange={(e) => {
                  setRecipientAddress(e.target.value);
                  if (fieldErrors.recipientAddress) {
                    setFieldErrors((prev) => ({
                      ...prev,
                      recipientAddress: undefined,
                    }));
                  }
                }}
                className="tabular-money mt-1.5 text-base md:text-sm"
              />
              {fieldErrors.recipientAddress ? (
                <p
                  id="recipient-address-error"
                  className="mt-1.5 text-xs text-[var(--hira-status-error-fg)]"
                >
                  {fieldErrors.recipientAddress}
                </p>
              ) : null}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="target-chain"
                  className="block text-sm font-medium text-[var(--hira-ink)]"
                >
                  Target network
                </label>
                <Select
                  id="target-chain"
                  name="targetChainId"
                  value={targetChainId}
                  onChange={(e) => {
                    const nextChain = Number(e.target.value) as SupportedChainId;
                    setTargetChainId(nextChain);
                    const nextTokens = getTokensForChain(nextChain);
                    if (!nextTokens.some((t) => t.symbol === targetTokenSymbol)) {
                      setTargetTokenSymbol(nextTokens[0]?.symbol ?? "USDC");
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
                  htmlFor="target-token"
                  className="block text-sm font-medium text-[var(--hira-ink)]"
                >
                  Settlement asset
                </label>
                <div className="relative mt-1.5">
                  <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2">
                    <TokenIcon
                      symbol={selectedToken?.symbol ?? targetTokenSymbol}
                      size={18}
                    />
                  </span>
                  <Select
                    id="target-token"
                    name="targetTokenSymbol"
                    value={selectedToken?.symbol ?? targetTokenSymbol}
                    onChange={(e) =>
                      setTargetTokenSymbol(e.target.value as SupportedTokenSymbol)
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

              <div>
                <label
                  htmlFor="expiry-days"
                  className="block text-sm font-medium text-[var(--hira-ink)]"
                >
                  Link expiry
                </label>
                <Select
                  id="expiry-days"
                  name="expiryDays"
                  value={expiryDays}
                  onChange={(e) => setExpiryDays(Number(e.target.value))}
                  className="mt-1.5 min-h-12"
                >
                  {EXPIRY_OPTIONS.map((opt) => (
                    <option key={opt.days} value={opt.days}>
                      {opt.label}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            {isRegionalSelected ? (
              <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--hira-status-paid-fg)]">
                IDRX is pegged to Indonesian Rupiah (IDR). International clients
                will see the approximate USD value on checkout and can still pay
                in USDC, USDT, or DAI with automatic conversion to IDRX.
              </div>
            ) : null}
          </div>

          {paymentType === "FULL" ? (
            <div className="space-y-4 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-4">
              <div>
                <label
                  htmlFor="full-amount"
                  className="block text-sm font-medium text-[var(--hira-ink)]"
                >
                  Amount ({selectedToken?.symbol ?? "USDC"}){" "}
                  <span className="text-[var(--hira-danger-text)]">*</span>
                </label>
                <Input
                  ref={fullAmountRef}
                  id="full-amount"
                  name="fullAmount"
                  type="text"
                  inputMode="decimal"
                  required
                  placeholder="500.00"
                  value={fullAmount}
                  aria-invalid={fieldErrors.fullAmount ? "true" : "false"}
                  aria-describedby={
                    fieldErrors.fullAmount ? "full-amount-error" : undefined
                  }
                  onChange={(e) => {
                    setFullAmount(e.target.value);
                    if (fieldErrors.fullAmount) {
                      setFieldErrors((prev) => ({
                        ...prev,
                        fullAmount: undefined,
                      }));
                    }
                  }}
                  className="tabular-money mt-1.5"
                />
                {fieldErrors.fullAmount ? (
                  <p
                    id="full-amount-error"
                    className="mt-1.5 text-xs text-[var(--hira-status-error-fg)]"
                  >
                    {fieldErrors.fullAmount}
                  </p>
                ) : null}
              </div>

              <div className="border-t border-[var(--hira-border)] pt-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--hira-ink)]">
                  <Lock className="h-3.5 w-3.5 text-[var(--hira-accent)]" aria-hidden="true" />
                  Payment-gated handover (optional)
                </div>
                <p className="text-xs text-[var(--hira-ink-secondary)]">
                  Encrypted at rest and revealed only after payment completes. Supported file hosts:{" "}
                  {CLOUD_DOMAIN_ALLOWLIST.join(", ")}.
                </p>

                <div>
                  <label
                    htmlFor="full-handover-url"
                    className="block text-xs font-medium text-[var(--hira-ink)]"
                  >
                    Deliverable URL
                  </label>
                  <Input
                    ref={fullHandoverUrlRef}
                    id="full-handover-url"
                    name="fullHandoverUrl"
                    type="url"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder="https://drive.google.com/file/d/..."
                    value={fullHandoverUrl}
                    aria-invalid={fieldErrors.fullHandoverUrl ? "true" : "false"}
                    aria-describedby={
                      fieldErrors.fullHandoverUrl
                        ? "full-handover-url-error"
                        : undefined
                    }
                    onChange={(e) => {
                      setFullHandoverUrl(e.target.value);
                      if (fieldErrors.fullHandoverUrl) {
                        setFieldErrors((prev) => ({
                          ...prev,
                          fullHandoverUrl: undefined,
                        }));
                      }
                    }}
                    className="mt-1 text-base md:text-sm"
                  />
                  {fieldErrors.fullHandoverUrl ? (
                    <p
                      id="full-handover-url-error"
                      className="mt-1.5 text-xs text-[var(--hira-status-error-fg)]"
                    >
                      {fieldErrors.fullHandoverUrl}
                    </p>
                  ) : null}
                </div>

                <div>
                  <label
                    htmlFor="full-handover-note"
                    className="block text-xs font-medium text-[var(--hira-ink)]"
                  >
                    Access password / note
                  </label>
                  <Input
                    id="full-handover-note"
                    name="fullHandoverNote"
                    type="text"
                    placeholder="Optional archive password or instructions"
                    value={fullHandoverNote}
                    onChange={(e) => setFullHandoverNote(e.target.value)}
                    className="mt-1 text-base md:text-sm"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--hira-ink)]">
                    Sequential milestones ({milestones.length}/5)
                  </h2>
                  <p className="text-xs text-[var(--hira-ink-secondary)]">
                    Each milestone unlocks automatically after the previous one settles.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={milestones.length >= 5}
                  onClick={handleAddMilestone}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add milestone
                </Button>
              </div>

              <div className="space-y-3">
                {milestones.map((ms, index) => (
                  <div
                    key={ms.id}
                    className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--hira-ink)]">
                        <span className="tabular-money inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--hira-cta-bg)] text-[11px] text-[var(--hira-cta-text)]">
                          {index + 1}
                        </span>
                        {index === 0
                          ? "Payable first"
                          : `Unlocks after milestone ${index}`}
                      </span>

                      {milestones.length > 2 ? (
                        <button
                          type="button"
                          onClick={() => handleRemoveMilestone(ms.id)}
                          aria-label={`Remove milestone ${index + 1}`}
                          className="inline-flex min-h-11 items-center gap-1 rounded-[6px] px-2.5 text-xs text-[var(--hira-status-error-fg)] hover:bg-[var(--hira-status-error-bg)] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Remove
                        </button>
                      ) : null}
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div className="sm:col-span-2">
                        <label
                          htmlFor={`ms-title-${ms.id}`}
                          className="block text-xs font-medium text-[var(--hira-ink)]"
                        >
                          Milestone title
                        </label>
                        <Input
                          id={`ms-title-${ms.id}`}
                          required
                          value={ms.title}
                          aria-invalid={
                            fieldErrors.milestones?.[ms.id]?.title
                              ? "true"
                              : "false"
                          }
                          aria-describedby={
                            fieldErrors.milestones?.[ms.id]?.title
                              ? `ms-title-error-${ms.id}`
                              : undefined
                          }
                          onChange={(e) =>
                            updateMilestone(ms.id, { title: e.target.value })
                          }
                          className="mt-1 min-h-11 text-base md:text-sm"
                        />
                        {fieldErrors.milestones?.[ms.id]?.title ? (
                          <p
                            id={`ms-title-error-${ms.id}`}
                            className="mt-1 text-xs text-[var(--hira-status-error-fg)]"
                          >
                            {fieldErrors.milestones[ms.id]?.title}
                          </p>
                        ) : null}
                      </div>

                      <div>
                        <label
                          htmlFor={`ms-amount-${ms.id}`}
                          className="block text-xs font-medium text-[var(--hira-ink)]"
                        >
                          Amount ({selectedToken?.symbol ?? "USDC"})
                        </label>
                        <Input
                          id={`ms-amount-${ms.id}`}
                          type="text"
                          inputMode="decimal"
                          required
                          placeholder="250.00"
                          value={ms.amount}
                          aria-invalid={
                            fieldErrors.milestones?.[ms.id]?.amount
                              ? "true"
                              : "false"
                          }
                          aria-describedby={
                            fieldErrors.milestones?.[ms.id]?.amount
                              ? `ms-amount-error-${ms.id}`
                              : undefined
                          }
                          onChange={(e) =>
                            updateMilestone(ms.id, { amount: e.target.value })
                          }
                          className="tabular-money mt-1 min-h-11 text-base md:text-sm"
                        />
                        {fieldErrors.milestones?.[ms.id]?.amount ? (
                          <p
                            id={`ms-amount-error-${ms.id}`}
                            className="mt-1 text-xs text-[var(--hira-status-error-fg)]"
                          >
                            {fieldErrors.milestones[ms.id]?.amount}
                          </p>
                        ) : null}
                      </div>
                    </div>

                    <details
                      open={Boolean(
                        ms.handoverUrl ||
                          ms.handoverNote ||
                          fieldErrors.milestones?.[ms.id]?.handoverUrl
                      )}
                      className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3 py-1"
                    >
                      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)] [&::-webkit-details-marker]:hidden">
                        <span className="inline-flex items-center gap-1.5">
                          <Lock className="h-3.5 w-3.5 text-[var(--hira-accent)]" aria-hidden="true" />
                          Payment-gated handover (optional)
                        </span>
                        <span className="text-xs text-[var(--hira-ink-muted)]">
                          {ms.handoverUrl.trim() ? "Attached" : "Add link"}
                        </span>
                      </summary>

                      <p className="border-t border-[var(--hira-border)] pt-2.5 text-xs text-[var(--hira-ink-muted)]">
                        Deliverable links stay encrypted until this milestone settles.{" "}
                        <Link
                          href="/help#handover"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-medium text-[var(--hira-ink-secondary)] underline hover:text-[var(--hira-ink)]"
                        >
                          How handover protection works
                        </Link>
                      </p>

                      <div className="grid grid-cols-1 gap-3 pt-2.5 pb-2 sm:grid-cols-2">
                        <div>
                          <label
                            htmlFor={`ms-url-${ms.id}`}
                            className="block text-xs font-medium text-[var(--hira-ink)]"
                          >
                            Handover URL (optional)
                          </label>
                          <Input
                            id={`ms-url-${ms.id}`}
                            type="url"
                            autoCorrect="off"
                            autoCapitalize="none"
                            spellCheck={false}
                            placeholder="https://figma.com/file/..."
                            value={ms.handoverUrl}
                            aria-invalid={
                              fieldErrors.milestones?.[ms.id]?.handoverUrl
                                ? "true"
                                : "false"
                            }
                            aria-describedby={
                              fieldErrors.milestones?.[ms.id]?.handoverUrl
                                ? `ms-url-error-${ms.id}`
                                : undefined
                            }
                            onChange={(e) =>
                              updateMilestone(ms.id, {
                                handoverUrl: e.target.value,
                              })
                            }
                            className="mt-1 min-h-11 text-base md:text-sm"
                          />
                          {fieldErrors.milestones?.[ms.id]?.handoverUrl ? (
                            <p
                              id={`ms-url-error-${ms.id}`}
                              className="mt-1 text-xs text-[var(--hira-status-error-fg)]"
                            >
                              {fieldErrors.milestones[ms.id]?.handoverUrl}
                            </p>
                          ) : null}
                        </div>

                        <div>
                          <label
                            htmlFor={`ms-note-${ms.id}`}
                            className="block text-xs font-medium text-[var(--hira-ink)]"
                          >
                            Access note / password
                          </label>
                          <Input
                            id={`ms-note-${ms.id}`}
                            type="text"
                            placeholder="Optional password"
                            value={ms.handoverNote}
                            onChange={(e) =>
                              updateMilestone(ms.id, {
                                handoverNote: e.target.value,
                              })
                            }
                            className="mt-1 min-h-11 text-base md:text-sm"
                          />
                        </div>
                      </div>
                    </details>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--hira-border)] pt-5">
            <div className="text-sm text-[var(--hira-ink-secondary)]">
              Total:{" "}
              <span className="tabular-money font-semibold text-[var(--hira-ink)]">
                {formatCurrencyDisplay(
                  parsedPreview.totalUnits,
                  selectedToken?.decimals ?? 6,
                  selectedToken?.symbol
                )}{" "}
                {selectedToken?.symbol ?? "USDC"}
              </span>
            </div>

            <Button type="submit" variant="primary" size="lg" disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Creating link...
                </>
              ) : (
                "Create invoice"
              )}
            </Button>
          </div>
        </form>

        {/* Right Column: Live /pay/[slug] Preview Panel */}
        <aside className="xl:col-span-5">
          <div className="rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 sm:p-6 xl:sticky xl:top-8">
            <div className="flex items-center justify-between border-b border-[var(--hira-border)] pb-4">
              <div className="flex items-center gap-2.5">
                <HiraLogo size={24} />
                <span className="text-xs text-[var(--hira-ink-muted)]">
                  Checkout preview
                </span>
              </div>
              <span className="rounded-[var(--hira-radius-pill)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--hira-ink-secondary)]">
                Hosted checkout
              </span>
            </div>

            <div className="mt-5 space-y-4">
              <div>
                <h2 className="font-display text-lg font-bold text-[var(--hira-ink)]">
                  {title.trim() || "Untitled invoice"}
                </h2>
                {description.trim() ? (
                  <p className="mt-1 text-xs leading-relaxed text-[var(--hira-ink-secondary)]">
                    {description.trim()}
                  </p>
                ) : null}
              </div>

              <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-4">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs text-[var(--hira-ink-secondary)]">
                    Settlement total
                  </span>
                  <div className="text-right">
                    <span className="tabular-money inline-flex items-center gap-2 text-2xl font-bold text-[var(--hira-ink)]">
                      <TokenIcon
                        symbol={selectedToken?.symbol ?? "USDC"}
                        size={22}
                      />
                      {formatCurrencyDisplay(
                        parsedPreview.totalUnits,
                        selectedToken?.decimals ?? 6,
                        selectedToken?.symbol
                      )}{" "}
                      {selectedToken?.symbol ?? "USDC"}
                    </span>
                    {isRegionalSelected && parsedPreview.totalUnits > 0n ? (
                      <span className="tabular-money block text-xs font-medium text-[var(--hira-accent-text)]">
                        Approx.{" "}
                        {formatUsdApproxFromIdrxUnits(
                          parsedPreview.totalUnits,
                          selectedToken?.decimals ?? 2,
                          idrxPerUsd
                        ) ?? "$0.00"}{" "}
                        USD
                      </span>
                    ) : null}
                  </div>
                </div>
                <div className="mt-2 flex items-center justify-between text-xs text-[var(--hira-ink-muted)]">
                  <span>Destination</span>
                  <span className="font-medium text-[var(--hira-ink)]">
                    {selectedChain?.name ?? "Base"}
                  </span>
                </div>
                {feeEstimate ? (
                  <div className="mt-1.5 space-y-0.5 text-xs text-[var(--hira-ink-muted)]">
                    <div className="flex items-center justify-between">
                      <span>Estimated swap/bridge fee (0.3%)</span>
                      <span className="tabular-money">
                        {formatCurrencyDisplay(
                          feeEstimate.feeUnits,
                          selectedToken?.decimals ?? 6,
                          selectedToken?.symbol,
                          4
                        )}{" "}
                        {selectedToken?.symbol ?? "USDC"}
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--hira-ink-muted)]">
                      0% if paid in the same asset and network.
                    </p>
                  </div>
                ) : null}
              </div>

              <div>
                <h3 className="text-xs font-semibold text-[var(--hira-ink-secondary)]">
                  {paymentType === "MILESTONE"
                    ? "Sequential milestones"
                    : "Payment stage"}
                </h3>
                <ol className="mt-2 space-y-2">
                  {parsedPreview.steps.map((step, idx) => (
                    <li
                      key={step.order}
                      className={cn(
                        "flex items-center justify-between gap-3 rounded-[var(--hira-radius-control)] border px-3 py-2.5 text-xs",
                        idx === 0
                          ? "border-[var(--hira-ink)] bg-[var(--hira-surface)]"
                          : "border-[var(--hira-border)] bg-[var(--hira-canvas)] text-[var(--hira-ink-muted)]"
                      )}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        {idx === 0 ? (
                          <Clock className="h-3.5 w-3.5 shrink-0 text-[var(--hira-ink)]" aria-hidden="true" />
                        ) : (
                          <Lock className="h-3.5 w-3.5 shrink-0 text-[var(--hira-ink-muted)]" aria-hidden="true" />
                        )}
                        <span className="truncate font-medium">
                          {step.order}. {step.title}
                        </span>
                      </span>

                      <span className="flex items-center gap-2 shrink-0">
                        {step.hasHandover ? (
                          <Link2
                            role="img"
                            className="h-3.5 w-3.5 text-[var(--hira-accent)]"
                            aria-label="Handover attached"
                          />
                        ) : null}
                        <span className="tabular-money font-semibold">
                          {formatCurrencyDisplay(
                            step.units,
                            selectedToken?.decimals ?? 6,
                            selectedToken?.symbol
                          )}{" "}
                          {selectedToken?.symbol ?? "USDC"}
                        </span>
                      </span>
                    </li>
                  ))}
                </ol>
              </div>

              <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-3.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="flex items-center gap-1.5 font-medium text-[var(--hira-ink)]">
                    <ShieldCheck
                      className="h-4 w-4 text-[var(--hira-accent)]"
                      aria-hidden="true"
                    />
                    Payment-gated handover
                  </span>
                  <span className="rounded-[var(--hira-radius-pill)] bg-[var(--hira-status-locked-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--hira-status-locked-fg)]">
                    {parsedPreview.steps.some((s) => s.hasHandover)
                      ? "Encrypted until paid"
                      : "Optional"}
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-[var(--hira-ink-secondary)]">
                  Attached cloud deliverables unlock automatically on checkout once
                  settlement completes.
                </p>
              </div>

              <p className="border-t border-[var(--hira-border)] pt-3 text-[11px] leading-relaxed text-[var(--hira-ink-muted)]">
                {NON_CUSTODIAL_SETTLEMENT_NOTE}
              </p>
            </div>
          </div>
        </aside>
      </div>
      )}
    </div>
  );
}
