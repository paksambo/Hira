"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowRightLeft,
  CheckCircle2,
  Loader2,
  Lock,
  RefreshCw,
  X,
} from "lucide-react";
import { erc20Abi, isAddress } from "viem";
import {
  useAccount,
  usePublicClient,
  useReadContract,
  useSendTransaction,
  useSwitchChain,
  useWriteContract,
} from "wagmi";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import {
  getEscrowChainConfig,
  getEscrowChainList,
  type EscrowChainId,
} from "@/config/chains";
import {
  formatTokenOptionLabel,
  getEscrowTokensForChain,
  type EscrowTokenConfig,
} from "@/config/tokens";
import { formatCurrencyDisplay } from "@/lib/money";
import { formatWalletError } from "@/lib/wallet-errors";
import type { EscrowContractView, EscrowMilestoneView } from "./escrow-types";

interface EscrowFundQuotePayload {
  routeKind: "SAME_CHAIN_DIRECT" | "CROSS_CHAIN_COMPOSER";
  tool: string;
  fromChainId: EscrowChainId;
  toChainId: EscrowChainId;
  fromToken: EscrowTokenConfig;
  toToken: EscrowTokenConfig;
  fromAmountUnits: string;
  toAmountUnits: string;
  minAmountOutUnits: string;
  approvalAddress: string;
  executionDurationSeconds: number;
  priceImpactPct: number;
  platformFeeBps: number;
  transactionRequest?: {
    to?: string;
    data?: string;
    value?: string | number | bigint;
    chainId?: number;
  };
  expiresAt: string;
}

export interface EscrowFundDialogProps {
  readonly open: boolean;
  readonly escrow: EscrowContractView;
  readonly milestonesToFund: readonly EscrowMilestoneView[];
  readonly getAccessToken: () => Promise<string | null>;
  readonly onClose: () => void;
  readonly onFunded: () => Promise<void> | void;
}

