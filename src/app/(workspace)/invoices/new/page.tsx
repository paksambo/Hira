"use client";

import { useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Link2,
  Loader2,
  Lock,
  Plus,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { isAddress } from "viem";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { CLOUD_DOMAIN_ALLOWLIST, validateCloudAllowlistUrl } from "@/config/allowlist";
import { CHAIN_LIST, getChainConfig, type SupportedChainId } from "@/config/chains";
import { getTokenBySymbol, getTokensForChain, type SupportedTokenSymbol } from "@/config/tokens";
import type { PaymentType } from "@/db/schema";
import {
  applyFeeBps,
  formatTokenAmount,
  parseTokenAmount,
  sumMilestoneUnits,
} from "@/lib/money";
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

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdResult, setCreatedResult] = useState<{
    slug: string;
    paymentUrl: string;
  } | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const titleInputRef = useRef<HTMLInputElement>(null);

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
    return applyFeeBps(parsedPreview.totalUnits, 30);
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
  }

  async function handleCopyPaymentUrl(url: string) {
    try {
      const fullUrl = url.startsWith("http")
        ? url
        : `${window.location.origin}${url}`;
      await navigator.clipboard.writeText(fullUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // Clipboard unavailable.
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!selectedToken) {
      setError("Select a supported settlement network and asset.");
      return;
    }

    const cleanTitle = title.trim();
    if (cleanTitle.length < 2) {
      setError("Enter an invoice title of at least 2 characters.");
      titleInputRef.current?.focus();
      return;
    }

    const cleanRecipient = recipientAddress.trim();
    if (!isAddress(cleanRecipient)) {
      setError("Enter a valid EVM recipient wallet address starting with 0x.");
      return;
    }

    let milestonePayload: Array<{
      title: string;
      amountUnits: string;
      handoverUrl?: string;
      handoverNote?: string;
    }> = [];

    if (paymentType === "FULL") {
      let amountUnitsBigInt: bigint;
      try {
        amountUnitsBigInt = parseTokenAmount(
          fullAmount.trim(),
          selectedToken.decimals
        );
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Enter a valid positive invoice amount."
        );
        return;
      }
      if (amountUnitsBigInt <= 0n) {
        setError("Invoice amount must be greater than zero.");
        return;
      }

      const trimmedUrl = fullHandoverUrl.trim();
      if (trimmedUrl) {
        const allowCheck = validateCloudAllowlistUrl(trimmedUrl);
        if (!allowCheck.ok) {
          setError(
            `Handover URL must use HTTPS on an approved domain (${CLOUD_DOMAIN_ALLOWLIST.join(", ")}).`
          );
          return;
        }
      }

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
    } else {
      if (milestones.length < 2 || milestones.length > 5) {
        setError("Milestone invoices require between 2 and 5 sequential milestones.");
        return;
      }

      for (let i = 0; i < milestones.length; i++) {
        const ms = milestones[i]!;
        const msTitle = ms.title.trim();
        if (msTitle.length < 2) {
          setError(`Milestone ${i + 1} needs a descriptive title.`);
          return;
        }

        let amountUnitsBigInt: bigint;
        try {
          amountUnitsBigInt = parseTokenAmount(
            ms.amount.trim(),
            selectedToken.decimals
          );
        } catch (err) {
          setError(
            `Milestone ${i + 1}: ${
              err instanceof Error ? err.message : "Enter a valid amount."
            }`
          );
          return;
        }
        if (amountUnitsBigInt <= 0n) {
          setError(`Milestone ${i + 1} amount must be greater than zero.`);
          return;
        }

        const trimmedUrl = ms.handoverUrl.trim();
        if (trimmedUrl) {
          const allowCheck = validateCloudAllowlistUrl(trimmedUrl);
          if (!allowCheck.ok) {
            setError(
              `Milestone ${i + 1} handover URL must use HTTPS on an approved cloud domain (${CLOUD_DOMAIN_ALLOWLIST.join(", ")}).`
            );
            return;
          }
        }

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

    setSubmitting(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        setError("Session expired. Please sign in again.");
        setSubmitting(false);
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
        return;
      }

      const slug = data.invoice.slug;
      setCreatedResult({
        slug,
        paymentUrl: data.paymentUrl ?? `/pay/${slug}`,
      });
    } catch {
      setError("Network error while creating invoice. Please try again.");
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
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Invoices
          </Link>
          <h1 className="mt-2 font-display text-2xl font-bold text-[var(--hira-ink)] sm:text-3xl">
            Create Payment Link
          </h1>
          <p className="mt-1 text-sm text-[var(--hira-ink-secondary)]">
            Set a single payout or 2 to 5 sequential milestones with payment-gated file handover.
          </p>
        </div>
      </div>

      {createdResult ? (
        <div className="rounded-[var(--hira-radius-card)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <CheckCircle2
                className="mt-0.5 h-5 w-5 shrink-0 text-[var(--hira-accent)]"
                aria-hidden="true"
              />
              <div>
                <h2 className="font-display text-lg font-semibold text-[var(--hira-ink)]">
                  Invoice link ready
                </h2>
                <p className="mt-1 text-sm text-[var(--hira-status-paid-fg)]">
                  Share this link with your client. Handover deliverables stay encrypted until settled.
                </p>
                <p className="tabular-money mt-2 text-xs font-medium text-[var(--hira-ink)]">
                  {createdResult.paymentUrl}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                variant="outline"
                size="sm"
                onClick={() => void handleCopyPaymentUrl(createdResult.paymentUrl)}
              >
                {copiedUrl ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[var(--hira-accent)]" aria-hidden="true" />
                    Copied Link
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    Copy Payment Link
                  </>
                )}
              </Button>
              <Link
                href={`/pay/${createdResult.slug}`}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-3.5 py-2 text-xs font-medium text-[var(--hira-cta-text)] hover:bg-[var(--hira-cta-hover)]"
              >
                Open Checkout
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column: Invoice Builder Form */}
        <form
          onSubmit={handleSubmit}
          noValidate
          className="space-y-6 rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 lg:col-span-7"
        >
          {error ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-[var(--hira-radius-control)] border border-[#FECACA] bg-[var(--hira-status-error-bg)] px-3.5 py-3 text-sm text-[var(--hira-status-error-fg)]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          ) : null}

          <fieldset>
            <legend className="text-sm font-medium text-[var(--hira-ink)]">
              Payment Structure
            </legend>
            <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label
                htmlFor="type-full"
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-[var(--hira-radius-control)] border p-3.5 transition-colors",
                  paymentType === "FULL"
                    ? "border-[var(--hira-ink)] bg-[var(--hira-subtle)]"
                    : "border-[var(--hira-border)] bg-[var(--hira-surface)] hover:border-[#A1A1AA]"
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
                    Full Payment
                  </span>
                  <span className="mt-0.5 block text-xs text-[var(--hira-ink-secondary)]">
                    Single lump-sum payout with optional file unlock.
                  </span>
                </span>
              </label>

              <label
                htmlFor="type-milestone"
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-[var(--hira-radius-control)] border p-3.5 transition-colors",
                  paymentType === "MILESTONE"
                    ? "border-[var(--hira-ink)] bg-[var(--hira-subtle)]"
                    : "border-[var(--hira-border)] bg-[var(--hira-surface)] hover:border-[#A1A1AA]"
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
                    Sequential Milestones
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
                Invoice Title <span className="text-[#DC2626]">*</span>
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
                onChange={(e) => setTitle(e.target.value)}
                className="mt-1.5"
              />
            </div>

            <div>
              <label
                htmlFor="invoice-description"
                className="block text-sm font-medium text-[var(--hira-ink)]"
              >
                Scope / Notes{" "}
                <span className="font-normal text-[var(--hira-ink-muted)]">
                  (optional)
                </span>
              </label>
              <textarea
                id="invoice-description"
                name="description"
                rows={3}
                maxLength={600}
                placeholder="Deliverables included, timeline, or billing reference..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="mt-1.5 w-full rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3.5 py-2.5 text-base text-[var(--hira-ink)] placeholder:text-[var(--hira-ink-muted)]"
              />
            </div>

            <div>
              <label
                htmlFor="recipient-address"
                className="block text-sm font-medium text-[var(--hira-ink)]"
              >
                Recipient Payout Address <span className="text-[#DC2626]">*</span>
              </label>
              <Input
                id="recipient-address"
                name="recipientAddress"
                required
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="0x..."
                value={recipientAddress}
                onChange={(e) => setRecipientAddress(e.target.value)}
                className="tabular-money mt-1.5 text-sm"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="target-chain"
                  className="block text-sm font-medium text-[var(--hira-ink)]"
                >
                  Target Network
                </label>
                <select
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
                  className="mt-1.5 flex min-h-12 w-full rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3 py-2 text-base text-[var(--hira-ink)]"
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
                  htmlFor="target-token"
                  className="block text-sm font-medium text-[var(--hira-ink)]"
                >
                  Settlement Asset
                </label>
                <select
                  id="target-token"
                  name="targetTokenSymbol"
                  value={selectedToken?.symbol ?? targetTokenSymbol}
                  onChange={(e) =>
                    setTargetTokenSymbol(e.target.value as SupportedTokenSymbol)
                  }
                  className="mt-1.5 flex min-h-12 w-full rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3 py-2 text-base text-[var(--hira-ink)]"
                >
                  {availableTokens.map((token) => (
                    <option key={token.symbol} value={token.symbol}>
                      {token.symbol}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="expiry-days"
                  className="block text-sm font-medium text-[var(--hira-ink)]"
                >
                  Link Expiry
                </label>
                <select
                  id="expiry-days"
                  name="expiryDays"
                  value={expiryDays}
                  onChange={(e) => setExpiryDays(Number(e.target.value))}
                  className="mt-1.5 flex min-h-12 w-full rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3 py-2 text-base text-[var(--hira-ink)]"
                >
                  {EXPIRY_OPTIONS.map((opt) => (
                    <option key={opt.days} value={opt.days}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {paymentType === "FULL" ? (
            <div className="space-y-4 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-4">
              <div>
                <label
                  htmlFor="full-amount"
                  className="block text-sm font-medium text-[var(--hira-ink)]"
                >
                  Amount ({selectedToken?.symbol ?? "USDC"}){" "}
                  <span className="text-[#DC2626]">*</span>
                </label>
                <Input
                  id="full-amount"
                  name="fullAmount"
                  type="text"
                  inputMode="decimal"
                  required
                  placeholder="500.00"
                  value={fullAmount}
                  onChange={(e) => setFullAmount(e.target.value)}
                  className="tabular-money mt-1.5"
                />
              </div>

              <div className="border-t border-[var(--hira-border)] pt-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--hira-ink)]">
                  <Lock className="h-3.5 w-3.5 text-[var(--hira-accent)]" aria-hidden="true" />
                  Link-Gated Handover (Optional)
                </div>
                <p className="text-xs text-[var(--hira-ink-secondary)]">
                  Encrypted at rest and revealed only after payment completes. Approved hosts:{" "}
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
                    id="full-handover-url"
                    name="fullHandoverUrl"
                    type="url"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder="https://drive.google.com/file/d/..."
                    value={fullHandoverUrl}
                    onChange={(e) => setFullHandoverUrl(e.target.value)}
                    className="mt-1 text-sm"
                  />
                </div>

                <div>
                  <label
                    htmlFor="full-handover-note"
                    className="block text-xs font-medium text-[var(--hira-ink)]"
                  >
                    Access Password / Note
                  </label>
                  <Input
                    id="full-handover-note"
                    name="fullHandoverNote"
                    type="text"
                    placeholder="Optional archive password or instructions"
                    value={fullHandoverNote}
                    onChange={(e) => setFullHandoverNote(e.target.value)}
                    className="mt-1 text-sm"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--hira-ink)]">
                    Sequential Milestones ({milestones.length}/5)
                  </h2>
                  <p className="text-xs text-[var(--hira-ink-secondary)]">
                    Stage N stays locked until Stage N-1 is completed.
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
                  Add Milestone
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
                        <span className="tabular-money inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--hira-ink)] text-[11px] text-white">
                          {index + 1}
                        </span>
                        {index === 0
                          ? "Payable first"
                          : `Unlocks after Milestone ${index}`}
                      </span>

                      {milestones.length > 2 ? (
                        <button
                          type="button"
                          onClick={() => handleRemoveMilestone(ms.id)}
                          aria-label={`Remove milestone ${index + 1}`}
                          className="inline-flex min-h-8 items-center gap-1 rounded-[6px] px-2 text-xs text-[var(--hira-status-error-fg)] hover:bg-[var(--hira-status-error-bg)] cursor-pointer"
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
                          Milestone Title
                        </label>
                        <Input
                          id={`ms-title-${ms.id}`}
                          required
                          value={ms.title}
                          onChange={(e) =>
                            updateMilestone(ms.id, { title: e.target.value })
                          }
                          className="mt-1 min-h-11 text-sm"
                        />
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
                          onChange={(e) =>
                            updateMilestone(ms.id, { amount: e.target.value })
                          }
                          className="tabular-money mt-1 min-h-11 text-sm"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
                          onChange={(e) =>
                            updateMilestone(ms.id, {
                              handoverUrl: e.target.value,
                            })
                          }
                          className="mt-1 min-h-11 text-sm"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`ms-note-${ms.id}`}
                          className="block text-xs font-medium text-[var(--hira-ink)]"
                        >
                          Access Note / Password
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
                          className="mt-1 min-h-11 text-sm"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--hira-border)] pt-5">
            <div className="text-sm text-[var(--hira-ink-secondary)]">
              Total:{" "}
              <span className="tabular-money font-semibold text-[var(--hira-ink)]">
                {formatTokenAmount(
                  parsedPreview.totalUnits,
                  selectedToken?.decimals ?? 6,
                  2
                )}{" "}
                {selectedToken?.symbol ?? "USDC"}
              </span>
            </div>

            <Button type="submit" variant="primary" size="lg" disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Creating Link...
                </>
              ) : (
                <>
                  Create Payment Link
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </>
              )}
            </Button>
          </div>
        </form>

        {/* Right Column: Live /pay/[slug] Preview Panel */}
        <aside className="lg:col-span-5">
          <div className="rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 lg:sticky lg:top-8">
            <div className="flex items-center justify-between border-b border-[var(--hira-border)] pb-4">
              <div className="flex items-center gap-2.5">
                <Image
                  src="/brand/hira-logo-light.svg"
                  alt="Hira"
                  width={72}
                  height={22}
                  className="h-5 w-auto"
                />
                <span className="text-xs text-[var(--hira-ink-muted)]">
                  Checkout Preview
                </span>
              </div>
              <span className="rounded-[var(--hira-radius-pill)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--hira-ink-secondary)]">
                /pay/[slug]
              </span>
            </div>

            <div className="mt-5 space-y-4">
              <div>
                <h2 className="font-display text-lg font-bold text-[var(--hira-ink)]">
                  {title.trim() || "Untitled Invoice"}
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
                    Settlement Total
                  </span>
                  <span className="tabular-money text-2xl font-bold text-[var(--hira-ink)]">
                    {formatTokenAmount(
                      parsedPreview.totalUnits,
                      selectedToken?.decimals ?? 6,
                      2
                    )}{" "}
                    {selectedToken?.symbol ?? "USDC"}
                  </span>
                </div>
                <div className="mt-2 flex items-center justify-between text-xs text-[var(--hira-ink-muted)]">
                  <span>Destination</span>
                  <span className="font-medium text-[var(--hira-ink)]">
                    {selectedChain?.name ?? "Base"}
                  </span>
                </div>
                {feeEstimate ? (
                  <div className="mt-1.5 flex items-center justify-between text-xs text-[var(--hira-ink-muted)]">
                    <span>Hira platform fee (0.3%)</span>
                    <span className="tabular-money">
                      {formatTokenAmount(
                        feeEstimate.feeUnits,
                        selectedToken?.decimals ?? 6,
                        4
                      )}{" "}
                      {selectedToken?.symbol ?? "USDC"}
                    </span>
                  </div>
                ) : null}
              </div>

              <div>
                <h3 className="text-xs font-semibold text-[var(--hira-ink-secondary)]">
                  {paymentType === "MILESTONE"
                    ? "Sequential Milestone Stepper"
                    : "Payment Stage"}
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
                            className="h-3.5 w-3.5 text-[var(--hira-accent)]"
                            aria-label="Handover attached"
                          />
                        ) : null}
                        <span className="tabular-money font-semibold">
                          {formatTokenAmount(
                            step.units,
                            selectedToken?.decimals ?? 6,
                            2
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
                    Link-Gated Handover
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
                Non-custodial on-chain settlement. Funds move directly to
                recipient and are final.
              </p>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
