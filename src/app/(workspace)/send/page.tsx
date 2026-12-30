"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePrivy } from "@privy-io/react-auth";
import {
  AlertCircle,
  ArrowDownToLine,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  ExternalLink,
  Fuel,
  Loader2,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Wallet,
  X,
} from "lucide-react";
import { erc20Abi, isAddress } from "viem";
import {
  useAccount,
  useBalance,
  useReadContracts,
  useSendTransaction,
  useSignMessage,
} from "wagmi";
import { SendAssetsListSkeleton } from "@/components/skeletons/workspace-skeletons";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { TokenIcon } from "@/components/ui/token-icon";
import { useWorkspace } from "@/components/workspace/workspace-context";
import {
  CHAIN_LIST,
  getChainConfig,
  getExplorerAddressUrl,
  getExplorerTxUrl,
  isSupportedChainId,
  type SupportedChainId,
} from "@/config/chains";
import {
  formatTokenOptionLabel,
  getTokensForChain,
  isRegionalToken,
  WHITELISTED_TOKENS,
  type TokenConfig,
} from "@/config/tokens";
import type { PaymentAttemptStatus } from "@/db/schema";
import { useIdrxRate } from "@/hooks/use-idrx-rate";
import {
  usePaymentExecution,
  usePaymentStatusPolling,
} from "@/hooks/use-payment-execution";
import {
  formatQuotedExchangeRate,
  formatUsdApproxFromIdrxUnits,
} from "@/lib/fx-format";
import {
  formatCurrencyDisplay,
  formatTokenAmount,
  parseTokenAmount,
} from "@/lib/money";
import { buildPaymentTrackingMessage } from "@/lib/payment-verification";
import { summarizePortfolio } from "@/lib/portfolio";
import { formatShortWallet, getNativeGasSymbol } from "@/lib/privy-wallet";
import { formatFeePercentage } from "@/lib/status";
import { cn } from "@/lib/utils";
import { formatWalletError } from "@/lib/wallet-errors";

