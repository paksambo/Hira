"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePrivy } from "@privy-io/react-auth";
import {
  AlertCircle,
  ArrowDownToLine,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  KeyRound,
  Loader2,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { erc20Abi, isAddress } from "viem";
import {
  useAccount,
  usePublicClient,
  useReadContract,
  useSendTransaction,
  useSignMessage,
  useSwitchChain,
  useWriteContract,
} from "wagmi";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useWorkspace } from "@/components/workspace/workspace-context";
import {
  CHAIN_LIST,
  getChainConfig,
  getExplorerTxUrl,
  isSupportedChainId,
  type SupportedChainId,
} from "@/config/chains";
import { getTokensForChain, type TokenConfig } from "@/config/tokens";
import type { PaymentAttemptStatus } from "@/db/schema";
import { formatTokenAmount, parseTokenAmount } from "@/lib/money";
import { buildPaymentTrackingMessage } from "@/lib/payment-verification";
import { cn } from "@/lib/utils";

interface QuotePayload {
  tool: string;
  fromChainId: SupportedChainId;
  toChainId: SupportedChainId;
  fromToken: TokenConfig;
  toToken: TokenConfig;
  fromAmountUnits: string;
  toAmountUnits: string;
  minAmountOutUnits: string;
  approvalAddress: string;
  executionDurationSeconds: number;
  priceImpactPct: number;
  gasCosts?: Array<{ amountUSD?: string }>;
  transactionRequest?: {
    to?: string;
    data?: string;
    value?: string | number | bigint;
    chainId?: number;
  };
  expiresAt: string;
}