export function EscrowFundDialog({
  open,
  escrow,
  milestonesToFund,
  getAccessToken,
  onClose,
  onFunded,
}: EscrowFundDialogProps) {
  const { address, chainId: walletChainId } = useAccount();
  const { switchChainAsync } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const { sendTransactionAsync } = useSendTransaction();

  const availableChains = getEscrowChainList();
  const [fromChainId, setFromChainId] = useState<EscrowChainId>(
    escrow.chainId as EscrowChainId
  );
  const [fromTokenAddress, setFromTokenAddress] = useState<string>(
    escrow.tokenAddress
  );

  const [quote, setQuote] = useState<EscrowFundQuotePayload | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [stepLabel, setStepLabel] = useState<string | null>(null);
  const [txError, setTxError] = useState<string | null>(null);

  const publicClient = usePublicClient({ chainId: fromChainId });

  useEffect(() => {
    if (!open) return;
    setFromChainId(escrow.chainId as EscrowChainId);
    setFromTokenAddress(escrow.tokenAddress);
    setQuote(null);
    setQuoteError(null);
    setTxError(null);
    setStepLabel(null);
  }, [open, escrow.chainId, escrow.tokenAddress]);

  const fromTokens = getEscrowTokensForChain(fromChainId);
  const milestoneIndexes = useMemo(
    () => milestonesToFund.map((m) => m.milestoneIndex),
    [milestonesToFund]
  );
  const requiredTotalUnits = milestonesToFund.reduce(
    (sum, m) => sum + BigInt(m.amountUnits),
    0n
  );

  useEffect(() => {
    if (!quote) {
      setSecondsLeft(0);
      return;
    }
    const targetMs = new Date(quote.expiresAt).getTime();
    const tick = () =>
      setSecondsLeft(Math.max(0, Math.ceil((targetMs - Date.now()) / 1000)));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [quote]);

  const fetchQuote = useCallback(async () => {
    if (!open || !address || !isAddress(address) || milestoneIndexes.length === 0) {
      return;
    }
    setQuoting(true);
    setQuoteError(null);
    setTxError(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        setQuoteError("Sign in to request an escrow funding quote.");
        return;
      }
      const res = await fetch(`/api/escrows/${escrow.id}/fund-quote`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          fromAddress: address,
          fromChainId,
          fromTokenAddress,
          milestoneIndexes,
        }),
      });
      const json = (await res.json()) as {
        quote?: EscrowFundQuotePayload;
        error?: string;
      };
      if (!res.ok || !json.quote) {
        setQuote(null);
        setQuoteError(json.error ?? "Unable to quote escrow deposit route.");
        return;
      }
      setQuote(json.quote);
    } catch {
      setQuote(null);
      setQuoteError("Network error while fetching funding route.");
    } finally {
      setQuoting(false);
    }
  }, [
    open,
    address,
    escrow.id,
    fromChainId,
    fromTokenAddress,
    milestoneIndexes,
    getAccessToken,
  ]);

  useEffect(() => {
    if (open && address && isAddress(address)) {
      void fetchQuote();
    }
  }, [open, address, fromChainId, fromTokenAddress, fetchQuote]);

  const approvalSpender =
    quote?.approvalAddress && isAddress(quote.approvalAddress)
      ? (quote.approvalAddress as `0x${string}`)
      : undefined;

  const { data: currentAllowance, refetch: refetchAllowance } = useReadContract({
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
        open &&
          address &&
          isAddress(address) &&
          approvalSpender &&
          isAddress(fromTokenAddress) &&
          quote &&
          secondsLeft > 0
      ),
    },
  });

  const requiredInputUnits = quote ? BigInt(quote.fromAmountUnits) : 0n;
  const needsApproval = Boolean(
    quote &&
      approvalSpender &&
      (currentAllowance === undefined || currentAllowance < requiredInputUnits)
  );
  const quoteExpired = Boolean(quote && secondsLeft <= 0);

  async function handleExecuteFunding() {
    if (!quote || !address || !quote.transactionRequest?.to || !quote.transactionRequest?.data) {
      return;
    }
    setSubmitting(true);
    setTxError(null);
    try {
      if (walletChainId !== quote.fromChainId) {
        setStepLabel("Switching network...");
        await switchChainAsync({ chainId: quote.fromChainId });
      }

      if (needsApproval && approvalSpender) {
        // Ethereum Mainnet USDT requires resetting non-zero allowance to 0 before updating.
        if (
          quote.fromChainId === 1 &&
          quote.fromToken.symbol === "USDT" &&
          typeof currentAllowance === "bigint" &&
          currentAllowance > 0n
        ) {
          setStepLabel("Resetting USDT allowance to 0...");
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

        setStepLabel("Approving exact token amount...");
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
      }

      setStepLabel(
        quote.routeKind === "SAME_CHAIN_DIRECT"
          ? "Locking funds into escrow vault..."
          : "Submitting cross-chain bridge deposit..."
      );
      const txHash = await sendTransactionAsync({
        to: quote.transactionRequest.to as `0x${string}`,
        data: quote.transactionRequest.data as `0x${string}`,
        value: quote.transactionRequest.value
          ? BigInt(quote.transactionRequest.value)
          : 0n,
        chainId: quote.fromChainId,
      });

      if (publicClient && quote.routeKind === "SAME_CHAIN_DIRECT") {
        setStepLabel("Waiting for on-chain confirmation...");
        await publicClient.waitForTransactionReceipt({ hash: txHash });
      }

      setStepLabel("Syncing vault state...");
      const authToken = await getAccessToken();
      if (authToken) {
        await fetch(`/api/escrows/${escrow.id}/fund-track`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            milestoneIndexes,
            senderAddress: address,
            sourceChainId: quote.fromChainId,
            sourceTokenAddress: quote.fromToken.address,
            sourceAmountUnits: quote.fromAmountUnits,
            minAmountOutUnits: quote.minAmountOutUnits,
            lifiTool: quote.tool,
            sourceTxHash: txHash,
          }),
        });
      }

      onClose();
      await onFunded();
    } catch (err) {
      setTxError(formatWalletError(err));
    } finally {
      setSubmitting(false);
      setStepLabel(null);
    }
  }

  const destChain = getEscrowChainConfig(escrow.chainId);

  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!submitting) onClose();
      }}
      closedBy={submitting ? "none" : "any"}
      ariaLabelledBy="escrow-fund-dialog-title"
      className="w-[min(94vw,540px)] p-6"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="escrow-fund-dialog-title" className="font-display text-xl font-bold">
            Fund escrow vault
          </h2>
          <p className="mt-1 text-xs text-[var(--hira-ink-secondary)]">
            Lock{" "}
            <strong className="tabular-money text-[var(--hira-ink)]">
              {formatCurrencyDisplay(
                requiredTotalUnits,
                escrow.tokenDecimals,
                escrow.tokenSymbol
              )}{" "}
              {escrow.tokenSymbol}
            </strong>{" "}
            on {destChain?.name ?? `Chain ${escrow.chainId}`} for{" "}
            {milestonesToFund.length === 1
              ? milestonesToFund[0]?.title
              : `${milestonesToFund.length} milestones`}
            .
          </p>
        </div>
        <button
          type="button"
          aria-label="Close fund dialog"
          onClick={onClose}
          disabled={submitting}
          className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] text-[var(--hira-ink-secondary)] hover:bg-[var(--hira-subtle)]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="mt-5 space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="escrow-fund-chain"
              className="block text-xs font-medium text-[var(--hira-ink)]"
            >
              Pay from network
            </label>
            <Select
              id="escrow-fund-chain"
              value={fromChainId}
              disabled={submitting}
              onChange={(e) => {
                const nextChain = Number(e.target.value) as EscrowChainId;
                setFromChainId(nextChain);
                const tokens = getEscrowTokensForChain(nextChain);
                if (tokens[0]) setFromTokenAddress(tokens[0].address);
              }}
              className="mt-1.5"
            >
              {availableChains.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <label
              htmlFor="escrow-fund-token"
              className="block text-xs font-medium text-[var(--hira-ink)]"
            >
              Pay with asset
            </label>
            <Select
              id="escrow-fund-token"
              value={fromTokenAddress}
              disabled={submitting}
              onChange={(e) => setFromTokenAddress(e.target.value)}
              className="mt-1.5"
            >
              {fromTokens.map((t) => (
                <option key={t.address} value={t.address}>
                  {formatTokenOptionLabel(t)}
                </option>
              ))}
            </Select>
          </div>
        </div>

        {quoteError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] p-3 text-xs text-[var(--hira-status-error-fg)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{quoteError}</span>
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

        {quoting ? (
          <div className="flex items-center gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-4 text-xs text-[var(--hira-ink-secondary)]">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Calculating exact deposit route...
          </div>
        ) : quote ? (
          <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-4 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--hira-ink)]">
                {quote.routeKind === "SAME_CHAIN_DIRECT" ? (
                  <>
                    <Lock className="h-3.5 w-3.5 text-[var(--hira-accent)]" />
                    Direct vault lock (0% bridge fee)
                  </>
                ) : (
                  <>
                    <ArrowRightLeft className="h-3.5 w-3.5 text-[var(--hira-accent)]" />
                    Cross-chain deposit via {quote.tool}
                  </>
                )}
              </span>
              <span className="tabular-money text-[var(--hira-ink-muted)]">
                {quoteExpired ? "Expired" : `Valid ${secondsLeft}s`}
              </span>
            </div>

            <div className="flex items-center justify-between text-[var(--hira-ink-secondary)]">
              <span>You send</span>
              <span className="tabular-money font-semibold text-[var(--hira-ink)]">
                {formatCurrencyDisplay(
                  quote.fromAmountUnits,
                  quote.fromToken.decimals,
                  quote.fromToken.symbol
                )}{" "}
                {quote.fromToken.symbol}
              </span>
            </div>

            <div className="flex items-center justify-between text-[var(--hira-ink-secondary)]">
              <span>Locked in vault</span>
              <span className="tabular-money font-semibold text-[var(--hira-ink)]">
                {formatCurrencyDisplay(
                  requiredTotalUnits,
                  escrow.tokenDecimals,
                  escrow.tokenSymbol
                )}{" "}
                {escrow.tokenSymbol}
              </span>
            </div>

            {quote.routeKind === "CROSS_CHAIN_COMPOSER" ? (
              <p className="pt-1 text-[11px] leading-relaxed text-[var(--hira-ink-muted)]">
                Any positive bridge slippage surplus or race-condition conflict is
                automatically refunded to your wallet on {destChain?.shortName}.
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="flex items-center justify-between gap-3 border-t border-[var(--hira-border)] pt-4">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void fetchQuote()}
            disabled={quoting || submitting}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh quote
          </Button>

          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={onClose} disabled={submitting}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!quote || quoteExpired || quoting || submitting}
              onClick={() => void handleExecuteFunding()}
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  {stepLabel ?? "Processing..."}
                </>
              ) : needsApproval ? (
                <>
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  Approve exact &amp; lock funds
                </>
              ) : (
                <>
                  <Lock className="h-4 w-4" aria-hidden="true" />
                  Lock funds in vault
                </>
              )}
            </Button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
