"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { usePrivy } from "@privy-io/react-auth";
import {
  AlertCircle,
  ArrowRightLeft,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Loader2,
  Lock,
  RefreshCw,
  ShieldAlert,
  Unlock,
  Wallet,
} from "lucide-react";
import { erc20Abi, isAddress } from "viem";
import {
  useAccount,
  usePublicClient,
  useReadContract,
  useReadContracts,
  useSendTransaction,
  useSignMessage,
  useSwitchChain,
  useWriteContract,
} from "wagmi";
import { useWalletAuthStatus } from "@/app/providers";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { HiraLogo } from "@/components/ui/hira-logo";
import { PublicFooter } from "@/components/ui/public-footer";
import { Select } from "@/components/ui/select";
import { SkipLink } from "@/components/ui/skip-link";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { TokenIcon } from "@/components/ui/token-icon";
import {
  CHAIN_LIST,
  getChainConfig,
  getExplorerTxUrl,
  isSupportedChainId,
  type SupportedChainId,
} from "@/config/chains";
import {
  formatTokenOptionLabel,
  getTokensForChain,
  isRegionalToken,
  type TokenConfig,
} from "@/config/tokens";
import type { InvoiceMode, InvoiceStatus, MilestoneStatus, PaymentAttemptStatus, PaymentType } from "@/db/schema";
import { useIdrxRate } from "@/hooks/use-idrx-rate";
import {
  formatQuotedExchangeRate,
  formatUsdApproxFromIdrxUnits,
} from "@/lib/fx-format";
import { applyFeeBps, formatTokenAmount } from "@/lib/money";
import { buildPaymentTrackingMessage } from "@/lib/payment-verification";
import {
  NON_CUSTODIAL_SETTLEMENT_NOTE,
  getInvoiceStatusMeta,
} from "@/lib/status";
import { cn } from "@/lib/utils";
import { formatWalletError } from "@/lib/wallet-errors";

interface HandoverPayload {
  url: string;
  note?: string | null;
}

interface AttemptSummary {
  id: string;
  senderAddress?: string;
  status: PaymentAttemptStatus;
  sourceChainId: number;
  sourceTokenAddress: string;
  sourceAmountUnits: string;
  minAmountOutUnits: string;
  sourceTxHash: string;
  destTxHash: string | null;
  failureReason: string | null;
}

interface PublicMilestone {
  id: string;
  invoiceId: string;
  sequenceOrder: number;
  title: string;
  amountUnits: string;
  status: MilestoneStatus;
  unlockedAt: string | null;
  hasHandover: boolean;
  handoverRequiresAuth?: boolean;
  handover: HandoverPayload | null;
  latestAttempt: AttemptSummary | null;
}

interface PublicInvoice {
  id: string;
  slug: string;
  mode: InvoiceMode;
  paymentType: PaymentType;
  title: string;
  description: string | null;
  recipientAddress: string;
  targetChainId: number;
  targetTokenAddress: string;
  targetTokenSymbol: string;
  targetTokenDecimals: number;
  totalAmountUnits: string;
  status: InvoiceStatus;
  expiresAt: string;
  createdAt: string;
  paymentUrl: string;
  milestones: PublicMilestone[];
}

interface QuotePayload {
  quoteMode: string;
  routeKind: "SAME_CHAIN" | "CROSS_CHAIN";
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
  platformFeeBps: number;
  slippage: number;
  gasCosts?: Array<{ amountUSD?: string }>;
  transactionRequest?: {
    to?: string;
    data?: string;
    value?: string | number | bigint;
    chainId?: number;
  };
  expiresAt: string;
}

interface QuoteErrorState {
  code?: string;
  message: string;
}

