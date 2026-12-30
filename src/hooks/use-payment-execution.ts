"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { erc20Abi, isAddress } from "viem";
import {
  usePublicClient,
  useReadContract,
  useSwitchChain,
  useWriteContract,
} from "wagmi";
import type { SupportedChainId } from "@/config/chains";
import type { TokenConfig } from "@/config/tokens";
import type { PaymentAttemptStatus } from "@/db/schema";
import { calculatePaymentFee } from "@/lib/fees";
import { formatCurrencyDisplay } from "@/lib/money";
import { formatWalletError } from "@/lib/wallet-errors";

export interface QuotePayload {
  id?: string;
  quoteMode?: string;
  routeKind?: "SAME_CHAIN" | "CROSS_CHAIN";
  tool: string;
  fromChainId: SupportedChainId;
  toChainId: SupportedChainId;
  fromToken: TokenConfig;
  toToken: TokenConfig;
  fromAmountUnits: string;
  toAmountUnits: string;
  minAmountOutUnits: string;
  approvalAddress: string | null;
  executionDurationSeconds: number;
  priceImpactPct: number;
  platformFeeBps?: number;
  platformFeeUnits?: string;
  gasCosts?: Array<{ amountUSD?: string; token?: { symbol?: string } }>;
  transactionRequest?: {
    to?: string;
    data?: string;
    value?: string | number | bigint;
    chainId?: number;
  };
  expiresAt: string;
}

export interface QuoteErrorState {
  code?: string;
  message: string;
}

export interface UsePaymentExecutionOptions {
  readonly address?: `0x${string}` | string;
  readonly walletChainId?: number;
  readonly fromChainId: SupportedChainId;
  readonly fromTokenAddress: string;
}

export function usePaymentExecution({
  address,
  walletChainId,
  fromChainId,
  fromTokenAddress,
}: UsePaymentExecutionOptions) {
  const publicClient = usePublicClient({ chainId: fromChainId });
  const { switchChainAsync } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();

  const [quote, setQuote] = useState<QuotePayload | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState<QuoteErrorState | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);

  const quoteRequestIdRef = useRef(0);
  const quoteAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      quoteAbortRef.current?.abort();
    };
  }, []);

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
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [quote]);

  const clearQuote = useCallback(() => {
    quoteAbortRef.current?.abort();
    quoteRequestIdRef.current += 1;
    setQuote(null);
    setSecondsLeft(0);
    setQuoting(false);
  }, []);

  const requestQuote = useCallback(
    async (
      body: Record<string, unknown>,
      fallbackErrorMessage: string,
      options?: { preserveQuote?: boolean }
    ): Promise<QuotePayload | null> => {
      quoteAbortRef.current?.abort();
      const controller = new AbortController();
      quoteAbortRef.current = controller;
      const requestId = ++quoteRequestIdRef.current;

      if (!options?.preserveQuote) {
        setQuote(null);
        setSecondsLeft(0);
      }
      setQuoting(true);
      setQuoteError(null);

      try {
        const res = await fetch("/api/quote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify(body),
        });
        const data = (await res.json()) as {
          quote?: QuotePayload;
          code?: string;
          error?: string;
          message?: string;
        };

        if (
          controller.signal.aborted ||
          requestId !== quoteRequestIdRef.current
        ) {
          return null;
        }

        if (!res.ok || !data.quote) {
          setQuote(null);
          setSecondsLeft(0);
          setQuoteError({
            code: data.code,
            message: data.error ?? data.message ?? fallbackErrorMessage,
          });
          return null;
        }

        setQuote(data.quote);
        const remaining = Math.max(
          0,
          Math.ceil((new Date(data.quote.expiresAt).getTime() - Date.now()) / 1000)
        );
        setSecondsLeft(remaining);
        return data.quote;
      } catch {
        if (
          controller.signal.aborted ||
          requestId !== quoteRequestIdRef.current
        ) {
          return null;
        }
        setQuote(null);
        setSecondsLeft(0);
        setQuoteError({
          message: "Network error while requesting live quote. Refresh to retry.",
        });
        return null;
      } finally {
        if (requestId === quoteRequestIdRef.current) {
          setQuoting(false);
        }
      }
    },
    []
  );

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
        address && isAddress(address) && approvalSpender
          ? [address as `0x${string}`, approvalSpender]
          : undefined,
      chainId: fromChainId,
      query: {
        enabled: Boolean(
          address &&
            isAddress(address) &&
            approvalSpender &&
            isAddress(fromTokenAddress) &&
            quote &&
            secondsLeft > 0
        ),
      },
    }
  );

  const requiredInputUnits = quote ? BigInt(quote.fromAmountUnits) : 0n;
  const needsApproval = Boolean(
    quote &&
      approvalSpender &&
      approvalSpender !== "0x0000000000000000000000000000000000000000" &&
      (currentAllowance === undefined || currentAllowance < requiredInputUnits)
  );
  const quoteExpired = Boolean(quote && secondsLeft <= 0);
  const lowTimeForApproval = Boolean(
    needsApproval && !quoteExpired && secondsLeft > 0 && secondsLeft < 15
  );

  const gasUsd = useMemo(
    () =>
      quote?.gasCosts?.reduce(
        (sum, item) => sum + (Number(item.amountUSD ?? 0) || 0),
        0
      ),
    [quote]
  );

  const formattedFeeAmount = useMemo(() => {
    if (!quote || (quote.platformFeeBps ?? 0) <= 0) return null;
    const feeUnits =
      quote.platformFeeUnits ??
      calculatePaymentFee({
        sourceChainId: quote.fromChainId,
        sourceTokenAddress: quote.fromToken.address,
        targetChainId: quote.toChainId,
        targetTokenAddress: quote.toToken.address,
        sourceAmountUnits: quote.fromAmountUnits,
        quotedFeeBps: quote.platformFeeBps ?? 0,
      }).feeUnits;
    return formatCurrencyDisplay(
      feeUnits,
      quote.fromToken.decimals,
      quote.fromToken.symbol,
      4
    );
  }, [quote]);

  const ensureActiveChain = useCallback(
    async (targetChain: SupportedChainId) => {
      if (walletChainId !== targetChain) {
        await switchChainAsync({ chainId: targetChain });
      }
    },
    [walletChainId, switchChainAsync]
  );

  const approveExact = useCallback(async (): Promise<{
    ok: boolean;
    error?: string;
  }> => {
    if (!quote || !approvalSpender || secondsLeft <= 0) {
      return { ok: false };
    }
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

      // Strict exact ERC-20 approval only (never MAX_UINT256).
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
      return { ok: true };
    } catch (err) {
      return { ok: false, error: formatWalletError(err, "approve") };
    }
  }, [
    quote,
    approvalSpender,
    secondsLeft,
    ensureActiveChain,
    currentAllowance,
    writeContractAsync,
    publicClient,
    refetchAllowance,
  ]);

  return {
    publicClient,
    quote,
    setQuote,
    quoting,
    quoteError,
    setQuoteError,
    secondsLeft,
    quoteExpired,
    approvalSpender,
    currentAllowance,
    refetchAllowance,
    requiredInputUnits,
    needsApproval,
    lowTimeForApproval,
    gasUsd,
    formattedFeeAmount,
    clearQuote,
    requestQuote,
    ensureActiveChain,
    approveExact,
  };
}