export default function ManageAssetsPage() {
  const {
    user,
    activeMode,
    getAccessToken,
    embeddedWalletAddress,
    openDeposit,
    openTopUp,
    toppingUp,
    walletActionError,
    clearWalletActionError,
  } = useWorkspace();
  const { ready, authenticated, login, connectWallet } = usePrivy();
  const { address, isConnected, chainId: walletChainId } = useAccount();
  const { sendTransactionAsync } = useSendTransaction();
  const { signMessageAsync } = useSignMessage();

  const initialChain: SupportedChainId =
    user.defaultPayoutChainId && isSupportedChainId(user.defaultPayoutChainId)
      ? user.defaultPayoutChainId
      : 8453;

  const [chainFilter, setChainFilter] = useState<"ALL" | SupportedChainId>("ALL");
  const [hideZeroBalances, setHideZeroBalances] = useState(false);
  const hideZeroInitializedRef = useRef(false);
  const [recentRecipients, setRecentRecipients] = useState<string[]>([]);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem("hira:recent-recipients:v1");
      if (!raw) return;
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        setRecentRecipients(
          parsed
            .filter((item): item is string => typeof item === "string" && isAddress(item))
            .slice(0, 4)
        );
      }
    } catch {
      // Ignore storage read errors.
    }
  }, []);

  const defaultTransferNote =
    activeMode === "COMPANY" ? "Contractor payout" : "Wallet withdrawal";
  const [recipientAddress, setRecipientAddress] = useState("");
  const [title, setTitle] = useState(defaultTransferNote);
  const titleEditedRef = useRef(false);
  const [amountInput, setAmountInput] = useState("");

  useEffect(() => {
    if (!titleEditedRef.current) {
      setTitle(defaultTransferNote);
    }
  }, [defaultTransferNote]);

  const [fromChainId, setFromChainId] = useState<SupportedChainId>(initialChain);
  const [fromTokenAddress, setFromTokenAddress] = useState<string>(
    getTokensForChain(initialChain)[0]?.address ?? ""
  );
  const [differentDestination, setDifferentDestination] = useState(false);
  const [toChainId, setToChainId] = useState<SupportedChainId>(initialChain);
  const [toTokenAddress, setToTokenAddress] = useState<string>(
    getTokensForChain(initialChain)[0]?.address ?? ""
  );

  const sendPanelRef = useRef<HTMLElement>(null);
  const formErrorRef = useRef<HTMLDivElement>(null);
  const recipientRef = useRef<HTMLInputElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);

  const displayAddress = useMemo<`0x${string}` | undefined>(() => {
    const candidate = address ?? embeddedWalletAddress ?? user.walletAddress;
    return candidate && isAddress(candidate)
      ? (candidate as `0x${string}`)
      : undefined;
  }, [address, embeddedWalletAddress, user.walletAddress]);

  const isActiveWalletEmbedded = Boolean(
    displayAddress &&
      embeddedWalletAddress &&
      displayAddress.toLowerCase() === embeddedWalletAddress.toLowerCase()
  );

  const isDirectSameAsset =
    fromChainId === toChainId &&
    fromTokenAddress.toLowerCase() === toTokenAddress.toLowerCase();

  const balanceContracts = useMemo(
    () =>
      WHITELISTED_TOKENS.map((token) => ({
        address: token.address,
        abi: erc20Abi,
        functionName: "balanceOf" as const,
        args: displayAddress ? ([displayAddress] as const) : undefined,
        chainId: token.chainId,
      })),
    [displayAddress]
  );

  const {
    data: multiBalanceResults,
    isLoading: portfolioLoading,
    isRefetching: portfolioRefetching,
    refetch: refetchPortfolio,
  } = useReadContracts({
    contracts: balanceContracts,
    query: {
      enabled: Boolean(displayAddress),
      staleTime: 20_000,
    },
  });

  const activeGasChainId: SupportedChainId =
    chainFilter === "ALL" ? fromChainId : chainFilter;

  const {
    data: nativeBalance,
    isLoading: nativeBalanceLoading,
    refetch: refetchNativeBalance,
  } = useBalance({
    address: displayAddress,
    chainId: activeGasChainId,
    query: {
      enabled: Boolean(displayAddress),
      staleTime: 20_000,
    },
  });

  const portfolio = useMemo(() => {
    const rawBalances = WHITELISTED_TOKENS.map((_, index) => {
      const entry = multiBalanceResults?.[index];
      if (entry && entry.status === "success" && typeof entry.result === "bigint") {
        return entry.result;
      }
      return undefined;
    });
    return summarizePortfolio(WHITELISTED_TOKENS, rawBalances);
  }, [multiBalanceResults]);

  const visibleHoldings = useMemo(() => {
    return portfolio.holdings.filter((item) => {
      if (chainFilter !== "ALL" && item.token.chainId !== chainFilter) {
        return false;
      }
      if (hideZeroBalances && item.balanceUnits === 0n) {
        return false;
      }
      return true;
    });
  }, [portfolio.holdings, chainFilter, hideZeroBalances]);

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

  const selectedSourceHolding = useMemo(
    () =>
      portfolio.holdings.find(
        (h) =>
          h.token.chainId === fromChainId &&
          h.token.address.toLowerCase() === fromTokenAddress.toLowerCase()
      ),
    [portfolio.holdings, fromChainId, fromTokenAddress]
  );

  const { idrxPerUsd } = useIdrxRate(true);

  const {
    publicClient,
    quote,
    setQuote,
    quoting,
    quoteError,
    setQuoteError,
    secondsLeft,
    quoteExpired,
    approvalSpender,
    requiredInputUnits,
    needsApproval,
    lowTimeForApproval,
    gasUsd,
    formattedFeeAmount,
    requestQuote,
    ensureActiveChain,
    approveExact,
  } = usePaymentExecution({
    address,
    walletChainId,
    fromChainId,
    fromTokenAddress,
  });

  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    recipientAddress?: string;
    amountInput?: string;
  }>({});
  const [txStage, setTxStage] = useState<
    "IDLE" | "APPROVING" | "CREATING" | "PAYING" | "SIGNING" | "TRACKING"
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

  usePaymentStatusPolling({
    attemptId,
    slug: invoiceSlug,
    status: attemptStatus,
    onUpdate: (attempt) => {
      setAttemptStatus(attempt.status);
      setTxHashes({
        sourceTxHash: attempt.sourceTxHash,
        destTxHash: attempt.destTxHash,
      });
      if (attempt.status === "COMPLETED") {
        void refetchPortfolio();
        void refetchNativeBalance();
      }
      if (attempt.status === "FAILED" && attempt.failureReason) {
        setTxError(attempt.failureReason);
      }
    },
  });

  const parsedTargetUnits = useMemo(() => {
    if (!selectedToToken || !amountInput.trim()) return null;
    try {
      const units = parseTokenAmount(amountInput, selectedToToken.decimals);
      return units > 0n ? units.toString() : null;
    } catch {
      return null;
    }
  }, [amountInput, selectedToToken]);

  const draftDirectInvoiceRef = useRef<{
    fingerprint: string;
    slug: string;
    milestoneId: string;
  } | null>(null);

  const fetchDirectQuote = useCallback(async (preserveQuote = false) => {
    setFormError(null);
    setFieldErrors({});
    setQuoteError(null);
    setTxError(null);

    if (!isConnected || !address) {
      setFormError("Connect a wallet first to request a live transfer quote.");
      requestAnimationFrame(() => formErrorRef.current?.focus());
      return;
    }

    const nextFieldErrors: { recipientAddress?: string; amountInput?: string } = {};
    if (!isAddress(recipientAddress.trim())) {
      nextFieldErrors.recipientAddress =
        "Enter a valid recipient wallet address (0x...).";
    }
    if (!parsedTargetUnits || !selectedToToken) {
      nextFieldErrors.amountInput = "Enter a valid positive amount to send.";
    }

    if (Object.keys(nextFieldErrors).length > 0) {
      setFieldErrors(nextFieldErrors);
      setFormError(
        nextFieldErrors.recipientAddress && nextFieldErrors.amountInput
          ? "Fix the 2 highlighted fields before previewing a quote."
          : (nextFieldErrors.recipientAddress ?? nextFieldErrors.amountInput ?? null)
      );
      if (nextFieldErrors.recipientAddress) {
        recipientRef.current?.focus();
      } else {
        amountRef.current?.focus();
      }
      return;
    }

    await requestQuote(
      {
        fromAddress: address,
        fromChainId,
        fromTokenAddress,
        toAddress: recipientAddress.trim(),
        toChainId,
        toTokenAddress: selectedToToken!.address,
        toAmountUnits: parsedTargetUnits,
      },
      "Unable to fetch quote for this transfer.",
      { preserveQuote }
    );
  }, [
    isConnected,
    address,
    recipientAddress,
    parsedTargetUnits,
    selectedToToken,
    fromChainId,
    fromTokenAddress,
    toChainId,
    requestQuote,
    setQuoteError,
  ]);

  const hasInsufficientBalance = Boolean(
    isConnected &&
      quote &&
      !portfolioLoading &&
      multiBalanceResults &&
      selectedSourceHolding &&
      selectedSourceHolding.balanceUnits < requiredInputUnits
  );
  const needsSignatureForTracking = Boolean(
    isConnected &&
      address &&
      user.walletAddress.toLowerCase() !== address.toLowerCase()
  );

  function handleConnect() {
    if (!ready) return;
    if (authenticated) connectWallet();
    else login({ loginMethods: ["wallet", "google", "email"] });
  }

  async function handleApproveExact() {
    if (!quote || !approvalSpender || secondsLeft <= 0 || hasInsufficientBalance) return;
    setTxError(null);
    setTxStage("APPROVING");
    try {
      const result = await approveExact();
      if (!result.ok && result.error) {
        setTxError(result.error);
      }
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
      const token = await getAccessToken();
      if (!token) {
        throw new Error("Session expired. Sign in again before sending.");
      }

      const targetChain = Number(
        txReq.chainId ?? quote.fromChainId
      ) as SupportedChainId;
      await ensureActiveChain(targetChain);

      currentContext = "pay";
      // Broadcast transaction before creating the DIRECT_SEND record so rejected signatures leave zero orphan records.
      const sourceTxHash = await sendTransactionAsync({
        to: txReq.to as `0x${string}`,
        data: (txReq.data ?? "0x") as `0x${string}`,
        value: txReq.value ? BigInt(txReq.value) : 0n,
        chainId: targetChain,
      });

      setTxStage("CREATING");
      const trimmedTitle = title.trim() || defaultTransferNote;
      const trimmedRecipient = recipientAddress.trim();
      const fingerprint = [
        trimmedRecipient.toLowerCase(),
        String(toChainId),
        selectedToToken.address.toLowerCase(),
        parsedTargetUnits,
        trimmedTitle,
      ].join("|");

      let createdSlug =
        draftDirectInvoiceRef.current?.fingerprint === fingerprint
          ? draftDirectInvoiceRef.current.slug
          : undefined;
      let milestoneId =
        draftDirectInvoiceRef.current?.fingerprint === fingerprint
          ? draftDirectInvoiceRef.current.milestoneId
          : undefined;

      if (!createdSlug || !milestoneId) {
        const invoiceRes = await fetch("/api/invoices", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            mode: "DIRECT_SEND",
            paymentType: "FULL",
            title: trimmedTitle,
            recipientAddress: trimmedRecipient,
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
            invoiceData.error ??
              "Your transaction was sent on-chain, but Hira could not initialize the receipt record. Your funds are unaffected."
          );
        }

        createdSlug = invoiceData.invoice.slug;
        milestoneId = invoiceData.invoice.milestones?.[0]?.id;
        if (!milestoneId) {
          const lookupRes = await fetch(
            `/api/invoices/${encodeURIComponent(createdSlug)}`,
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

        draftDirectInvoiceRef.current = {
          fingerprint,
          slug: createdSlug,
          milestoneId,
        };
      }

      setInvoiceSlug(createdSlug);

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
        currentContext = "sign";
        setTxStage("SIGNING");
        senderSignature = await signMessageAsync({
          message: buildPaymentTrackingMessage(milestoneId, sourceTxHash),
        });
        setTxStage("TRACKING");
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
          ...(quote.platformFeeBps !== undefined
            ? { platformFeeBps: quote.platformFeeBps }
            : {}),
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
          trackData.error ??
            "Your transaction was sent on-chain, but Hira could not start live tracking. Your funds are unaffected. Refresh this page or check your wallet activity to confirm settlement."
        );
      }

      draftDirectInvoiceRef.current = null;
      const cleanRecipient = recipientAddress.trim();
      if (isAddress(cleanRecipient)) {
        setRecentRecipients((prev) => {
          const next = [
            cleanRecipient,
            ...prev.filter((addr) => addr.toLowerCase() !== cleanRecipient.toLowerCase()),
          ].slice(0, 4);
          try {
            window.localStorage.setItem("hira:recent-recipients:v1", JSON.stringify(next));
          } catch {
            // Ignore storage write errors.
          }
          return next;
        });
      }
      setAttemptId(trackData.attempt.id);
      setAttemptStatus(trackData.attempt.status);
      setTxHashes({ sourceTxHash, destTxHash: null });
    } catch (err) {
      setTxError(formatWalletError(err, currentContext));
    } finally {
      setTxStage("IDLE");
    }
  }

  function resetTransfer() {
    draftDirectInvoiceRef.current = null;
    setQuote(null);
    setQuoteError(null);
    setTxError(null);
    setAttemptId(null);
    setInvoiceSlug(null);
    setAttemptStatus(null);
    setTxHashes(null);
    setAmountInput("");
  }

  function selectAssetForSend(token: TokenConfig) {
    if (!isSupportedChainId(token.chainId)) return;
    setFromChainId(token.chainId);
    setFromTokenAddress(token.address);
    setDifferentDestination(false);
    setToChainId(token.chainId);
    setToTokenAddress(token.address);
    setQuote(null);
    setQuoteError(null);
    setFormError(null);
    sendPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    requestAnimationFrame(() => recipientRef.current?.focus());
  }

  function handleFillMax() {
    if (!isDirectSameAsset || !selectedSourceHolding || !selectedFromToken) return;
    if (selectedSourceHolding.balanceUnits <= 0n) return;
    const formatted = formatTokenAmount(
      selectedSourceHolding.balanceUnits,
      selectedFromToken.decimals,
      selectedFromToken.decimals
    );
    setAmountInput(formatted);
    setQuote(null);
    if (fieldErrors.amountInput) {
      setFieldErrors((prev) => ({ ...prev, amountInput: undefined }));
    }
  }

  function handleRefreshBalances() {
    void refetchPortfolio();
    void refetchNativeBalance();
  }

  const isTrackingLive =
    attemptStatus === "SUBMITTED" || attemptStatus === "BRIDGING";
  const activeGasChain = getChainConfig(activeGasChainId);
  const activeGasSymbol = getNativeGasSymbol(activeGasChainId);
  const fromChainConfig = getChainConfig(fromChainId);
  const toChainConfig = getChainConfig(toChainId);

  useEffect(() => {
    if (hideZeroInitializedRef.current || portfolioLoading) return;
    if (portfolio.nonZeroCount > 0) {
      hideZeroInitializedRef.current = true;
      setHideZeroBalances(true);
    }
  }, [portfolioLoading, portfolio.nonZeroCount]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--hira-ink)] sm:text-3xl">
            Wallet &amp; Send
          </h1>
          <p className="mt-1 text-sm text-[var(--hira-ink-secondary)]">
            Track balances across Ethereum, Base, Arbitrum, Polygon, and BNB,
            top up or deposit funds, and send or withdraw assets (0% direct
            transfers · 0.3% swaps &amp; bridges).
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={handleRefreshBalances}
          disabled={portfolioLoading || portfolioRefetching}
        >
          <RefreshCw
            className={cn(
              "h-3.5 w-3.5",
              (portfolioLoading || portfolioRefetching) && "animate-spin"
            )}
            aria-hidden="true"
          />
          Refresh balances
        </Button>
      </div>

      <section
        aria-label="Hira wallet portfolio balance"
        className="hira-vault hira-bento-item rounded-[var(--hira-radius-card)] border p-6 sm:p-7"
        style={{ "--stagger-index": 0 } as React.CSSProperties}
      >
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-center">
          <div className="space-y-3 lg:col-span-7">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded-[var(--hira-radius-pill)] border border-[var(--hira-vault-border)] bg-[var(--hira-vault-surface)] px-3 py-1 text-xs font-medium text-[var(--hira-vault-fg)]">
                {isActiveWalletEmbedded ? "Built-in wallet" : "External wallet"}
              </span>

              {displayAddress ? (
                <CopyButton
                  variant="unstyled"
                  value={displayAddress}
                  aria-label={`Copy wallet address ${formatShortWallet(displayAddress)}`}
                  copiedAnnouncement="Wallet address copied to clipboard."
                  iconPosition="right"
                  copiedIconClassName="text-[var(--hira-promo-accent)]"
                  className="rounded-[var(--hira-radius-pill)] border border-[var(--hira-vault-border)] bg-[var(--hira-vault-surface)] px-3 py-1 text-xs text-[var(--hira-vault-muted)] transition-colors hover:text-[var(--hira-vault-fg)]"
                >
                  <span className="tabular-money font-medium">
                    {formatShortWallet(displayAddress)}
                  </span>
                </CopyButton>
              ) : null}

              {displayAddress ? (
                <a
                  href={getExplorerAddressUrl(activeGasChainId, displayAddress)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center gap-1 rounded-[var(--hira-radius-pill)] px-3 text-xs text-[var(--hira-vault-muted)] hover:text-[var(--hira-vault-fg)] hover:underline"
                >
                  Explorer
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              ) : null}
            </div>

            <div>
              <p className="text-xs font-medium text-[var(--hira-vault-muted)]">
                Total stablecoin balance (USD equivalent)
              </p>
              <div className="mt-1 flex flex-wrap items-baseline gap-x-4 gap-y-1">
                {portfolioLoading ? (
                  <Skeleton
                    tone="vault"
                    className="h-9 w-40 sm:h-10"
                    rounded="sm"
                  />
                ) : (
                  <p className="tabular-money font-display text-3xl font-bold tracking-tight text-[var(--hira-vault-fg)] sm:text-4xl">
                    {`$${formatTokenAmount(portfolio.totalUsd6, 6, 2)}`}
                  </p>
                )}
                {portfolio.totalIdrx2 > 0n ? (
                  <span className="tabular-money text-sm font-medium text-[var(--hira-promo-accent)]">
                    + {formatTokenAmount(portfolio.totalIdrx2, 2, 0)} IDRX
                  </span>
                ) : null}
              </div>
              <p className="mt-1.5 text-xs text-[var(--hira-vault-muted)]">
                <span className="tabular-money font-medium text-[var(--hira-vault-fg)]">
                  {portfolio.nonZeroCount}
                </span>{" "}
                funded {portfolio.nonZeroCount === 1 ? "asset" : "assets"} across{" "}
                <span className="tabular-money font-medium text-[var(--hira-vault-fg)]">
                  {portfolio.activeChainCount}
                </span>{" "}
                of 5 networks · Gas on {activeGasChain?.shortName ?? "Base"}:{" "}
                <span className="tabular-money font-medium text-[var(--hira-vault-fg)]">
                  {nativeBalanceLoading ? (
                    <Skeleton
                      tone="vault"
                      className="inline-block h-3.5 w-20 align-middle"
                      rounded="sm"
                    />
                  ) : nativeBalance ? (
                    `${formatTokenAmount(nativeBalance.value, nativeBalance.decimals, 4)} ${nativeBalance.symbol}`
                  ) : (
                    `0.0000 ${activeGasSymbol}`
                  )}
                </span>
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 lg:col-span-5">
            <button
              type="button"
              onClick={() =>
                openDeposit(
                  chainFilter === "ALL" ? fromChainId : chainFilter,
                  displayAddress
                )
              }
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-[var(--hira-radius-control)] bg-[var(--hira-promo-cta-bg)] px-4 py-2.5 text-sm font-semibold text-[var(--hira-promo-cta-fg)] transition-[background-color,transform] duration-[var(--duration-quick)] ease-[var(--ease-smooth-out)] hover:bg-[var(--hira-promo-cta-hover)] active:scale-[0.985]"
            >
              <ArrowDownToLine className="h-4 w-4" aria-hidden="true" />
              Deposit
            </button>

            <button
              type="button"
              disabled={toppingUp}
              onClick={() =>
                void openTopUp(
                  chainFilter === "ALL" ? fromChainId : chainFilter,
                  displayAddress
                )
              }
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-vault-border)] bg-[var(--hira-vault-surface)] px-4 py-2.5 text-sm font-medium text-[var(--hira-vault-fg)] transition-[background-color,border-color,transform] duration-[var(--duration-quick)] ease-[var(--ease-smooth-out)] hover:border-[var(--hira-promo-accent)] active:scale-[0.985] disabled:opacity-50"
            >
              {toppingUp ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <CreditCard className="h-4 w-4 text-[var(--hira-promo-accent)]" aria-hidden="true" />
              )}
              Top up
            </button>

            <button
              type="button"
              onClick={() => {
                sendPanelRef.current?.scrollIntoView({
                  behavior: "smooth",
                  block: "nearest",
                });
                requestAnimationFrame(() => recipientRef.current?.focus());
              }}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-vault-border)] bg-[var(--hira-vault-surface)] px-4 py-2.5 text-sm font-medium text-[var(--hira-vault-fg)] transition-[background-color,border-color,transform] duration-[var(--duration-quick)] ease-[var(--ease-smooth-out)] hover:border-[var(--hira-promo-accent)] active:scale-[0.985]"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              Send / withdraw
            </button>

            <Link
              href="/settings?tab=wallet"
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-vault-border)] bg-[var(--hira-vault-surface)] px-4 py-2.5 text-sm font-medium text-[var(--hira-vault-fg)] transition-[background-color,border-color,transform] duration-[var(--duration-quick)] ease-[var(--ease-smooth-out)] hover:border-[var(--hira-promo-accent)] active:scale-[0.985]"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              Wallet security
            </Link>
          </div>
        </div>

        {walletActionError ? (
          <div
            role="alert"
            className="mt-4 flex items-center justify-between gap-3 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] px-3.5 py-2.5 text-xs text-[var(--hira-status-error-fg)]"
          >
            <span className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              {walletActionError}
            </span>
            <button
              type="button"
              onClick={clearWalletActionError}
              aria-label="Dismiss wallet alert"
              className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-[6px] hover:bg-[var(--hira-status-error-border)]/30"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 xl:items-start">
        <section
          aria-label="Wallet assets list"
          className="hira-card hira-bento-item rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 sm:p-6 xl:col-span-7"
          style={{ "--stagger-index": 1 } as React.CSSProperties}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-[var(--hira-ink)]">
                Your assets
              </h2>
              <p className="mt-0.5 text-xs text-[var(--hira-ink-muted)]">
                Whitelisted stablecoins across supported networks
              </p>
            </div>

            <label
              htmlFor="hide-zero-assets"
              className="inline-flex min-h-11 items-center gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-3 text-xs font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
            >
              <input
                id="hide-zero-assets"
                type="checkbox"
                checked={hideZeroBalances}
                onChange={(e) => {
                  hideZeroInitializedRef.current = true;
                  setHideZeroBalances(e.target.checked);
                }}
                className="h-4 w-4"
              />
              Hide zero balances
            </label>
          </div>

          <div
            role="group"
            aria-label="Filter assets by network"
            className="mt-4 flex flex-wrap items-center gap-2"
          >
            <button
              type="button"
              aria-pressed={chainFilter === "ALL"}
              onClick={() => setChainFilter("ALL")}
              className={cn(
                "min-h-11 rounded-[var(--hira-radius-pill)] border px-3.5 py-1.5 text-xs font-medium transition-colors",
                chainFilter === "ALL"
                  ? "border-[var(--hira-ink)] bg-[var(--hira-cta-bg)] text-[var(--hira-cta-text)]"
                  : "border-[var(--hira-border)] bg-[var(--hira-canvas)] text-[var(--hira-ink-secondary)] hover:border-[var(--hira-border-hover)] hover:text-[var(--hira-ink)]"
              )}
            >
              All networks
            </button>
            {CHAIN_LIST.map((chain) => {
              if (!isSupportedChainId(chain.id)) return null;
              const chainId = chain.id;
              const active = chainFilter === chainId;
              return (
                <button
                  key={chainId}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setChainFilter(chainId)}
                  className={cn(
                    "min-h-11 rounded-[var(--hira-radius-pill)] border px-3.5 py-1.5 text-xs font-medium transition-colors",
                    active
                      ? "border-[var(--hira-ink)] bg-[var(--hira-cta-bg)] text-[var(--hira-cta-text)]"
                      : "border-[var(--hira-border)] bg-[var(--hira-canvas)] text-[var(--hira-ink-secondary)] hover:border-[var(--hira-border-hover)] hover:text-[var(--hira-ink)]"
                  )}
                >
                  {chain.shortName}
                </button>
              );
            })}
          </div>

          <div className="mt-4 flex items-center justify-between gap-3 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-4 py-3 text-xs">
            <span className="flex items-center gap-2 font-medium text-[var(--hira-ink)]">
              <Fuel className="h-4 w-4 text-[var(--hira-accent)]" aria-hidden="true" />
              Native gas ({activeGasChain?.name ?? "Base"})
            </span>
            <span className="tabular-money font-semibold text-[var(--hira-ink)]">
              {nativeBalanceLoading ? (
                <Skeleton tone="muted" className="h-4 w-24" rounded="sm" />
              ) : nativeBalance ? (
                `${formatTokenAmount(nativeBalance.value, nativeBalance.decimals, 5)} ${nativeBalance.symbol}`
              ) : (
                `0.00000 ${activeGasSymbol}`
              )}
            </span>
          </div>

          {portfolioLoading ? (
            <SendAssetsListSkeleton count={4} />
          ) : visibleHoldings.length === 0 ? (
            <div className="mt-5 rounded-[var(--hira-radius-control)] border border-dashed border-[var(--hira-border)] bg-[var(--hira-canvas)] p-8 text-center">
              <Wallet
                className="mx-auto h-7 w-7 text-[var(--hira-ink-muted)]"
                aria-hidden="true"
              />
              <p className="mt-2 font-display text-sm font-semibold text-[var(--hira-ink)]">
                No funded assets in this view
              </p>
              <p className="mt-1 text-xs text-[var(--hira-ink-secondary)]">
                Deposit stablecoins to your Hira wallet or turn off &ldquo;Hide zero
                balances&rdquo; to inspect all supported assets.
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <Button
                  variant="emerald"
                  size="sm"
                  onClick={() =>
                    openDeposit(
                      chainFilter === "ALL" ? fromChainId : chainFilter,
                      displayAddress
                    )
                  }
                >
                  <ArrowDownToLine className="h-3.5 w-3.5" aria-hidden="true" />
                  Deposit
                </Button>
                {hideZeroBalances ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setHideZeroBalances(false)}
                  >
                    Show all assets
                  </Button>
                ) : null}
              </div>
            </div>
          ) : (
            <ul className="mt-4 divide-y divide-[var(--hira-border)]">
              {visibleHoldings.map((holding) => {
                const chain = getChainConfig(holding.token.chainId);
                const isSelectedSource =
                  holding.token.chainId === fromChainId &&
                  holding.token.address.toLowerCase() ===
                    fromTokenAddress.toLowerCase();
                const hasFunds = holding.balanceUnits > 0n;

                return (
                  <li
                    key={`${holding.token.chainId}:${holding.token.address}`}
                    className={cn(
                      "flex flex-wrap items-center justify-between gap-3 rounded-[var(--hira-radius-control)] px-3 py-3.5 -mx-3 transition-colors first:mt-1",
                      isSelectedSource && "bg-[var(--hira-canvas)]"
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={cn(
                          "flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--hira-radius-control)] border",
                          hasFunds
                            ? "border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)]"
                            : "border-[var(--hira-border)] bg-[var(--hira-canvas)]"
                        )}
                      >
                        <TokenIcon symbol={holding.token.symbol} size={24} />
                      </span>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-semibold text-[var(--hira-ink)]">
                            {holding.token.symbol}
                          </span>
                          <span className="rounded-[var(--hira-radius-pill)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--hira-ink-secondary)]">
                            {chain?.shortName ?? `Chain ${holding.token.chainId}`}
                          </span>
                        </div>
                        <p className="truncate text-xs text-[var(--hira-ink-muted)]">
                          {holding.token.name}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 sm:gap-4">
                      <div className="text-right">
                        <span className="tabular-money block text-sm font-semibold text-[var(--hira-ink)]">
                          {formatCurrencyDisplay(
                            holding.balanceUnits,
                            holding.token.decimals,
                            holding.token.symbol,
                            4
                          )}{" "}
                          {holding.token.symbol}
                        </span>
                        <span className="tabular-money block text-xs text-[var(--hira-ink-muted)]">
                          {holding.token.peggedCurrency === "USD"
                            ? `$${formatTokenAmount(holding.usdEquivalent6, 6, 2)}`
                            : holding.balanceUnits > 0n
                              ? `~${formatUsdApproxFromIdrxUnits(holding.balanceUnits, holding.token.decimals, idrxPerUsd) ?? "$0.00"} USD (IDR)`
                              : "IDR - Indonesia"}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            if (isSupportedChainId(holding.token.chainId)) {
                              openDeposit(holding.token.chainId, displayAddress);
                            }
                          }}
                          className="inline-flex min-h-11 items-center gap-1 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3 py-1.5 text-xs font-medium text-[var(--hira-ink)] transition-colors hover:bg-[var(--hira-subtle)]"
                        >
                          <ArrowDownToLine className="h-3.5 w-3.5" aria-hidden="true" />
                          Deposit
                        </button>
                        <button
                          type="button"
                          onClick={() => selectAssetForSend(holding.token)}
                          className="inline-flex min-h-11 items-center gap-1 rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-3 py-1.5 text-xs font-medium text-[var(--hira-cta-text)] transition-colors hover:bg-[var(--hira-cta-hover)]"
                        >
                          Send
                          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section
          ref={sendPanelRef}
          aria-label="Send or withdraw assets"
          className="hira-card hira-bento-item rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 sm:p-6 xl:col-span-5 xl:sticky xl:top-6"
          style={{ "--stagger-index": 2 } as React.CSSProperties}
        >
          <div className="flex items-center justify-between gap-2 border-b border-[var(--hira-border)] pb-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-[var(--hira-ink)]">
                Send &amp; withdraw
              </h2>
              <p className="mt-0.5 text-xs text-[var(--hira-ink-muted)]">
                Non-custodial transfer: 0% direct transfers · 0.3% swaps &amp; bridges
              </p>
            </div>
            <span className="inline-flex items-center rounded-[var(--hira-radius-pill)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--hira-status-paid-fg)]">
              {fromChainConfig?.shortName ?? fromChainId} to{" "}
              {toChainConfig?.shortName ?? toChainId}
            </span>
          </div>

          {attemptStatus === "COMPLETED" && attemptId ? (
            <div className="mt-5 space-y-4">
              <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] p-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-[var(--hira-status-paid-fg)]">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <span>Transfer completed</span>
                </div>
                <p className="mt-1 text-xs text-[var(--hira-ink-secondary)]">
                  Funds settled to {formatShortWallet(recipientAddress)}.
                </p>
                {txHashes?.sourceTxHash && isSupportedChainId(fromChainId) ? (
                  <a
                    href={getExplorerTxUrl(fromChainId, txHashes.sourceTxHash)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="tabular-money mt-2 inline-flex items-center gap-1 text-xs font-medium text-[var(--hira-status-paid-fg)] underline"
                  >
                    Transaction: {formatShortWallet(txHashes.sourceTxHash)}
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {invoiceSlug ? (
                  <a
                    href={`/api/receipt/${encodeURIComponent(attemptId)}?slug=${encodeURIComponent(invoiceSlug)}`}
                    className="inline-flex min-h-11 items-center gap-2 rounded-[var(--hira-radius-control)] bg-[var(--hira-accent-bg)] px-4 py-2.5 text-sm font-semibold text-[var(--hira-accent-fg)] hover:bg-[var(--hira-accent-hover)]"
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                    PDF receipt
                  </a>
                ) : null}
                <Link
                  href="/transactions"
                  className="inline-flex min-h-11 items-center rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-4 py-2.5 text-sm font-medium text-[var(--hira-ink)] hover:bg-[var(--hira-subtle)]"
                >
                  Audit trail
                </Link>
                <Button variant="ghost" size="sm" onClick={resetTransfer}>
                  Send another
                </Button>
              </div>
            </div>
          ) : (
            <div className="mt-5 space-y-4">
              {!isConnected || !address ? (
                <div className="flex items-center justify-between gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-pending-border)] bg-[var(--hira-status-pending-bg)] px-3.5 py-2.5 text-xs text-[var(--hira-status-pending-fg)]">
                  <span>Connect wallet to sign transfers</span>
                  <button
                    type="button"
                    onClick={handleConnect}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-[6px] bg-[var(--hira-surface)] px-3.5 font-semibold text-[var(--hira-ink)] hover:underline"
                  >
                    <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                    Connect
                  </button>
                </div>
              ) : null}

              <div>
                <label
                  htmlFor="send-recipient"
                  className="block text-xs font-medium text-[var(--hira-ink)]"
                >
                  Recipient / withdrawal address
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
                {recentRecipients.length > 0 ? (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-medium text-[var(--hira-ink-muted)]">
                      Recent:
                    </span>
                    {recentRecipients.map((addr) => (
                      <button
                        key={addr}
                        type="button"
                        onClick={() => {
                          setRecipientAddress(addr);
                          setQuote(null);
                          if (fieldErrors.recipientAddress) {
                            setFieldErrors((prev) => ({
                              ...prev,
                              recipientAddress: undefined,
                            }));
                          }
                        }}
                        className="tabular-money inline-flex min-h-11 items-center rounded-[var(--hira-radius-pill)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-2.5 text-xs font-medium text-[var(--hira-ink-secondary)] hover:border-[var(--hira-border-hover)] hover:text-[var(--hira-ink)]"
                      >
                        {formatShortWallet(addr)}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              <div>
                <label
                  htmlFor="send-title"
                  className="block text-xs font-medium text-[var(--hira-ink)]"
                >
                  Transfer note (for PDF receipt)
                </label>
                <Input
                  id="send-title"
                  type="text"
                  maxLength={120}
                  placeholder="e.g. Wallet withdrawal or contractor payout"
                  value={title}
                  onChange={(e) => {
                    titleEditedRef.current = true;
                    setTitle(e.target.value);
                  }}
                  className="mt-1.5"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="send-from-chain"
                    className="block text-xs font-medium text-[var(--hira-ink)]"
                  >
                    {differentDestination ? "From network" : "Network"}
                  </label>
                  <Select
                    id="send-from-chain"
                    value={fromChainId}
                    onChange={(e) => {
                      const next = Number(e.target.value) as SupportedChainId;
                      const nextToken = getTokensForChain(next)[0]?.address ?? "";
                      setFromChainId(next);
                      setFromTokenAddress(nextToken);
                      if (!differentDestination) {
                        setToChainId(next);
                        setToTokenAddress(nextToken);
                      }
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
                    {differentDestination ? "From asset" : "Asset"}
                  </label>
                  <div className="relative mt-1.5">
                    {selectedFromToken ? (
                      <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2">
                        <TokenIcon symbol={selectedFromToken.symbol} size={18} />
                      </span>
                    ) : null}
                    <Select
                      id="send-from-token"
                      value={fromTokenAddress}
                      onChange={(e) => {
                        const nextAddr = e.target.value;
                        setFromTokenAddress(nextAddr);
                        if (!differentDestination) {
                          setToChainId(fromChainId);
                          setToTokenAddress(nextAddr);
                        }
                        setQuote(null);
                      }}
                      className="pl-9"
                    >
                      {fromTokens.map((token) => (
                        <option key={token.address} value={token.address}>
                          {formatTokenOptionLabel(token)}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>
              </div>

              <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-3 py-2 text-xs text-[var(--hira-ink-secondary)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--hira-accent-text)]">
                <input
                  type="checkbox"
                  checked={differentDestination}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setDifferentDestination(checked);
                    if (!checked) {
                      setToChainId(fromChainId);
                      setToTokenAddress(fromTokenAddress);
                    }
                    setQuote(null);
                  }}
                  className="h-4 w-4 rounded accent-[var(--hira-accent-bg)]"
                />
                <span>
                  Convert asset or bridge to another network{" "}
                  <span className="text-[var(--hira-ink-muted)]">
                    (0.3% routing fee; off = 0% direct transfer)
                  </span>
                </span>
              </label>

              {differentDestination ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="send-to-chain"
                      className="block text-xs font-medium text-[var(--hira-ink)]"
                    >
                      To network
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
                    <div className="relative mt-1.5">
                      {selectedToToken ? (
                        <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2">
                          <TokenIcon symbol={selectedToToken.symbol} size={18} />
                        </span>
                      ) : null}
                      <Select
                        id="send-to-token"
                        value={toTokenAddress}
                        onChange={(e) => {
                          setToTokenAddress(e.target.value);
                          setQuote(null);
                        }}
                        className="pl-9"
                      >
                        {toTokens.map((token) => (
                          <option key={token.address} value={token.address}>
                            {formatTokenOptionLabel(token)}
                          </option>
                        ))}
                      </Select>
                    </div>
                  </div>
                </div>
              ) : null}

              <div>
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="send-amount"
                    className="block text-xs font-medium text-[var(--hira-ink)]"
                  >
                    Amount recipient receives ({selectedToToken?.symbol ?? "USD"})
                  </label>
                  {selectedSourceHolding && selectedFromToken ? (
                    isDirectSameAsset ? (
                      <button
                        type="button"
                        disabled={selectedSourceHolding.balanceUnits <= 0n}
                        onClick={handleFillMax}
                        className="tabular-money inline-flex min-h-11 items-center rounded-[6px] px-2 -mr-2 text-xs font-medium text-[var(--hira-accent-text)] hover:underline disabled:text-[var(--hira-ink-muted)] disabled:no-underline"
                      >
                        Avail:{" "}
                        {formatTokenAmount(
                          selectedSourceHolding.balanceUnits,
                          selectedFromToken.decimals,
                          selectedFromToken.peggedCurrency === "IDR" ? 0 : 4
                        )}{" "}
                        {selectedFromToken.symbol}
                        {selectedSourceHolding.balanceUnits > 0n ? " (Max)" : ""}
                      </button>
                    ) : (
                      <span
                        className="tabular-money text-xs text-[var(--hira-ink-muted)]"
                        title="Max fill is only available for direct same-network, same-asset transfers"
                      >
                        Avail:{" "}
                        {formatTokenAmount(
                          selectedSourceHolding.balanceUnits,
                          selectedFromToken.decimals,
                          selectedFromToken.peggedCurrency === "IDR" ? 0 : 4
                        )}{" "}
                        {selectedFromToken.symbol} · swap/bridge
                      </span>
                    )
                  ) : null}
                </div>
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
                    <span role="status" aria-live="polite" className="inline-flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      Fetching live quote...
                    </span>
                  ) : (
                    <>
                      <Send className="h-4 w-4" aria-hidden="true" />
                      Preview transfer quote
                    </>
                  )}
                </Button>
              ) : (
                <div className="space-y-3">
                  <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-4">
                    <div className="flex items-center justify-between gap-2 pb-2.5 text-xs">
                      {quoting ? (
                        <span
                          role="status"
                          aria-live="polite"
                          className="inline-flex items-center gap-1.5 font-medium text-[var(--hira-ink-secondary)]"
                        >
                          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
                          Refreshing live quote...
                        </span>
                      ) : quoteExpired ? (
                        <span
                          role="alert"
                          className="inline-flex items-center gap-1.5 font-semibold text-[var(--hira-status-error-fg)]"
                        >
                          <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          Quote expired. Refresh to fetch a new rate.
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 font-medium text-[var(--hira-ink-secondary)]">
                          <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          Quote expires in {secondsLeft}s
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={quoting}
                        onClick={() => void fetchDirectQuote(true)}
                        className="inline-flex min-h-11 items-center gap-1 rounded-[var(--hira-radius-control)] px-2 font-medium text-[var(--hira-ink)] hover:underline disabled:opacity-60 cursor-pointer"
                      >
                        <RefreshCw className={cn("h-3 w-3", quoting && "animate-spin")} aria-hidden="true" />
                        {quoting ? "Refreshing..." : "Refresh"}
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
                        <dt className="text-[var(--hira-ink-secondary)]">You send</dt>
                        <dd className="tabular-money inline-flex items-center gap-1.5 font-semibold text-[var(--hira-ink)]">
                          <TokenIcon symbol={quote.fromToken.symbol} size={16} />
                          {formatTokenAmount(
                            quote.fromAmountUnits,
                            quote.fromToken.decimals,
                            isRegionalToken(quote.fromToken) ? 0 : 6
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
                        <div className="flex items-center justify-between">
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
                      <div className="flex items-center justify-between">
                        <dt className="text-[var(--hira-ink-secondary)]">
                          {(quote.platformFeeBps ?? 0) > 0
                            ? `Hira fee (${formatFeePercentage(quote.platformFeeBps ?? 0)})`
                            : "Routing fee"}
                        </dt>
                        <dd className="tabular-money font-medium text-[var(--hira-ink)]">
                          {quote.tool === "direct"
                            ? `0 ${quote.fromToken.symbol} (0% direct transfer)`
                            : formattedFeeAmount
                              ? `${formattedFeeAmount} ${quote.fromToken.symbol} (${formatFeePercentage(quote.platformFeeBps ?? 0)})`
                              : `0 ${quote.fromToken.symbol} (0% swap/bridge)`}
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
                        <dd className="tabular-money inline-flex items-center gap-1.5 text-[var(--hira-ink)]">
                          <TokenIcon symbol={quote.toToken.symbol} size={16} />
                          {formatTokenAmount(
                            quote.minAmountOutUnits,
                            quote.toToken.decimals,
                            isRegionalToken(quote.toToken) ? 0 : 6
                          )}{" "}
                          {quote.toToken.symbol}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  {hasInsufficientBalance && selectedSourceHolding ? (
                    <div
                      role="alert"
                      className="flex flex-wrap items-start justify-between gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] p-3 text-xs text-[var(--hira-status-error-fg)]"
                    >
                      <div className="flex flex-1 items-start gap-2">
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>
                          Insufficient {quote.fromToken.symbol} on{" "}
                          {fromChainConfig?.name ?? `Chain ${fromChainId}`} (need{" "}
                          <span className="tabular-money font-semibold">
                            {formatTokenAmount(
                              quote.fromAmountUnits,
                              quote.fromToken.decimals,
                              isRegionalToken(quote.fromToken) ? 0 : 4
                            )}{" "}
                            {quote.fromToken.symbol}
                          </span>
                          , have{" "}
                          <span className="tabular-money font-semibold">
                            {formatTokenAmount(
                              selectedSourceHolding.balanceUnits,
                              quote.fromToken.decimals,
                              isRegionalToken(quote.fromToken) ? 0 : 4
                            )}{" "}
                            {quote.fromToken.symbol}
                          </span>
                          ). Switch network/asset or deposit funds first.
                        </span>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => openDeposit(fromChainId, displayAddress)}
                      >
                        Deposit
                      </Button>
                    </div>
                  ) : null}

                  {lowTimeForApproval ? (
                    <div
                      role="status"
                      className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-pending-border)] bg-[var(--hira-status-pending-bg)] p-3 text-xs text-[var(--hira-status-pending-fg)]"
                    >
                      <span>
                        Only {secondsLeft}s left on this quote. Refresh before approving so it does not expire before sending.
                      </span>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={quoting}
                        onClick={() => void fetchDirectQuote(true)}
                      >
                        <RefreshCw className={cn("h-3.5 w-3.5", quoting && "animate-spin")} aria-hidden="true" />
                        {quoting ? "Refreshing..." : "Refresh quote"}
                      </Button>
                    </div>
                  ) : null}

                  {!quoteExpired && !hasInsufficientBalance && !isTrackingLive ? (
                    <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-3 text-xs">
                      <p className="font-medium text-[var(--hira-ink)]">
                        Wallet prompts for this transfer
                      </p>
                      <ol
                        aria-label="Wallet signing steps"
                        className="mt-1.5 space-y-1 text-[var(--hira-ink-secondary)]"
                      >
                        {needsApproval ? (
                          <li>
                            <span className="tabular-money font-semibold text-[var(--hira-ink)]">
                              1.
                            </span>{" "}
                            Approve exact{" "}
                            <span className="tabular-money font-medium text-[var(--hira-ink)]">
                              {formatTokenAmount(
                                quote.fromAmountUnits,
                                quote.fromToken.decimals,
                                isRegionalToken(quote.fromToken) ? 0 : 4
                              )}{" "}
                              {quote.fromToken.symbol}
                            </span>
                            .{" "}
                            <Link
                              href="/help#approvals"
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-medium text-[var(--hira-ink)] underline"
                            >
                              How approvals work
                            </Link>
                          </li>
                        ) : null}
                        <li>
                          <span className="tabular-money font-semibold text-[var(--hira-ink)]">
                            {needsApproval ? "2." : "1."}
                          </span>{" "}
                          Confirm transfer in your wallet.
                        </li>
                        {needsSignatureForTracking ? (
                          <li>
                            <span className="tabular-money font-semibold text-[var(--hira-ink)]">
                              {needsApproval ? "3." : "2."}
                            </span>{" "}
                            Sign a free verification message (no gas) to link this external wallet transfer to your receipt.
                          </li>
                        ) : null}
                      </ol>
                    </div>
                  ) : null}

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
                      Refresh quote
                    </Button>
                  ) : null}

                  {needsApproval ? (
                    <Button
                      variant="outline"
                      size="lg"
                      className="w-full"
                      disabled={
                        txStage !== "IDLE" ||
                        quoteExpired ||
                        isTrackingLive ||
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
                    variant="emerald"
                    size="lg"
                    className="w-full"
                    disabled={
                      quoteExpired ||
                      Boolean(quoteError) ||
                      needsApproval ||
                      hasInsufficientBalance ||
                      txStage !== "IDLE" ||
                      isTrackingLive
                    }
                    onClick={() => void handleSendPayment()}
                  >
                    {txStage === "CREATING" ||
                    txStage === "PAYING" ||
                    txStage === "SIGNING" ||
                    txStage === "TRACKING" ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        {txStage === "CREATING"
                          ? "Preparing receipt..."
                          : txStage === "PAYING"
                            ? "Confirm in wallet..."
                            : txStage === "SIGNING"
                              ? "Sign verification message (no gas)..."
                              : "Recording settlement..."}
                      </>
                    ) : (
                      <>
                        Send{" "}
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

              <p className="flex items-start gap-2 border-t border-[var(--hira-border)] pt-3.5 text-[11px] leading-relaxed text-[var(--hira-ink-muted)]">
                <ShieldCheck
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--hira-accent)]"
                  aria-hidden="true"
                />
                <span>
                  You approve only the exact transfer amount, never unlimited
                  wallet access. Non-custodial on-chain settlement with
                  downloadable PDF receipts.
                </span>
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