function shortenAddress(address: string): string {
  if (address.length < 12) return address;
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

function formatExpiryDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

const HANDOVER_PROOF_HEADER_NAME = "x-hira-handover-proof";

function loadStoredHandoverProofs(slug: string): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.sessionStorage.getItem(`hira-handover-proof:${slug}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === "string" && v.length > 0)
      : [];
  } catch {
    return [];
  }
}

function persistHandoverProof(slug: string, proof: string): string[] {
  const existing = loadStoredHandoverProofs(slug);
  const next = Array.from(new Set([...existing, proof])).slice(-10);
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.setItem(
        `hira-handover-proof:${slug}`,
        JSON.stringify(next)
      );
    } catch {
      // Ignore storage quota / privacy mode errors.
    }
  }
  return next;
}

function CheckoutShell({
  children,
  walletAddress,
  onConnectWallet,
}: {
  children: React.ReactNode;
  walletAddress?: string;
  onConnectWallet?: () => void;
}) {
  return (
    <div className="flex min-h-dvh flex-col bg-[var(--hira-canvas)] text-[var(--hira-ink)]">
      <SkipLink />
      <header className="border-b border-[var(--hira-border)] bg-[var(--hira-surface)]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <Link
            href="/"
            aria-label="Hira home"
            className="inline-flex min-h-11 items-center"
          >
            <HiraLogo size={26} priority />
          </Link>

          <div className="flex items-center gap-2">
            <ThemeToggle variant="compact" />
            {walletAddress ? (
              <span className="tabular-money rounded-[var(--hira-radius-pill)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--hira-ink)]">
                {shortenAddress(walletAddress)}
              </span>
            ) : onConnectWallet ? (
              <Button variant="outline" size="sm" onClick={onConnectWallet}>
                <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                Connect wallet
              </Button>
            ) : null}
          </div>
        </div>
      </header>

      <div className="mx-auto w-full max-w-[600px] flex-1 px-4 py-8 sm:px-6 sm:py-10">
        <main
          id="main-content"
          tabIndex={-1}
          className="hira-card rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 sm:p-7"
        >
          {children}
        </main>

        <p className="mt-4 px-1 text-center text-xs leading-relaxed text-[var(--hira-ink-muted)]">
          {NON_CUSTODIAL_SETTLEMENT_NOTE}
        </p>
      </div>

      <PublicFooter maxWidth="6xl" />
    </div>
  );
}

function CheckoutInner({ slug }: { slug: string }) {
  const { ready, authenticated, user: privyUser, login, connectWallet, getAccessToken } = usePrivy();
  const { address, isConnected, chainId: walletChainId } = useAccount();
  const { switchChainAsync } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const { sendTransactionAsync } = useSendTransaction();
  const { signMessageAsync } = useSignMessage();

  const [invoice, setInvoice] = useState<PublicInvoice | null>(null);
  const [loadingInvoice, setLoadingInvoice] = useState(true);
  const [invoiceError, setInvoiceError] = useState<string | null>(null);

  const [fromChainId, setFromChainId] = useState<SupportedChainId>(8453);
  const [fromTokenAddress, setFromTokenAddress] = useState<string>(
    getTokensForChain(8453)[0]?.address ?? ""
  );

  const [quote, setQuote] = useState<QuotePayload | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState<QuoteErrorState | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);

  const [txStage, setTxStage] = useState<
    "IDLE" | "APPROVING" | "PAYING" | "SIGNING" | "TRACKING"
  >("IDLE");
  const [txError, setTxError] = useState<string | null>(null);
  const [unlockingMilestoneId, setUnlockingMilestoneId] = useState<string | null>(null);
  const [handoverProofs, setHandoverProofs] = useState<string[]>(() =>
    loadStoredHandoverProofs(slug)
  );
  const handoverProofsRef = useRef<string[]>(handoverProofs);
  useEffect(() => {
    handoverProofsRef.current = handoverProofs;
  }, [handoverProofs]);

  const [activeAttemptId, setActiveAttemptId] = useState<string | null>(null);
  const [liveAttemptStatus, setLiveAttemptStatus] =
    useState<PaymentAttemptStatus | null>(null);
  const [liveTxHashes, setLiveTxHashes] = useState<{
    sourceTxHash: string;
    destTxHash: string | null;
  } | null>(null);

  const publicClient = usePublicClient({ chainId: fromChainId });
  const initializedForInvoiceRef = useRef<string | null>(null);
  const userPickedSourceTokenRef = useRef(false);
  const autoSwitchedRegionalRef = useRef<string | null>(null);

  const availableSourceTokens = useMemo(
    () => getTokensForChain(fromChainId),
    [fromChainId]
  );

  const isRegionalInvoice = Boolean(
    invoice && isRegionalToken(invoice.targetTokenSymbol)
  );
  const { idrxPerUsd } = useIdrxRate(isRegionalInvoice);

  const balanceContracts = useMemo(
    () =>
      availableSourceTokens.map((token) => ({
        address: token.address,
        abi: erc20Abi,
        functionName: "balanceOf" as const,
        args: address && isAddress(address) ? ([address as `0x${string}`] as const) : undefined,
        chainId: fromChainId,
      })),
    [availableSourceTokens, address, fromChainId]
  );

  const { data: sourceBalanceResults } = useReadContracts({
    contracts: balanceContracts,
    query: {
      enabled: Boolean(isConnected && address && isAddress(address)),
      staleTime: 15_000,
    },
  });

  const sourceBalancesByAddress = useMemo(() => {
    const map = new Map<string, bigint>();
    availableSourceTokens.forEach((token, idx) => {
      const entry = sourceBalanceResults?.[idx];
      if (entry && entry.status === "success" && typeof entry.result === "bigint") {
        map.set(token.address.toLowerCase(), entry.result);
      }
    });
    return map;
  }, [availableSourceTokens, sourceBalanceResults]);

  const selectedSourceToken = useMemo(
    () =>
      availableSourceTokens.find(
        (t) => t.address.toLowerCase() === fromTokenAddress.toLowerCase()
      ) ?? availableSourceTokens[0],
    [availableSourceTokens, fromTokenAddress]
  );

  // Smart global UX: if an invoice settles in regional IDRX and the connected payer holds
  // 0 IDRX on this network, switch the default payment asset to USDC/USDT if they hold it (or USDC).
  useEffect(() => {
    if (!invoice || !isRegionalInvoice || !isConnected || !address) return;
    if (userPickedSourceTokenRef.current) return;
    if (autoSwitchedRegionalRef.current === invoice.id) return;
    if (!sourceBalanceResults || sourceBalanceResults.length === 0) return;

    const idrxToken = availableSourceTokens.find((t) => t.symbol === "IDRX");
    const idrxBal = idrxToken
      ? sourceBalancesByAddress.get(idrxToken.address.toLowerCase()) ?? 0n
      : 0n;

    if (idrxBal > 0n) {
      autoSwitchedRegionalRef.current = invoice.id;
      return;
    }

    const fundedUsd = availableSourceTokens.find(
      (t) =>
        t.peggedCurrency === "USD" &&
        (sourceBalancesByAddress.get(t.address.toLowerCase()) ?? 0n) > 0n
    );
    const defaultUsd =
      fundedUsd ?? availableSourceTokens.find((t) => t.symbol === "USDC");

    if (defaultUsd) {
      autoSwitchedRegionalRef.current = invoice.id;
      setFromTokenAddress(defaultUsd.address);
    }
  }, [
    invoice,
    isRegionalInvoice,
    isConnected,
    address,
    availableSourceTokens,
    sourceBalanceResults,
    sourceBalancesByAddress,
  ]);

  const fetchInvoice = useCallback(async (proofOverride?: string[]) => {
    setInvoiceError(null);
    try {
      const headers: Record<string, string> = {};
      if (authenticated) {
        const token = await getAccessToken();
        if (token) headers.Authorization = `Bearer ${token}`;
      }
      const activeProofs = proofOverride ?? handoverProofsRef.current;
      if (activeProofs.length > 0) {
        headers[HANDOVER_PROOF_HEADER_NAME] = activeProofs.join(",");
      }
      const res = await fetch(`/api/invoices/${encodeURIComponent(slug)}`, {
        headers,
        cache: "no-store",
      });
      const data = (await res.json()) as {
        invoice?: PublicInvoice;
        milestones?: PublicMilestone[];
        error?: string;
      };
      if (!res.ok || !data.invoice) {
        setInvoiceError(data.error ?? "Invoice not found.");
        setInvoice(null);
        return;
      }

      const normalized: PublicInvoice = {
        ...data.invoice,
        milestones: data.milestones ?? data.invoice.milestones ?? [],
      };
      setInvoice(normalized);

      if (
        initializedForInvoiceRef.current !== normalized.id &&
        isSupportedChainId(normalized.targetChainId)
      ) {
        initializedForInvoiceRef.current = normalized.id;
        setFromChainId(normalized.targetChainId);
        const tokens = getTokensForChain(normalized.targetChainId);
        const match = tokens.find(
          (t) =>
            t.address.toLowerCase() ===
            normalized.targetTokenAddress.toLowerCase()
        );
        setFromTokenAddress(match?.address ?? tokens[0]?.address ?? "");
      }

      const targetAttemptMilestone =
        normalized.milestones.find(
          (m) => m.status === "PROCESSING" && m.latestAttempt
        ) ??
        normalized.milestones.findLast(
          (m) =>
            m.status === "COMPLETED" &&
            m.latestAttempt?.status === "COMPLETED"
        );

      if (targetAttemptMilestone?.latestAttempt) {
        setActiveAttemptId(targetAttemptMilestone.latestAttempt.id);
        setLiveAttemptStatus(targetAttemptMilestone.latestAttempt.status);
        setLiveTxHashes({
          sourceTxHash: targetAttemptMilestone.latestAttempt.sourceTxHash,
          destTxHash: targetAttemptMilestone.latestAttempt.destTxHash,
        });
      }
    } catch {
      setInvoiceError("Unable to load invoice details.");
    } finally {
      setLoadingInvoice(false);
    }
  }, [slug, authenticated, getAccessToken]);

  useEffect(() => {
    void fetchInvoice();
  }, [fetchInvoice]);

  const activeMilestone = useMemo(() => {
    if (!invoice) return null;
    return (
      invoice.milestones.find((m) => m.status === "PROCESSING") ??
      invoice.milestones.find((m) => m.status === "AWAITING_PAYMENT") ??
      null
    );
  }, [invoice]);

  const isExpired = useMemo(() => {
    if (!invoice) return false;
    if (invoice.status === "EXPIRED" || invoice.status === "CANCELLED") {
      return true;
    }
    return new Date(invoice.expiresAt).getTime() <= Date.now();
  }, [invoice]);

  const quoteRequestIdRef = useRef(0);
  const quoteAbortRef = useRef<AbortController | null>(null);

  const fetchQuote = useCallback(async () => {
    if (!invoice || !activeMilestone || activeMilestone.status !== "AWAITING_PAYMENT") {
      return;
    }
    if (!address || !isAddress(address) || isExpired) {
      return;
    }

    quoteAbortRef.current?.abort();
    const controller = new AbortController();
    quoteAbortRef.current = controller;
    const requestId = ++quoteRequestIdRef.current;

    setQuote(null);
    setSecondsLeft(0);
    setQuoting(true);
    setQuoteError(null);
    setTxError(null);

    try {
      const res = await fetch("/api/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          invoiceSlug: invoice.slug,
          milestoneId: activeMilestone.id,
          fromAddress: address,
          fromChainId,
          fromTokenAddress,
        }),
      });
      const data = (await res.json()) as {
        quote?: QuotePayload;
        code?: string;
        error?: string;
        message?: string;
      };

      if (controller.signal.aborted || requestId !== quoteRequestIdRef.current) {
        return;
      }

      if (!res.ok || !data.quote) {
        setQuote(null);
        setSecondsLeft(0);
        setQuoteError({
          code: data.code,
          message:
            data.error ??
            data.message ??
            "No quote is available for this network and asset pair. Try another network or stablecoin, or refresh the quote.",
        });
        return;
      }

      setQuote(data.quote);
      const remaining = Math.max(
        0,
        Math.ceil((new Date(data.quote.expiresAt).getTime() - Date.now()) / 1000)
      );
      setSecondsLeft(remaining);
    } catch {
      if (controller.signal.aborted || requestId !== quoteRequestIdRef.current) {
        return;
      }
      setQuote(null);
      setSecondsLeft(0);
      setQuoteError({
        message: "Network error while fetching live quote. Refresh to retry.",
      });
    } finally {
      if (requestId === quoteRequestIdRef.current) {
        setQuoting(false);
      }
    }
  }, [invoice, activeMilestone, address, fromChainId, fromTokenAddress, isExpired]);

  useEffect(() => {
    if (
      invoice &&
      activeMilestone?.status === "AWAITING_PAYMENT" &&
      isConnected &&
      address &&
      !isExpired
    ) {
      void fetchQuote();
    } else {
      quoteAbortRef.current?.abort();
      setQuote(null);
      setSecondsLeft(0);
    }
    return () => {
      quoteAbortRef.current?.abort();
    };
  }, [invoice, activeMilestone, isConnected, address, isExpired, fetchQuote]);

  useEffect(() => {
    if (!quote) {
      setSecondsLeft(0);
      return;
    }
    const targetMs = new Date(quote.expiresAt).getTime();
    const tick = () => {
      const next = Math.max(0, Math.ceil((targetMs - Date.now()) / 1000));
      setSecondsLeft(next);
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [quote]);

  // Poll live status while an attempt is SUBMITTED or BRIDGING
  useEffect(() => {
    if (!activeAttemptId) return;
    if (
      liveAttemptStatus &&
      liveAttemptStatus !== "SUBMITTED" &&
      liveAttemptStatus !== "BRIDGING"
    ) {
      return;
    }

    let cancelled = false;
    async function poll() {
      try {
        const headers: Record<string, string> = {};
        if (authenticated) {
          const token = await getAccessToken();
          if (token) headers.Authorization = `Bearer ${token}`;
        }
        if (handoverProofsRef.current.length > 0) {
          headers[HANDOVER_PROOF_HEADER_NAME] =
            handoverProofsRef.current.join(",");
        }
        const res = await fetch(
          `/api/payments/${encodeURIComponent(activeAttemptId!)}/status?slug=${encodeURIComponent(slug)}`,
          { headers, cache: "no-store" }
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

        setLiveAttemptStatus(data.attempt.status);
        setLiveTxHashes({
          sourceTxHash: data.attempt.sourceTxHash,
          destTxHash: data.attempt.destTxHash,
        });

        if (
          data.attempt.status === "COMPLETED" ||
          data.attempt.status === "FAILED" ||
          data.attempt.status === "REFUNDED"
        ) {
          await fetchInvoice();
          if (data.attempt.status === "FAILED" && data.attempt.failureReason) {
            setTxError(data.attempt.failureReason);
          }
        }
      } catch {
        // Keep polling quietly on transient network blips.
      }
    }

    void poll();
    const interval = window.setInterval(poll, 3000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [activeAttemptId, liveAttemptStatus, fetchInvoice, slug, authenticated, getAccessToken]);

  const approvalSpender =
    quote?.approvalAddress && isAddress(quote.approvalAddress)
      ? (quote.approvalAddress as `0x${string}`)
      : undefined;

  const {
    data: currentAllowance,
    refetch: refetchAllowance,
  } = useReadContract({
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
  });

  const requiredInputUnits = quote ? BigInt(quote.fromAmountUnits) : 0n;
  const selectedSourceBalance = selectedSourceToken
    ? sourceBalancesByAddress.get(selectedSourceToken.address.toLowerCase())
    : undefined;
  const hasInsufficientBalance = Boolean(
    isConnected &&
      quote &&
      selectedSourceBalance !== undefined &&
      selectedSourceBalance < requiredInputUnits
  );
  const hasMatchingSession = Boolean(
    authenticated &&
      address &&
      privyUser?.wallet?.address?.toLowerCase() === address.toLowerCase()
  );
  const needsApproval = Boolean(
    quote &&
      approvalSpender &&
      approvalSpender !== "0x0000000000000000000000000000000000000000" &&
      (currentAllowance === undefined || currentAllowance < requiredInputUnits)
  );

  function handleConnect() {
    if (!ready) return;
    if (authenticated) {
      connectWallet();
    } else {
      login({ loginMethods: ["wallet", "google", "email"] });
    }
  }

  async function ensureActiveChain(targetChain: SupportedChainId) {
    if (walletChainId !== targetChain) {
      await switchChainAsync({ chainId: targetChain });
    }
  }

  async function handleApproveExact() {
    if (
      !quote ||
      !approvalSpender ||
      !address ||
      secondsLeft <= 0 ||
      hasInsufficientBalance
    ) {
      return;
    }
    setTxError(null);
    setTxStage("APPROVING");
    try {
      await ensureActiveChain(quote.fromChainId);

      // Ethereum Mainnet USDT reverts on approve(spender, newAmount) if currentAllowance > 0n.
      if (
        quote.fromChainId === 1 &&
        quote.fromToken.symbol === "USDT" &&
        typeof currentAllowance === "bigint" &&
        currentAllowance > 0n
      ) {
        const resetHash = await writeContractAsync({
          address: quote.fromToken.address,
          abi: erc20Abi,
          functionName: "approve",
          args: [approvalSpender, 0n],
          chainId: quote.fromChainId,
        });
        if (publicClient) {
          await publicClient.waitForTransactionReceipt({ hash: resetHash });
        }
      }

      // Strict exact ERC-20 approval only (never MAX_UINT256)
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
      setTxError(formatWalletError(err, "approve"));
    } finally {
      setTxStage("IDLE");
    }
  }

  async function handleUnlockWithWallet(ms: PublicMilestone) {
    if (!invoice || !address || !ms.latestAttempt) return;
    setTxError(null);
    setUnlockingMilestoneId(ms.id);
    try {
      const senderSignature = await signMessageAsync({
        message: buildPaymentTrackingMessage(
          ms.id,
          ms.latestAttempt.sourceTxHash
        ),
      });
      const res = await fetch("/api/payments/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          milestoneId: ms.id,
          invoiceSlug: invoice.slug,
          senderAddress: address,
          senderSignature,
          sourceChainId: ms.latestAttempt.sourceChainId,
          sourceTokenAddress: ms.latestAttempt.sourceTokenAddress,
          sourceAmountUnits: ms.latestAttempt.sourceAmountUnits,
          minAmountOutUnits: ms.latestAttempt.minAmountOutUnits,
          sourceTxHash: ms.latestAttempt.sourceTxHash,
        }),
      });
      const data = (await res.json()) as {
        handoverProof?: string;
        error?: string;
      };
      if (!res.ok || !data.handoverProof) {
        throw new Error(
          data.error ?? "Could not verify wallet ownership for this deliverable."
        );
      }
      const nextProofs = persistHandoverProof(invoice.slug, data.handoverProof);
      setHandoverProofs(nextProofs);
      handoverProofsRef.current = nextProofs;
      await fetchInvoice(nextProofs);
    } catch (err) {
      setTxError(formatWalletError(err, "sign"));
    } finally {
      setUnlockingMilestoneId(null);
    }
  }

  async function handlePay() {
    if (
      !quote ||
      !invoice ||
      !activeMilestone ||
      !address ||
      secondsLeft <= 0 ||
      quoteError ||
      needsApproval ||
      hasInsufficientBalance
    ) {
      return;
    }

    const txReq = quote.transactionRequest;
    if (!txReq?.to || !isAddress(txReq.to)) {
      setTxError("This quote is incomplete. Refresh the quote to try again.");
      return;
    }

    setTxError(null);
    setTxStage("PAYING");
    let currentContext: "pay" | "sign" | "switch_chain" = "switch_chain";
    try {
      const targetChain = Number(
        txReq.chainId ?? quote.fromChainId
      ) as SupportedChainId;
      await ensureActiveChain(targetChain);

      currentContext = "pay";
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

      const trackHeaders: Record<string, string> = {
        "Content-Type": "application/json",
      };
      let sessionMatchesWallet = false;
      if (authenticated) {
        const token = await getAccessToken();
        if (token) {
          trackHeaders.Authorization = `Bearer ${token}`;
          sessionMatchesWallet =
            privyUser?.wallet?.address?.toLowerCase() === address.toLowerCase();
        }
      }

      let senderSignature: string | undefined;
      if (!sessionMatchesWallet) {
        currentContext = "sign";
        setTxStage("SIGNING");
        senderSignature = await signMessageAsync({
          message: buildPaymentTrackingMessage(activeMilestone.id, sourceTxHash),
        });
        setTxStage("TRACKING");
      }

      const trackRes = await fetch("/api/payments/track", {
        method: "POST",
        headers: trackHeaders,
        body: JSON.stringify({
          milestoneId: activeMilestone.id,
          invoiceSlug: invoice.slug,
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
        handoverProof?: string;
        error?: string;
      };

      if (!trackRes.ok || !trackData.attempt) {
        throw new Error(
          trackData.error ??
            "Your transaction was sent on-chain, but Hira could not start live tracking. Your funds are unaffected. Refresh this page or check your wallet activity to confirm settlement."
        );
      }

      if (trackData.handoverProof) {
        const nextProofs = persistHandoverProof(
          invoice.slug,
          trackData.handoverProof
        );
        setHandoverProofs(nextProofs);
        handoverProofsRef.current = nextProofs;
      }

      setActiveAttemptId(trackData.attempt.id);
      setLiveAttemptStatus(trackData.attempt.status);
      setLiveTxHashes({ sourceTxHash, destTxHash: null });
    } catch (err) {
      setTxError(formatWalletError(err, currentContext));
    } finally {
      setTxStage("IDLE");
    }
  }

  if (loadingInvoice) {
    return (
      <CheckoutShell>
        <div className="flex items-center gap-2 py-8 text-sm text-[var(--hira-ink-secondary)]">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          <span>Loading payment details...</span>
        </div>
      </CheckoutShell>
    );
  }

  if (invoiceError || !invoice) {
    return (
      <CheckoutShell
        walletAddress={isConnected ? address : undefined}
        onConnectWallet={handleConnect}
      >
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] p-4 text-sm text-[var(--hira-status-error-fg)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">Payment link unavailable</p>
            <p className="mt-1">{invoiceError ?? "Invoice not found."}</p>
          </div>
        </div>
      </CheckoutShell>
    );
  }

  const targetChain = getChainConfig(invoice.targetChainId);
  const formattedInvoiceTotal = formatTokenAmount(
    invoice.totalAmountUnits,
    invoice.targetTokenDecimals,
    6
  );

  const quoteExpired = Boolean(quote && secondsLeft <= 0);
  const gasUsd = quote?.gasCosts?.reduce(
    (sum, item) => sum + (Number(item.amountUSD ?? 0) || 0),
    0
  );
  const progressScale = quote
    ? Math.max(0, Math.min(1, secondsLeft / 45))
    : 0;
  const invoiceStatusMeta = getInvoiceStatusMeta(
    isExpired && invoice.status !== "COMPLETED" ? "EXPIRED" : invoice.status
  );

  const isTrackingLive =
    liveAttemptStatus === "SUBMITTED" || liveAttemptStatus === "BRIDGING";

  const payDisabled =
    !isConnected ||
    !quote ||
    quoting ||
    quoteExpired ||
    Boolean(quoteError) ||
    hasInsufficientBalance ||
    needsApproval ||
    txStage !== "IDLE" ||
    isTrackingLive ||
    isExpired;

  const fromChainConfig = getChainConfig(fromChainId);
  const formattedFeeAmount =
    quote && quote.platformFeeBps > 0
      ? formatTokenAmount(
          applyFeeBps(quote.fromAmountUnits, quote.platformFeeBps).feeUnits,
          quote.fromToken.decimals,
          quote.fromToken.peggedCurrency === "IDR" ? 0 : 4
        )
      : null;
  const formattedExpiry = formatExpiryDate(invoice.expiresAt);
  const lowTimeForApproval = Boolean(
    needsApproval && !quoteExpired && secondsLeft > 0 && secondsLeft < 15
  );

  return (
    <CheckoutShell
      walletAddress={isConnected ? address : undefined}
      onConnectWallet={handleConnect}
    >
      {/* Invoice header */}
      <div className="flex flex-col gap-3 border-b border-[var(--hira-border)] pb-5 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone={invoiceStatusMeta.tone}>
              {invoiceStatusMeta.label}
            </StatusBadge>
            <span className="text-xs text-[var(--hira-ink-muted)]">
              {invoice.mode === "DIRECT_SEND" ? "Direct send" : "Invoice"}
            </span>
            {isRegionalInvoice ? (
              <span className="inline-flex items-center gap-1 rounded-[var(--hira-radius-pill)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-2 py-0.5 text-[11px] font-medium text-[var(--hira-ink-secondary)]">
                <Globe className="h-3 w-3 text-[var(--hira-accent)]" aria-hidden="true" />
                IDR regional
              </span>
            ) : null}
          </div>
          <h1 className="mt-2 font-display text-xl font-bold text-[var(--hira-ink)]">
            {invoice.title}
          </h1>
          {invoice.description ? (
            <p className="mt-1 text-sm text-[var(--hira-ink-secondary)]">
              {invoice.description}
            </p>
          ) : null}
        </div>

        <div className="shrink-0 sm:text-right">
          <p className="text-xs text-[var(--hira-ink-muted)]">Total due</p>
          <p className="tabular-money inline-flex items-center gap-1.5 text-xl font-semibold text-[var(--hira-ink)]">
            <TokenIcon symbol={invoice.targetTokenSymbol} size={20} />
            {formattedInvoiceTotal} {invoice.targetTokenSymbol}
          </p>
          {isRegionalInvoice ? (
            <p className="tabular-money text-xs font-medium text-[var(--hira-accent-text)]">
              Approx.{" "}
              {formatUsdApproxFromIdrxUnits(
                invoice.totalAmountUnits,
                invoice.targetTokenDecimals,
                idrxPerUsd
              ) ?? "$0.00"}{" "}
              USD
            </p>
          ) : null}
          <p className="text-xs text-[var(--hira-ink-secondary)]">
            on {targetChain?.shortName ?? `Chain ${invoice.targetChainId}`}
          </p>
        </div>
      </div>

      {/* Recipient & expiry metadata */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-[var(--hira-radius-control)] bg-[var(--hira-canvas)] px-3.5 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[var(--hira-ink-secondary)]">
          <span>
            Recipient{" "}
            <span className="tabular-money font-medium text-[var(--hira-ink)]">
              {shortenAddress(invoice.recipientAddress)}
            </span>
          </span>
          {formattedExpiry && invoice.status !== "COMPLETED" ? (
            <span className="inline-flex items-center gap-1 text-[var(--hira-ink-muted)]">
              <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
              {isExpired ? "Expired" : "Expires"} {formattedExpiry}
            </span>
          ) : null}
        </div>
        <CopyButton
          variant="outline"
          size="sm"
          value={invoice.recipientAddress}
          label="Copy address"
          copiedLabel="Copied"
          copiedAnnouncement="Recipient address copied to clipboard."
        />
      </div>

      {/* Sequential Milestone Stepper */}
      {invoice.milestones.length > 0 ? (
        <section aria-label="Payment milestones" className="mt-5">
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--hira-ink-secondary)]">
              {invoice.paymentType === "MILESTONE"
                ? "Sequential milestones"
                : "Payment stage"}
            </h2>
            <span className="tabular-money text-xs text-[var(--hira-ink-muted)]">
              {
                invoice.milestones.filter((m) => m.status === "COMPLETED")
                  .length
              }
              /{invoice.milestones.length} completed
            </span>
          </div>

          <ol className="space-y-2.5">
            {invoice.milestones.map((ms) => {
              const msAmount = formatTokenAmount(
                ms.amountUnits,
                invoice.targetTokenDecimals,
                6
              );
              const isCompleted = ms.status === "COMPLETED";
              const isActive =
                ms.status === "AWAITING_PAYMENT" || ms.status === "PROCESSING";
              const isLocked = ms.status === "LOCKED";

              return (
                <li
                  key={ms.id}
                  className={cn(
                    "rounded-[var(--hira-radius-control)] border p-3.5 transition-colors",
                    isCompleted
                      ? "border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)]/50"
                      : isActive
                        ? "border-[var(--hira-ink)] bg-[var(--hira-surface)]"
                        : "border-[var(--hira-border)] bg-[var(--hira-status-locked-bg)]"
                  )}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      {isCompleted ? (
                        <CheckCircle2
                          className="h-4 w-4 shrink-0 text-[var(--hira-accent)]"
                          aria-hidden="true"
                        />
                      ) : isLocked ? (
                        <Lock
                          className="h-4 w-4 shrink-0 text-[var(--hira-status-locked-fg)]"
                          aria-hidden="true"
                        />
                      ) : ms.status === "PROCESSING" ? (
                        <Loader2
                          className="h-4 w-4 shrink-0 animate-spin text-[var(--hira-status-pending-fg)]"
                          aria-hidden="true"
                        />
                      ) : (
                        <span className="tabular-money flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--hira-cta-bg)] text-xs font-semibold text-[var(--hira-cta-text)]">
                          {ms.sequenceOrder}
                        </span>
                      )}

                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-[var(--hira-ink)]">
                          {ms.title}
                        </p>
                        <p className="text-xs text-[var(--hira-ink-secondary)]">
                          {isCompleted
                            ? "Completed"
                            : isLocked
                              ? "Locked until previous stage completes"
                              : ms.status === "PROCESSING"
                                ? "Settlement in progress"
                                : "Ready to pay"}
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      <p className="tabular-money inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--hira-ink)]">
                        <TokenIcon symbol={invoice.targetTokenSymbol} size={16} />
                        {msAmount} {invoice.targetTokenSymbol}
                      </p>
                      {isRegionalInvoice ? (
                        <p className="tabular-money text-[11px] text-[var(--hira-ink-muted)]">
                          ~
                          {formatUsdApproxFromIdrxUnits(
                            ms.amountUnits,
                            invoice.targetTokenDecimals,
                            idrxPerUsd
                          ) ?? "$0.00"}{" "}
                          USD
                        </p>
                      ) : null}
                    </div>
                  </div>

                  {/* Link-Gated Handover Panel */}
                  {ms.hasHandover ? (
                    <div
                      className={cn(
                        "mt-3 rounded-[var(--hira-radius-control)] border p-3 text-xs",
                        isCompleted && ms.handover
                          ? "border-[var(--hira-accent-border)] bg-[var(--hira-surface)]"
                          : "border-[var(--hira-border)] bg-[var(--hira-surface)]/80"
                      )}
                    >
                      {isCompleted && ms.handover ? (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--hira-status-paid-fg)]">
                              <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
                              Deliverable unlocked
                            </span>
                            <a
                              href={ms.handover.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-11 items-center gap-1 font-medium text-[var(--hira-accent-text)] hover:underline"
                            >
                              Open link
                              <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            </a>
                          </div>
                          <p className="tabular-money break-all rounded bg-[var(--hira-canvas)] px-2.5 py-1.5 text-[var(--hira-ink)]">
                            {ms.handover.url}
                          </p>
                          <div className="flex flex-wrap items-center gap-2">
                            <CopyButton
                              variant="outline"
                              size="sm"
                              value={ms.handover.url}
                              label="Copy URL"
                              copiedLabel="Copied"
                              copiedAnnouncement="Deliverable URL copied to clipboard."
                            />
                            {ms.handover.note ? (
                              <CopyButton
                                variant="outline"
                                size="sm"
                                value={ms.handover.note}
                                label="Copy password / note"
                                copiedLabel="Copied"
                                copiedAnnouncement="Access note copied to clipboard."
                              />
                            ) : null}
                          </div>
                          {ms.handover.note ? (
                            <p className="text-[var(--hira-ink-secondary)]">
                              Access note:{" "}
                              <span className="tabular-money text-[var(--hira-ink)]">
                                {ms.handover.note}
                              </span>
                            </p>
                          ) : null}
                        </div>
                      ) : isCompleted && ms.handoverRequiresAuth ? (
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[var(--hira-ink-secondary)]">
                          <span className="inline-flex items-center gap-2">
                            <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            {isConnected &&
                            address &&
                            ms.latestAttempt?.senderAddress &&
                            address.toLowerCase() ===
                              ms.latestAttempt.senderAddress.toLowerCase()
                              ? "Verify your paying wallet with a free signature to unlock this deliverable."
                              : "Connect the paying wallet or sign in as the creator, winner, or payer to unlock this deliverable."}
                          </span>
                          <div className="flex flex-wrap items-center gap-2">
                            {isConnected &&
                            address &&
                            ms.latestAttempt?.senderAddress &&
                            address.toLowerCase() ===
                              ms.latestAttempt.senderAddress.toLowerCase() ? (
                              <Button
                                variant="primary"
                                size="sm"
                                disabled={unlockingMilestoneId === ms.id}
                                onClick={() => void handleUnlockWithWallet(ms)}
                              >
                                {unlockingMilestoneId === ms.id ? (
                                  <>
                                    <Loader2
                                      className="h-3.5 w-3.5 animate-spin"
                                      aria-hidden="true"
                                    />
                                    Verifying wallet...
                                  </>
                                ) : (
                                  <>
                                    <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
                                    Unlock with wallet
                                  </>
                                )}
                              </Button>
                            ) : !isConnected ? (
                              <Button variant="outline" size="sm" onClick={handleConnect}>
                                Connect wallet / Sign in
                              </Button>
                            ) : !authenticated ? (
                              <Button variant="outline" size="sm" onClick={handleConnect}>
                                Sign in
                              </Button>
                            ) : null}
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 text-[var(--hira-ink-secondary)]">
                          <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>
                            Deliverable link is encrypted and unlocks
                            automatically once this payment settles.
                          </span>
                        </div>
                      )}
                    </div>
                  ) : null}

                  {/* PDF Receipt download for completed milestone */}
                  {isCompleted && ms.latestAttempt?.status === "COMPLETED" ? (
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--hira-accent-border)] pt-2.5 text-xs">
                      <a
                        href={`/api/receipt/${encodeURIComponent(ms.latestAttempt.id)}?slug=${encodeURIComponent(invoice.slug)}`}
                        className="inline-flex min-h-11 items-center gap-1.5 font-medium text-[var(--hira-status-paid-fg)] hover:underline"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        Download PDF receipt
                      </a>
                      {isSupportedChainId(ms.latestAttempt.sourceChainId) ? (
                        <a
                          href={getExplorerTxUrl(
                            ms.latestAttempt.sourceChainId,
                            ms.latestAttempt.sourceTxHash
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="tabular-money inline-flex min-h-11 items-center gap-1 text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
                        >
                          View transaction
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </section>
      ) : null}

      {/* Expired invoice notice */}
      {isExpired && invoice.status !== "COMPLETED" ? (
        <div
          role="alert"
          className="mt-5 flex items-start gap-2.5 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] p-3.5 text-sm text-[var(--hira-status-error-fg)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            This invoice has expired and can no longer accept payments. Ask the
            recipient to issue a fresh link.
          </span>
        </div>
      ) : null}

      {/* Live bridging / tracking status banner */}
      {activeAttemptId && isTrackingLive ? (
        <div
          role="status"
          className="mt-5 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-pending-border)] bg-[var(--hira-status-pending-bg)] p-4 text-sm text-[var(--hira-status-pending-fg)]"
        >
          <div className="flex items-center gap-2 font-semibold">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            <span>
              {liveAttemptStatus === "BRIDGING"
                ? "Cross-network settlement in progress..."
                : "Transaction submitted. Confirming settlement..."}
            </span>
          </div>
          {liveTxHashes?.sourceTxHash && isSupportedChainId(fromChainId) ? (
            <a
              href={getExplorerTxUrl(fromChainId, liveTxHashes.sourceTxHash)}
              target="_blank"
              rel="noopener noreferrer"
              className="tabular-money mt-2 inline-flex min-h-11 items-center gap-1 text-xs underline"
            >
              Transaction: {shortenAddress(liveTxHashes.sourceTxHash)}
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          ) : null}
        </div>
      ) : null}

      {/* Active payable checkout controls */}
      {activeMilestone &&
      activeMilestone.status === "AWAITING_PAYMENT" &&
      !isExpired &&
      !isTrackingLive ? (
        <section aria-label="Payment setup" className="mt-6 space-y-4">
          {isRegionalInvoice ? (
            <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] p-3.5 text-xs text-[var(--hira-status-paid-fg)]">
              <div className="flex items-start gap-2.5">
                <ArrowRightLeft
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--hira-accent)]"
                  aria-hidden="true"
                />
                <div className="space-y-2">
                  <p className="font-semibold">
                    Pay in USD stablecoins or local IDRX
                  </p>
                  <p className="leading-relaxed">
                    The recipient settles in IDRX (Indonesian Rupiah). Paying
                    from outside Indonesia? Choose USDC, USDT, or DAI on any
                    supported network and Hira converts automatically.
                  </p>
                  <div
                    role="group"
                    aria-label="Quick payment asset selection"
                    className="flex flex-wrap gap-2 pt-0.5"
                  >
                    {(["USDC", "USDT", "IDRX"] as const).map((sym) => {
                      const match = availableSourceTokens.find(
                        (t) => t.symbol === sym
                      );
                      if (!match) return null;
                      const active =
                        fromTokenAddress.toLowerCase() ===
                        match.address.toLowerCase();
                      return (
                        <button
                          key={sym}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            userPickedSourceTokenRef.current = true;
                            setQuote(null);
                            setSecondsLeft(0);
                            setFromTokenAddress(match.address);
                          }}
                          className={cn(
                            "inline-flex min-h-11 items-center gap-1.5 rounded-[var(--hira-radius-pill)] border px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                            active
                              ? "border-[var(--hira-cta-bg)] bg-[var(--hira-cta-bg)] text-[var(--hira-cta-text)]"
                              : "border-[var(--hira-accent-border)] bg-[var(--hira-surface)] text-[var(--hira-ink)] hover:bg-[var(--hira-subtle)]"
                          )}
                        >
                          <TokenIcon symbol={sym} size={15} />
                          Pay with {sym}
                          {sym === "USDC" ? " (auto-convert)" : ""}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="checkout-source-chain"
                className="block text-xs font-medium text-[var(--hira-ink-secondary)]"
              >
                Pay from network
              </label>
              <Select
                id="checkout-source-chain"
                value={fromChainId}
                onChange={(e) => {
                  userPickedSourceTokenRef.current = true;
                  setQuote(null);
                  setSecondsLeft(0);
                  const nextChain = Number(e.target.value) as SupportedChainId;
                  setFromChainId(nextChain);
                  const nextTokens = getTokensForChain(nextChain);
                  const preferred =
                    nextTokens.find(
                      (t) => t.symbol === selectedSourceToken?.symbol
                    ) ?? nextTokens[0];
                  setFromTokenAddress(preferred?.address ?? "");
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
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="checkout-source-token"
                  className="block text-xs font-medium text-[var(--hira-ink-secondary)]"
                >
                  Pay with asset
                </label>
                {isConnected && selectedSourceToken ? (
                  <span className="tabular-money text-[11px] text-[var(--hira-ink-muted)]">
                    Bal:{" "}
                    {formatTokenAmount(
                      sourceBalancesByAddress.get(
                        selectedSourceToken.address.toLowerCase()
                      ) ?? 0n,
                      selectedSourceToken.decimals,
                      selectedSourceToken.peggedCurrency === "IDR" ? 0 : 2
                    )}{" "}
                    {selectedSourceToken.symbol}
                  </span>
                ) : null}
              </div>
              <div className="relative mt-1.5">
                {selectedSourceToken ? (
                  <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2">
                    <TokenIcon symbol={selectedSourceToken.symbol} size={18} />
                  </span>
                ) : null}
                <Select
                  id="checkout-source-token"
                  value={fromTokenAddress}
                  onChange={(e) => {
                    userPickedSourceTokenRef.current = true;
                    setQuote(null);
                    setSecondsLeft(0);
                    setFromTokenAddress(e.target.value);
                  }}
                  className="pl-9"
                >
                  {availableSourceTokens.map((token) => (
                    <option key={token.address} value={token.address}>
                      {formatTokenOptionLabel(token)}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
          </div>

          {!isConnected ? (
            <Button
              variant="primary"
              size="lg"
              className="w-full"
              onClick={handleConnect}
            >
              <Wallet className="h-4 w-4" aria-hidden="true" />
              Connect wallet to quote &amp; pay
            </Button>
          ) : (
            <>
              {/* Sanctions / Liquidity / Route error banner */}
              {quoteError ? (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] p-3.5 text-sm text-[var(--hira-status-error-fg)]"
                >
                  <ShieldAlert
                    className="mt-0.5 h-4 w-4 shrink-0"
                    aria-hidden="true"
                  />
                  <div className="flex-1">
                    <p className="font-semibold">
                      {quoteError.code === "SANCTIONED_ADDRESS"
                        ? "Compliance check blocked transfer"
                        : quoteError.code === "HIGH_PRICE_IMPACT"
                          ? "High price impact (> 2%)"
                          : "Route unavailable"}
                    </p>
                    <p className="mt-0.5 text-xs">{quoteError.message}</p>
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-2.5"
                      onClick={() => void fetchQuote()}
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      Retry quote
                    </Button>
                  </div>
                </div>
              ) : null}

              {/* Upfront Quote Breakdown + 45s Timer */}
              {quoting ? (
                <div className="flex items-center justify-center gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-5 text-sm text-[var(--hira-ink-secondary)]">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Fetching live settlement quote...</span>
                </div>
              ) : quote ? (
                <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-4">
                  <div className="flex items-center justify-between gap-2 pb-3">
                    {quoteExpired ? (
                      <span
                        role="alert"
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--hira-status-error-fg)]"
                      >
                        <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        Quote expired. Refresh to fetch a new rate.
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--hira-ink-secondary)]">
                        <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        Quote expires in {secondsLeft}s
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => void fetchQuote()}
                      className="inline-flex min-h-11 items-center gap-1 rounded-[var(--hira-radius-control)] px-2 text-xs font-medium text-[var(--hira-ink)] hover:underline cursor-pointer"
                    >
                      <RefreshCw className="h-3 w-3" aria-hidden="true" />
                      Refresh quote
                    </button>
                  </div>

                  {/* 45s countdown progress bar */}
                  <div className="mb-3.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--hira-border)]">
                    <div
                      className={cn(
                        "h-full w-full origin-left transition-transform duration-500 ease-linear",
                        quoteExpired
                          ? "bg-[var(--hira-status-error-bar)]"
                          : secondsLeft <= 10
                            ? "bg-[var(--hira-status-pending-bar)]"
                            : "bg-[var(--hira-accent)]"
                      )}
                      style={{ transform: `scaleX(${progressScale})` }}
                    />
                  </div>

                  <dl className="space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-[var(--hira-ink-secondary)]">You pay</dt>
                      <dd className="tabular-money inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--hira-ink)]">
                        <TokenIcon symbol={quote.fromToken.symbol} size={16} />
                        {formatTokenAmount(
                          quote.fromAmountUnits,
                          quote.fromToken.decimals,
                          quote.fromToken.peggedCurrency === "IDR" ? 0 : 6
                        )}{" "}
                        {quote.fromToken.symbol}
                      </dd>
                    </div>
                    {formatQuotedExchangeRate(
                      quote.fromToken,
                      quote.fromAmountUnits,
                      quote.toToken,
                      quote.toAmountUnits
                    ) ? (
                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-[var(--hira-ink-secondary)]">
                          Conversion rate
                        </dt>
                        <dd className="tabular-money text-[var(--hira-ink)]">
                          {formatQuotedExchangeRate(
                            quote.fromToken,
                            quote.fromAmountUnits,
                            quote.toToken,
                            quote.toAmountUnits
                          )}
                        </dd>
                      </div>
                    ) : null}
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-[var(--hira-ink-secondary)]">
                        {quote.platformFeeBps > 0
                          ? `Hira fee (${Number((quote.platformFeeBps / 100).toFixed(2))}%)`
                          : "Routing fee"}
                      </dt>
                      <dd className="tabular-money text-[var(--hira-ink)]">
                        {quote.tool === "direct"
                          ? `0 ${quote.fromToken.symbol} (0% direct transfer)`
                          : formattedFeeAmount
                            ? `${formattedFeeAmount} ${quote.fromToken.symbol} (${Number((quote.platformFeeBps / 100).toFixed(2))}%)`
                            : `0 ${quote.fromToken.symbol} (0% swap/bridge)`}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-[var(--hira-ink-secondary)]">
                        Estimated network gas
                      </dt>
                      <dd className="tabular-money text-[var(--hira-ink)]">
                        {gasUsd && gasUsd > 0
                          ? `~$${gasUsd.toFixed(2)}`
                          : "Standard network fee"}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-[var(--hira-ink-secondary)]">
                        Minimum received
                      </dt>
                      <dd className="tabular-money inline-flex items-center gap-1.5 text-[var(--hira-ink)]">
                        <TokenIcon symbol={quote.toToken.symbol} size={16} />
                        {formatTokenAmount(
                          quote.minAmountOutUnits,
                          quote.toToken.decimals,
                          quote.toToken.peggedCurrency === "IDR" ? 0 : 6
                        )}{" "}
                        {quote.toToken.symbol}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-[var(--hira-ink-secondary)]">
                        Route &amp; ETA
                      </dt>
                      <dd className="tabular-money text-[var(--hira-ink)]">
                        {quote.tool === "direct"
                          ? `Direct transfer (~${quote.executionDurationSeconds}s)`
                          : `${quote.tool} (~${quote.executionDurationSeconds}s)`}
                      </dd>
                    </div>
                  </dl>
                </div>
              ) : null}

              {hasInsufficientBalance && quote ? (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] p-3 text-xs text-[var(--hira-status-error-fg)]"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    Insufficient {quote.fromToken.symbol} on{" "}
                    {fromChainConfig?.name ?? `Chain ${fromChainId}`} (need{" "}
                    <span className="tabular-money font-semibold">
                      {formatTokenAmount(
                        quote.fromAmountUnits,
                        quote.fromToken.decimals,
                        quote.fromToken.peggedCurrency === "IDR" ? 0 : 4
                      )}{" "}
                      {quote.fromToken.symbol}
                    </span>
                    , have{" "}
                    <span className="tabular-money font-semibold">
                      {formatTokenAmount(
                        selectedSourceBalance ?? 0n,
                        quote.fromToken.decimals,
                        quote.fromToken.peggedCurrency === "IDR" ? 0 : 4
                      )}{" "}
                      {quote.fromToken.symbol}
                    </span>
                    ). Switch network or asset above, or fund your wallet before paying.
                  </span>
                </div>
              ) : null}

              {lowTimeForApproval ? (
                <div
                  role="status"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-pending-border)] bg-[var(--hira-status-pending-bg)] p-3 text-xs text-[var(--hira-status-pending-fg)]"
                >
                  <span>
                    Only {secondsLeft}s left on this quote. Refresh the quote before approving so it does not expire mid-transaction.
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void fetchQuote()}
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    Refresh quote
                  </Button>
                </div>
              ) : null}

              {quote && !quoteExpired && !hasInsufficientBalance ? (
                <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-3 text-xs">
                  <p className="font-medium text-[var(--hira-ink)]">
                    Wallet prompts for this payment
                  </p>
                  <ol
                    aria-label="Wallet signing steps"
                    className="mt-2 space-y-1.5 text-[var(--hira-ink-secondary)]"
                  >
                    {needsApproval ? (
                      <li className="flex items-start gap-2">
                        <span className="tabular-money font-semibold text-[var(--hira-ink)]">
                          1.
                        </span>
                        <span>
                          Approve exact{" "}
                          <span className="tabular-money font-medium text-[var(--hira-ink)]">
                            {formatTokenAmount(
                              quote.fromAmountUnits,
                              quote.fromToken.decimals,
                              quote.fromToken.peggedCurrency === "IDR" ? 0 : 4
                            )}{" "}
                            {quote.fromToken.symbol}
                          </span>{" "}
                          (one-time token permission, never unlimited).
                        </span>
                      </li>
                    ) : null}
                    <li className="flex items-start gap-2">
                      <span className="tabular-money font-semibold text-[var(--hira-ink)]">
                        {needsApproval ? "2." : "1."}
                      </span>
                      <span>
                        Confirm payment transfer in your wallet.
                      </span>
                    </li>
                    {!hasMatchingSession ? (
                      <li className="flex items-start gap-2">
                        <span className="tabular-money font-semibold text-[var(--hira-ink)]">
                          {needsApproval ? "3." : "2."}
                        </span>
                        <span>
                          Sign a free verification message (no gas) to confirm your wallet for live tracking and instant deliverable unlock without creating a Hira account.
                        </span>
                      </li>
                    ) : null}
                  </ol>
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
                  onClick={() => void fetchQuote()}
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  Refresh quote
                </Button>
              ) : null}

              <div className="space-y-2.5">
                {needsApproval && quote ? (
                  <Button
                    variant="outline"
                    size="lg"
                    className="w-full"
                    disabled={
                      txStage !== "IDLE" ||
                      quoteExpired ||
                      Boolean(quoteError) ||
                      hasInsufficientBalance
                    }
                    onClick={() => void handleApproveExact()}
                  >
                    {txStage === "APPROVING" ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        Approving exact amount...
                      </>
                    ) : (
                      <>
                        Approve exact{" "}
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
                  disabled={payDisabled}
                  onClick={() => void handlePay()}
                >
                  {txStage === "PAYING" ||
                  txStage === "SIGNING" ||
                  txStage === "TRACKING" ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      {txStage === "PAYING"
                        ? "Confirm payment in wallet..."
                        : txStage === "SIGNING"
                          ? "Sign verification message (no gas)..."
                          : "Recording settlement..."}
                    </>
                  ) : quote ? (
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
                  ) : (
                    "Pay"
                  )}
                </Button>
              </div>
            </>
          )}
        </section>
      ) : null}

      {/* Completed invoice summary */}
      {invoice.status === "COMPLETED" && activeAttemptId ? (
        <div className="mt-5 flex items-center justify-between gap-3 rounded-[var(--hira-radius-control)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] px-4 py-3 text-sm text-[var(--hira-status-paid-fg)]">
          <span className="inline-flex items-center gap-2 font-medium">
            <FileText className="h-4 w-4" aria-hidden="true" />
            Settlement complete
          </span>
          <a
            href={`/api/receipt/${encodeURIComponent(activeAttemptId)}?slug=${encodeURIComponent(invoice.slug)}`}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-[var(--hira-radius-control)] bg-[var(--hira-accent-bg)] px-3.5 py-2 text-xs font-semibold text-[var(--hira-accent-fg)] hover:bg-[var(--hira-accent-hover)]"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Download PDF Receipt
          </a>
        </div>
      ) : null}
    </CheckoutShell>
  );
}

export default function PaySlugPage() {
  const params = useParams<{ slug: string }>();
  const walletAuthStatus = useWalletAuthStatus();
  const slug = typeof params?.slug === "string" ? params.slug : "";

  if (walletAuthStatus === "loading") {
    return (
      <CheckoutShell>
        <h1 className="font-display text-xl font-bold text-[var(--hira-ink)]">
          Hira checkout
        </h1>
        <div className="mt-4 flex items-center gap-2 py-4 text-sm text-[var(--hira-ink-secondary)]">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          <span>Loading payment details...</span>
        </div>
      </CheckoutShell>
    );
  }

  if (walletAuthStatus === "unconfigured") {
    return (
      <CheckoutShell>
        <h1 className="font-display text-xl font-bold text-[var(--hira-ink)]">
          Hira checkout
        </h1>
        <p className="mt-2 text-sm text-[var(--hira-ink-secondary)]">
          {process.env.NODE_ENV === "production" ? (
            "Wallet checkout is temporarily unavailable. Refresh the page or try again shortly."
          ) : (
            <>
              Configure Privy credentials in{" "}
              <code className="font-mono text-xs">.env.local</code> to enable wallet
              connections and settlement signing.
            </>
          )}
        </p>
      </CheckoutShell>
    );
  }

  return <CheckoutInner slug={slug} />;
}