function shortenAddress(address: string): string {
  if (address.length < 12) return address;
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

export default function DirectSendPage() {
  const { user, getAccessToken, openDeposit, isEmbeddedWallet } = useWorkspace();
  const { ready, authenticated, login, connectWallet } = usePrivy();
  const { address, isConnected, chainId: walletChainId } = useAccount();
  const { switchChainAsync } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const { sendTransactionAsync } = useSendTransaction();
  const { signMessageAsync } = useSignMessage();

  const [recipientAddress, setRecipientAddress] = useState("");
  const [title, setTitle] = useState("Direct payout");
  const [amountInput, setAmountInput] = useState("");

  const [fromChainId, setFromChainId] = useState<SupportedChainId>(8453);
  const [fromTokenAddress, setFromTokenAddress] = useState<string>(
    getTokensForChain(8453)[0]?.address ?? ""
  );

  const initialTargetChain: SupportedChainId =
    user.defaultPayoutChainId && isSupportedChainId(user.defaultPayoutChainId)
      ? user.defaultPayoutChainId
      : 8453;

  const [toChainId, setToChainId] =
    useState<SupportedChainId>(initialTargetChain);
  const [toTokenAddress, setToTokenAddress] = useState<string>(
    getTokensForChain(initialTargetChain)[0]?.address ?? ""
  );

  const fromTokens = useMemo(
    () => getTokensForChain(fromChainId),
    [fromChainId]
  );
  const selectedFromToken = useMemo(
    () => fromTokens.find((t) => t.address === fromTokenAddress) ?? fromTokens[0],
    [fromTokens, fromTokenAddress]
  );
  const toTokens = useMemo(() => getTokensForChain(toChainId), [toChainId]);
  const selectedToToken = useMemo(
    () => toTokens.find((t) => t.address === toTokenAddress) ?? toTokens[0],
    [toTokens, toTokenAddress]
  );

  const { data: sourceBalance, isLoading: balanceLoading } = useReadContract({
    address: fromTokenAddress as `0x${string}`,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: address ? [address as `0x${string}`] : undefined,
    chainId: fromChainId,
    query: {
      enabled: Boolean(address && isAddress(fromTokenAddress)),
    },
  });

  const publicClient = usePublicClient({ chainId: fromChainId });

  const [quote, setQuote] = useState<QuotePayload | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState<{
    code?: string;
    message: string;
  } | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);

  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    recipientAddress?: string;
    amountInput?: string;
  }>({});
  const formErrorRef = useRef<HTMLDivElement>(null);
  const recipientRef = useRef<HTMLInputElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const [txStage, setTxStage] = useState<
    "IDLE" | "APPROVING" | "CREATING" | "PAYING" | "TRACKING"
  >("IDLE");
  const [txError, setTxError] = useState<string | null>(null);

  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [invoiceSlug, setInvoiceSlug] = useState<string | null>(null);
  const [attemptStatus, setAttemptStatus] =
    useState<PaymentAttemptStatus | null>(null);
  const [txHashes, setTxHashes] = useState<{
    sourceTxHash: string;
    destTxHash: string | null;
  } | null>(null);

  useEffect(() => {
    if (!quote) {
      setSecondsLeft(0);
      return;
    }
    const targetMs = new Date(quote.expiresAt).getTime();
    const tick = () => {
      setSecondsLeft(Math.max(0, Math.ceil((targetMs - Date.now()) / 1000)));
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [quote]);

  // Poll live transfer status after submission
  useEffect(() => {
    if (!attemptId || !invoiceSlug) return;
    if (
      attemptStatus &&
      attemptStatus !== "SUBMITTED" &&
      attemptStatus !== "BRIDGING"
    ) {
      return;
    }

    let cancelled = false;
    async function poll() {
      try {
        const res = await fetch(
          `/api/payments/${encodeURIComponent(attemptId!)}/status?slug=${encodeURIComponent(invoiceSlug!)}`,
          { cache: "no-store" }
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          attempt?: {
            status: PaymentAttemptStatus;
            sourceTxHash: string;
            destTxHash: string | null;
            failureReason: string | null;
          };
        };
        if (cancelled || !data.attempt) return;
        setAttemptStatus(data.attempt.status);
        setTxHashes({
          sourceTxHash: data.attempt.sourceTxHash,
          destTxHash: data.attempt.destTxHash,
        });
        if (data.attempt.status === "FAILED" && data.attempt.failureReason) {
          setTxError(data.attempt.failureReason);
        }
      } catch {
        // Ignore transient polling failures.
      }
    }

    void poll();
    const id = window.setInterval(poll, 3000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [attemptId, invoiceSlug, attemptStatus]);

  const parsedTargetUnits = useMemo(() => {
    if (!selectedToToken || !amountInput.trim()) return null;
    try {
      const units = parseTokenAmount(amountInput, selectedToToken.decimals);
      return units > 0n ? units.toString() : null;
    } catch {
      return null;
    }
  }, [amountInput, selectedToToken]);

  const fetchDirectQuote = useCallback(async () => {
    setFormError(null);
    setFieldErrors({});
    setQuoteError(null);
    setTxError(null);

    if (!isConnected || !address) {
      setFormError("Connect a wallet first to request a live quote.");
      requestAnimationFrame(() => formErrorRef.current?.focus());
      return;
    }
    if (!isAddress(recipientAddress.trim())) {
      const msg = "Enter a valid recipient EVM wallet address.";
      setFieldErrors({ recipientAddress: msg });
      setFormError(msg);
      recipientRef.current?.focus();
      return;
    }
    if (!parsedTargetUnits || !selectedToToken) {
      const msg = "Enter a valid positive payout amount.";
      setFieldErrors({ amountInput: msg });
      setFormError(msg);
      amountRef.current?.focus();
      return;
    }

    setQuoting(true);
    try {
      const res = await fetch("/api/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fromAddress: address,
          fromChainId,
          fromTokenAddress,
          toAddress: recipientAddress.trim(),
          toChainId,
          toTokenAddress: selectedToToken.address,
          toAmountUnits: parsedTargetUnits,
        }),
      });
      const data = (await res.json()) as {
        quote?: QuotePayload;
        code?: string;
        error?: string;
        message?: string;
      };

      if (!res.ok || !data.quote) {
        setQuote(null);
        setQuoteError({
          code: data.code,
          message:
            data.error ??
            data.message ??
            "Unable to fetch quote for this transfer.",
        });
        return;
      }

      setQuote(data.quote);
    } catch {
      setQuote(null);
      setQuoteError({
        message: "Network error while requesting live quote.",
      });
    } finally {
      setQuoting(false);
    }
  }, [
    isConnected,
    address,
    recipientAddress,
    parsedTargetUnits,
    selectedToToken,
    fromChainId,
    fromTokenAddress,
    toChainId,
  ]);

  const approvalSpender =
    quote?.approvalAddress && isAddress(quote.approvalAddress)
      ? (quote.approvalAddress as `0x${string}`)
      : undefined;

  const { data: currentAllowance, refetch: refetchAllowance } = useReadContract(
    {
      address: fromTokenAddress as `0x${string}`,
      abi: erc20Abi,
      functionName: "allowance",
      args:
        address && approvalSpender
          ? [address as `0x${string}`, approvalSpender]
          : undefined,
      chainId: fromChainId,
      query: {
        enabled: Boolean(
          address &&
            approvalSpender &&
            isAddress(fromTokenAddress) &&
            quote &&
            secondsLeft > 0
        ),
      },
    }
  );

  const needsApproval = Boolean(
    quote &&
      approvalSpender &&
      approvalSpender !== "0x0000000000000000000000000000000000000000" &&
      (currentAllowance === undefined ||
        currentAllowance < BigInt(quote.fromAmountUnits))
  );

  function handleConnect() {
    if (!ready) return;
    if (authenticated) connectWallet();
    else login({ loginMethods: ["wallet", "google", "email"] });
  }

  async function ensureActiveChain(chainId: SupportedChainId) {
    if (walletChainId !== chainId) {
      await switchChainAsync({ chainId });
    }
  }

  async function handleApproveExact() {
    if (!quote || !approvalSpender || secondsLeft <= 0) return;
    setTxError(null);
    setTxStage("APPROVING");
    try {
      await ensureActiveChain(quote.fromChainId);
      const approveHash = await writeContractAsync({
        address: quote.fromToken.address,
        abi: erc20Abi,
        functionName: "approve",
        args: [approvalSpender, BigInt(quote.fromAmountUnits)],
        chainId: quote.fromChainId,
      });
      if (publicClient) {
        await publicClient.waitForTransactionReceipt({ hash: approveHash });
      }
      await refetchAllowance();
    } catch (err) {
      setTxError(
        err instanceof Error
          ? err.message
          : "Asset approval was rejected or failed."
      );
    } finally {
      setTxStage("IDLE");
    }
  }

  async function handleSendPayment() {
    if (
      !quote ||
      !address ||
      !selectedToToken ||
      !parsedTargetUnits ||
      secondsLeft <= 0 ||
      quoteError ||
      needsApproval
    ) {
      return;
    }

    const txReq = quote.transactionRequest;
    if (!txReq?.to || !isAddress(txReq.to)) {
      setTxError("Missing transaction routing payload. Refresh quote.");
      return;
    }

    setTxError(null);
    setTxStage("CREATING");
    try {
      const token = await getAccessToken();
      if (!token) {
        throw new Error("Session expired. Sign in again before sending.");
      }

      const invoiceRes = await fetch("/api/invoices", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          mode: "DIRECT_SEND",
          paymentType: "FULL",
          title: title.trim() || "Direct payout",
          recipientAddress: recipientAddress.trim(),
          targetChainId: toChainId,
          targetTokenAddress: selectedToToken.address,
          amountUnits: parsedTargetUnits,
        }),
      });

      const invoiceData = (await invoiceRes.json()) as {
        invoice?: {
          slug: string;
          milestones?: Array<{ id: string }>;
        };
        error?: string;
      };

      if (!invoiceRes.ok || !invoiceData.invoice) {
        throw new Error(
          invoiceData.error ?? "Unable to initialize direct send record."
        );
      }

      let milestoneId = invoiceData.invoice.milestones?.[0]?.id;
      if (!milestoneId) {
        const lookupRes = await fetch(
          `/api/invoices/${encodeURIComponent(invoiceData.invoice.slug)}`,
          { cache: "no-store" }
        );
        const lookupData = (await lookupRes.json()) as {
          milestones?: Array<{ id: string }>;
          invoice?: { milestones?: Array<{ id: string }> };
        };
        milestoneId =
          lookupData.milestones?.[0]?.id ??
          lookupData.invoice?.milestones?.[0]?.id;
      }

      if (!milestoneId) {
        throw new Error("Unable to resolve direct send payment record.");
      }

      const createdSlug = invoiceData.invoice.slug;
      setInvoiceSlug(createdSlug);

      setTxStage("PAYING");
      const targetChain = Number(
        txReq.chainId ?? quote.fromChainId
      ) as SupportedChainId;
      await ensureActiveChain(targetChain);

      const sourceTxHash = await sendTransactionAsync({
        to: txReq.to as `0x${string}`,
        data: (txReq.data ?? "0x") as `0x${string}`,
        value: txReq.value ? BigInt(txReq.value) : 0n,
        chainId: targetChain,
      });

      setTxStage("TRACKING");
      if (publicClient) {
        try {
          await publicClient.waitForTransactionReceipt({
            hash: sourceTxHash,
            timeout: 45_000,
          });
        } catch {
          // Proceed to tracking request; server validates on-chain status.
        }
      }

      let senderSignature: string | undefined;
      if (user.walletAddress.toLowerCase() !== address.toLowerCase()) {
        senderSignature = await signMessageAsync({
          message: buildPaymentTrackingMessage(milestoneId, sourceTxHash),
        });
      }

      const trackRes = await fetch("/api/payments/track", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          milestoneId,
          invoiceSlug: createdSlug,
          senderAddress: address,
          ...(senderSignature ? { senderSignature } : {}),
          sourceChainId: quote.fromChainId,
          sourceTokenAddress: quote.fromToken.address,
          sourceAmountUnits: quote.fromAmountUnits,
          minAmountOutUnits: quote.minAmountOutUnits,
          lifiTool: quote.tool,
          sourceTxHash,
        }),
      });

      const trackData = (await trackRes.json()) as {
        attempt?: { id: string; status: PaymentAttemptStatus };
        error?: string;
      };

      if (!trackRes.ok || !trackData.attempt) {
        throw new Error(
          trackData.error ?? "Transfer sent, but tracking registration failed."
        );
      }

      setAttemptId(trackData.attempt.id);
      setAttemptStatus(trackData.attempt.status);
      setTxHashes({ sourceTxHash, destTxHash: null });
    } catch (err) {
      setTxError(err instanceof Error ? err.message : "Direct send failed.");
    } finally {
      setTxStage("IDLE");
    }
  }

  function resetTransfer() {
    setQuote(null);
    setQuoteError(null);
    setTxError(null);
    setAttemptId(null);
    setInvoiceSlug(null);
    setAttemptStatus(null);
    setTxHashes(null);
    setAmountInput("");
  }

  const quoteExpired = Boolean(quote && secondsLeft <= 0);
  const isTrackingLive =
    attemptStatus === "SUBMITTED" || attemptStatus === "BRIDGING";
  const gasUsd = quote?.gasCosts?.reduce(
    (sum, item) => sum + (Number(item.amountUSD ?? 0) || 0),
    0
  );

  const fromChainConfig = getChainConfig(fromChainId);
  const toChainConfig = getChainConfig(toChainId);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--hira-ink)] sm:text-3xl">
            Send Assets
          </h1>
          <p className="mt-1 text-sm text-[var(--hira-ink-secondary)]">
            Transfer stablecoins directly to any EVM wallet across supported
            networks with a flat 0.3% Hira fee.
          </p>
        </div>

        <Button variant="outline" size="sm" onClick={openDeposit}>
          <ArrowDownToLine className="h-4 w-4" aria-hidden="true" />
          Deposit to Wallet
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        <div className="rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 lg:col-span-7">
        {attemptStatus === "COMPLETED" && attemptId ? (
          <div className="space-y-4">
            <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--hira-status-paid-fg)]">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>Direct transfer completed</span>
              </div>
              <p className="mt-1 text-xs text-[var(--hira-ink-secondary)]">
                Funds settled to {shortenAddress(recipientAddress)}.
              </p>
              {txHashes?.sourceTxHash && isSupportedChainId(fromChainId) ? (
                <a
                  href={getExplorerTxUrl(fromChainId, txHashes.sourceTxHash)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="tabular-money mt-2 inline-flex items-center gap-1 text-xs font-medium text-[var(--hira-status-paid-fg)] underline"
                >
                  Source tx: {shortenAddress(txHashes.sourceTxHash)}
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {invoiceSlug ? (
                <a
                  href={`/api/receipt/${encodeURIComponent(attemptId)}?slug=${encodeURIComponent(invoiceSlug)}`}
                  className="inline-flex min-h-11 items-center gap-2 rounded-[var(--hira-radius-control)] bg-[var(--hira-accent-bg)] px-4 py-2.5 text-sm font-semibold text-[var(--hira-accent-fg)] hover:bg-[var(--hira-accent-hover)]"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Download PDF Receipt
                </a>
              ) : null}
              <Link
                href="/transactions"
                className="inline-flex min-h-11 items-center rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-4 py-2.5 text-sm font-medium text-[var(--hira-ink)] hover:bg-[var(--hira-subtle)]"
              >
                View Audit Trail
              </Link>
              <Button variant="ghost" size="sm" onClick={resetTransfer}>
                Send Another
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-3.5 py-2.5 text-xs">
              <div className="flex items-center gap-2">
                <Wallet
                  className="h-3.5 w-3.5 text-[var(--hira-accent)]"
                  aria-hidden="true"
                />
                <span className="text-[var(--hira-ink-secondary)]">
                  Sender wallet
                </span>
              </div>
              {isConnected && address ? (
                <span className="tabular-money font-medium text-[var(--hira-ink)]">
                  {shortenAddress(address)}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={handleConnect}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-[var(--hira-radius-control)] px-2 font-semibold text-[var(--hira-ink)] hover:underline cursor-pointer"
                >
                  <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                  Connect Wallet
                </button>
              )}
            </div>

            <div>
              <label
                htmlFor="send-recipient"
                className="block text-xs font-medium text-[var(--hira-ink)]"
              >
                Recipient wallet address
              </label>
              <Input
                ref={recipientRef}
                id="send-recipient"
                type="text"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="0x..."
                value={recipientAddress}
                aria-invalid={fieldErrors.recipientAddress ? "true" : "false"}
                aria-describedby={
                  fieldErrors.recipientAddress
                    ? "send-recipient-error"
                    : undefined
                }
                onChange={(e) => {
                  setRecipientAddress(e.target.value);
                  setQuote(null);
                  if (fieldErrors.recipientAddress) {
                    setFieldErrors((prev) => ({
                      ...prev,
                      recipientAddress: undefined,
                    }));
                  }
                }}
                className="tabular-money mt-1.5"
              />
              {fieldErrors.recipientAddress ? (
                <p
                  id="send-recipient-error"
                  className="mt-1.5 text-xs text-[var(--hira-status-error-fg)]"
                >
                  {fieldErrors.recipientAddress}
                </p>
              ) : null}
            </div>

            <div>
              <label
                htmlFor="send-title"
                className="block text-xs font-medium text-[var(--hira-ink)]"
              >
                Payment reference
              </label>
              <Input
                id="send-title"
                type="text"
                maxLength={120}
                placeholder="e.g. Monthly retainer or sprint bonus"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="mt-1.5"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="send-from-chain"
                  className="block text-xs font-medium text-[var(--hira-ink)]"
                >
                  Pay from network
                </label>
                <Select
                  id="send-from-chain"
                  value={fromChainId}
                  onChange={(e) => {
                    const next = Number(e.target.value) as SupportedChainId;
                    setFromChainId(next);
                    setFromTokenAddress(getTokensForChain(next)[0]?.address ?? "");
                    setQuote(null);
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
                  htmlFor="send-from-token"
                  className="block text-xs font-medium text-[var(--hira-ink)]"
                >
                  Pay with asset
                </label>
                <Select
                  id="send-from-token"
                  value={fromTokenAddress}
                  onChange={(e) => {
                    setFromTokenAddress(e.target.value);
                    setQuote(null);
                  }}
                  className="mt-1.5"
                >
                  {fromTokens.map((token) => (
                    <option key={token.address} value={token.address}>
                      {token.symbol}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="send-to-chain"
                  className="block text-xs font-medium text-[var(--hira-ink)]"
                >
                  Recipient network
                </label>
                <Select
                  id="send-to-chain"
                  value={toChainId}
                  onChange={(e) => {
                    const next = Number(e.target.value) as SupportedChainId;
                    setToChainId(next);
                    setToTokenAddress(getTokensForChain(next)[0]?.address ?? "");
                    setQuote(null);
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
                  htmlFor="send-to-token"
                  className="block text-xs font-medium text-[var(--hira-ink)]"
                >
                  Recipient asset
                </label>
                <Select
                  id="send-to-token"
                  value={toTokenAddress}
                  onChange={(e) => {
                    setToTokenAddress(e.target.value);
                    setQuote(null);
                  }}
                  className="mt-1.5"
                >
                  {toTokens.map((token) => (
                    <option key={token.address} value={token.address}>
                      {token.symbol}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div>
              <label
                htmlFor="send-amount"
                className="block text-xs font-medium text-[var(--hira-ink)]"
              >
                Amount recipient receives ({selectedToToken?.symbol ?? "USD"})
              </label>
              <Input
                ref={amountRef}
                id="send-amount"
                type="text"
                inputMode="decimal"
                placeholder="250.00"
                value={amountInput}
                aria-invalid={fieldErrors.amountInput ? "true" : "false"}
                aria-describedby={
                  fieldErrors.amountInput ? "send-amount-error" : undefined
                }
                onChange={(e) => {
                  setAmountInput(e.target.value);
                  setQuote(null);
                  if (fieldErrors.amountInput) {
                    setFieldErrors((prev) => ({
                      ...prev,
                      amountInput: undefined,
                    }));
                  }
                }}
                className="tabular-money mt-1.5"
              />
              {fieldErrors.amountInput ? (
                <p
                  id="send-amount-error"
                  className="mt-1.5 text-xs text-[var(--hira-status-error-fg)]"
                >
                  {fieldErrors.amountInput}
                </p>
              ) : null}
            </div>

            {formError ? (
              <div
                ref={formErrorRef}
                tabIndex={-1}
                role="alert"
                className="flex items-start gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] p-3 text-xs text-[var(--hira-status-error-fg)]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{formError}</span>
              </div>
            ) : null}

            {quoteError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] p-3 text-xs text-[var(--hira-status-error-fg)]"
              >
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-semibold">
                    {quoteError.code === "SANCTIONED_ADDRESS"
                      ? "Compliance check blocked transfer"
                      : quoteError.code === "HIGH_PRICE_IMPACT"
                        ? "High price impact (> 2%)"
                        : "Route unavailable"}
                  </p>
                  <p className="mt-0.5">{quoteError.message}</p>
                </div>
              </div>
            ) : null}

            {!quote ? (
              <Button
                variant="primary"
                size="lg"
                className="w-full"
                disabled={quoting}
                onClick={() => void fetchDirectQuote()}
              >
                {quoting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Fetching live quote...
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" aria-hidden="true" />
                    Get Live Quote
                  </>
                )}
              </Button>
            ) : (
              <div className="space-y-3">
                <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-4">
                  <div className="flex items-center justify-between gap-2 pb-2.5 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[var(--hira-ink-secondary)]">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      {quoteExpired
                        ? "Quote expired"
                        : `Quote expires in ${secondsLeft}s`}
                    </span>
                    <button
                      type="button"
                      onClick={() => void fetchDirectQuote()}
                      className="inline-flex min-h-11 items-center gap-1 rounded-[var(--hira-radius-control)] px-2 font-medium text-[var(--hira-ink)] hover:underline cursor-pointer"
                    >
                      <RefreshCw className="h-3 w-3" aria-hidden="true" />
                      Refresh Quote
                    </button>
                  </div>

                  <div className="mb-3 h-1.5 w-full overflow-hidden rounded-full bg-[var(--hira-border)]">
                    <div
                      className={cn(
                        "h-full w-full origin-left transition-transform duration-500 ease-linear",
                        quoteExpired
                          ? "bg-[var(--hira-status-error-bar)]"
                          : secondsLeft <= 10
                            ? "bg-[var(--hira-status-pending-bar)]"
                            : "bg-[var(--hira-accent)]"
                      )}
                      style={{
                        transform: `scaleX(${Math.max(0, Math.min(1, secondsLeft / 45))})`,
                      }}
                    />
                  </div>

                  <dl className="space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <dt className="text-[var(--hira-ink-secondary)]">You pay</dt>
                      <dd className="tabular-money font-semibold text-[var(--hira-ink)]">
                        {formatTokenAmount(
                          quote.fromAmountUnits,
                          quote.fromToken.decimals,
                          6
                        )}{" "}
                        {quote.fromToken.symbol}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between">
                      <dt className="text-[var(--hira-ink-secondary)]">
                        Hira fee (0.30%)
                      </dt>
                      <dd className="text-[var(--hira-ink)]">
                        Included in route
                      </dd>
                    </div>
                    <div className="flex items-center justify-between">
                      <dt className="text-[var(--hira-ink-secondary)]">
                        Estimated gas
                      </dt>
                      <dd className="tabular-money text-[var(--hira-ink)]">
                        {gasUsd && gasUsd > 0
                          ? `~$${gasUsd.toFixed(2)}`
                          : "Standard network fee"}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between">
                      <dt className="text-[var(--hira-ink-secondary)]">
                        Minimum received
                      </dt>
                      <dd className="tabular-money text-[var(--hira-ink)]">
                        {formatTokenAmount(
                          quote.minAmountOutUnits,
                          quote.toToken.decimals,
                          6
                        )}{" "}
                        {quote.toToken.symbol}
                      </dd>
                    </div>
                  </dl>
                </div>

                {isTrackingLive ? (
                  <div
                    role="status"
                    className="flex items-center gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-pending-border)] bg-[var(--hira-status-pending-bg)] p-3.5 text-xs font-medium text-[var(--hira-status-pending-fg)]"
                  >
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>
                      {attemptStatus === "BRIDGING"
                        ? "Cross-network settlement in progress..."
                        : "Confirming transfer..."}
                    </span>
                  </div>
                ) : null}

                {txError ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] p-3 text-xs text-[var(--hira-status-error-fg)]"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{txError}</span>
                  </div>
                ) : null}

                {quoteExpired ? (
                  <Button
                    variant="primary"
                    size="lg"
                    className="w-full"
                    onClick={() => void fetchDirectQuote()}
                  >
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                    Refresh Quote
                  </Button>
                ) : null}

                {needsApproval ? (
                  <Button
                    variant="outline"
                    size="lg"
                    className="w-full"
                    disabled={txStage !== "IDLE" || quoteExpired || isTrackingLive}
                    onClick={() => void handleApproveExact()}
                  >
                    {txStage === "APPROVING" ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        Approving exact amount...
                      </>
                    ) : (
                      <>
                        Approve Exact{" "}
                        <span className="tabular-money">
                          {formatTokenAmount(
                            quote.fromAmountUnits,
                            quote.fromToken.decimals,
                            4
                          )}{" "}
                          {quote.fromToken.symbol}
                        </span>
                      </>
                    )}
                  </Button>
                ) : null}

                <Button
                  variant="primary"
                  size="lg"
                  className="w-full"
                  disabled={
                    quoteExpired ||
                    Boolean(quoteError) ||
                    needsApproval ||
                    txStage !== "IDLE" ||
                    isTrackingLive
                  }
                  onClick={() => void handleSendPayment()}
                >
                  {txStage === "CREATING" ||
                  txStage === "PAYING" ||
                  txStage === "TRACKING" ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      {txStage === "CREATING"
                        ? "Preparing payment..."
                        : txStage === "PAYING"
                          ? "Confirm in wallet..."
                          : "Recording settlement..."}
                    </>
                  ) : (
                    <>
                      Pay{" "}
                      <span className="tabular-money">
                        {formatTokenAmount(
                          quote.fromAmountUnits,
                          quote.fromToken.decimals,
                          4
                        )}{" "}
                        {quote.fromToken.symbol}
                      </span>
                    </>
                  )}
                </Button>
              </div>
            )}
          </div>
        )}
        </div>

        <aside className="space-y-4 lg:col-span-5">
          <section className="rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-[var(--hira-ink)]">
                Available Balance
              </h2>
              <span className="rounded-[var(--hira-radius-pill)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-2.5 py-0.5 text-xs font-medium text-[var(--hira-ink-secondary)]">
                {fromChainConfig?.shortName ?? `Chain ${fromChainId}`}
              </span>
            </div>

            <div className="mt-4 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-4">
              <span className="block text-xs text-[var(--hira-ink-secondary)]">
                Selected source asset ({selectedFromToken?.symbol ?? "Token"})
              </span>
              <span className="tabular-money mt-1 block text-2xl font-semibold text-[var(--hira-ink)]">
                {!isConnected || !address
                  ? "Connect wallet"
                  : balanceLoading
                    ? "Loading..."
                    : sourceBalance !== undefined && selectedFromToken
                      ? `${formatTokenAmount(sourceBalance, selectedFromToken.decimals, 4)} ${selectedFromToken.symbol}`
                      : `0.00 ${selectedFromToken?.symbol ?? ""}`}
              </span>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="flex-1"
                onClick={openDeposit}
              >
                <ArrowDownToLine className="h-3.5 w-3.5" aria-hidden="true" />
                Deposit
              </Button>
              <Link
                href="/settings?tab=wallet"
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3 py-2 text-xs font-medium text-[var(--hira-ink)] hover:bg-[var(--hira-subtle)]"
              >
                <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                {isEmbeddedWallet ? "Backup Key" : "Wallet"}
              </Link>
            </div>
          </section>

          <section className="rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6">
            <h2 className="font-display text-base font-semibold text-[var(--hira-ink)]">
              Transfer Summary
            </h2>

            <dl className="mt-4 divide-y divide-[var(--hira-border)] text-xs">
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-[var(--hira-ink-secondary)]">Route</dt>
                <dd className="font-medium text-[var(--hira-ink)]">
                  {fromChainConfig?.shortName ?? fromChainId} to{" "}
                  {toChainConfig?.shortName ?? toChainId}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-[var(--hira-ink-secondary)]">Asset pair</dt>
                <dd className="tabular-money font-medium text-[var(--hira-ink)]">
                  {selectedFromToken?.symbol ?? "Token"} to{" "}
                  {selectedToToken?.symbol ?? "Token"}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-[var(--hira-ink-secondary)]">
                  Hira platform fee
                </dt>
                <dd className="tabular-money font-semibold text-[var(--hira-accent-text)]">
                  0.30% flat
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-[var(--hira-ink-secondary)]">
                  Token approval
                </dt>
                <dd className="font-medium text-[var(--hira-ink)]">
                  Exact amount only
                </dd>
              </div>
            </dl>

            <p className="mt-4 flex items-start gap-2 border-t border-[var(--hira-border)] pt-4 text-xs leading-relaxed text-[var(--hira-ink-muted)]">
              <ShieldCheck
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--hira-accent)]"
                aria-hidden="true"
              />
              <span>
                Non-custodial on-chain settlement. Funds move directly to the
                recipient and generate an on-demand PDF receipt.
              </span>
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