export interface PolledAttemptUpdate {
  status: PaymentAttemptStatus;
  sourceTxHash: string;
  destTxHash: string | null;
  failureReason: string | null;
}

export function usePaymentStatusPolling({
  attemptId,
  slug,
  status,
  getHeaders,
  onUpdate,
}: {
  readonly attemptId: string | null;
  readonly slug: string | null;
  readonly status: PaymentAttemptStatus | null;
  readonly getHeaders?: () => Promise<Record<string, string>>;
  readonly onUpdate: (update: PolledAttemptUpdate) => void | Promise<void>;
}) {
  const onUpdateRef = useRef(onUpdate);
  const getHeadersRef = useRef(getHeaders);
  useEffect(() => {
    onUpdateRef.current = onUpdate;
    getHeadersRef.current = getHeaders;
  }, [onUpdate, getHeaders]);

  useEffect(() => {
    if (!attemptId || !slug) return;
    if (status && status !== "SUBMITTED" && status !== "BRIDGING") {
      return;
    }

    let cancelled = false;
    async function poll() {
      try {
        const headers = getHeadersRef.current
          ? await getHeadersRef.current()
          : undefined;
        const res = await fetch(
          `/api/payments/${encodeURIComponent(attemptId!)}/status?slug=${encodeURIComponent(slug!)}`,
          { headers, cache: "no-store" }
        );
        if (!res.ok) return;
        const data = (await res.json()) as { attempt?: PolledAttemptUpdate };
        if (cancelled || !data.attempt) return;
        await onUpdateRef.current(data.attempt);
      } catch {
        // Ignore transient polling blips.
      }
    }

    void poll();
    const timer = window.setInterval(poll, 3000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [attemptId, slug, status]);
}
