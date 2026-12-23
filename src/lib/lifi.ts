import {
  createConfig,
  getQuote as sdkGetQuote,
  getStatus as sdkGetStatus,
  type LiFiStep,
  type QuoteRequestFromAmount,
  type QuoteRequestToAmount,
  type StatusResponse,
} from "@lifi/sdk";
import { isAddress } from "viem";
import { isSupportedChainId, type SupportedChainId } from "@/config/chains";
import { getTokenByAddress, type TokenConfig } from "@/config/tokens";
import { applyFeeBps, toBigIntUnits } from "./money";

export const HIRA_PLATFORM_FEE_RATE = 0.003; // 0.3%
export const HIRA_PLATFORM_FEE_BPS = 30;
export const QUOTE_TTL_SECONDS = 45;
export const MAX_PRICE_IMPACT_PCT = 2.0;

let lifiConfigured = false;

function ensureLifiConfig(): void {
  if (lifiConfigured) return;
  createConfig({
    integrator: process.env.LIFI_INTEGRATOR_ID?.trim() || "hira-workspace",
  });
  lifiConfigured = true;
}

export type QuoteMode = "EXACT_OUTPUT" | "EXACT_INPUT" | "EXACT_INPUT_FALLBACK";

export interface HiraQuoteRequest {
  readonly fromChainId: number;
  readonly fromTokenAddress: string;
  readonly fromAddress: string;
  readonly toChainId: number;
  readonly toTokenAddress: string;
  readonly toAddress: string;
  readonly toAmountUnits?: bigint | string;
  readonly fromAmountUnits?: bigint | string;
}

export interface HiraQuoteSuccess {
  readonly ok: true;
  readonly quoteMode: QuoteMode;
  readonly routeKind: "SAME_CHAIN" | "CROSS_CHAIN";
  readonly tool: string;
  readonly fromChainId: SupportedChainId;
  readonly toChainId: SupportedChainId;
  readonly fromToken: TokenConfig;
  readonly toToken: TokenConfig;
  readonly fromAmountUnits: string;
  readonly toAmountUnits: string;
  readonly minAmountOutUnits: string;
  readonly approvalAddress: string;
  readonly executionDurationSeconds: number;
  readonly priceImpactPct: number;
  readonly platformFeeBps: number;
  readonly slippage: number;
  readonly feeCosts: NonNullable<LiFiStep["estimate"]>["feeCosts"];
  readonly gasCosts: NonNullable<LiFiStep["estimate"]>["gasCosts"];
  readonly transactionRequest: LiFiStep["transactionRequest"];
  readonly expiresAt: string;
}

export interface HiraQuoteFailure {
  readonly ok: false;
  readonly code:
    | "UNSUPPORTED_CHAIN"
    | "UNSUPPORTED_TOKEN"
    | "INVALID_ADDRESS"
    | "INVALID_AMOUNT"
    | "NO_ROUTE"
    | "HIGH_PRICE_IMPACT";
  readonly message: string;
  readonly priceImpactPct?: number;
}

export type HiraQuoteResult = HiraQuoteSuccess | HiraQuoteFailure;

export interface LifiAdapterDeps {
  readonly getQuote?: (
    params: QuoteRequestFromAmount | QuoteRequestToAmount
  ) => Promise<LiFiStep>;
  readonly getStatus?: (params: {
    txHash: string;
    fromChain: number;
    toChain: number;
    bridge?: string;
  }) => Promise<StatusResponse>;
  readonly now?: () => number;
}

export function getAllowedSlippage(
  fromToken: TokenConfig,
  toToken: TokenConfig
): number {
  return fromToken.peggedCurrency === toToken.peggedCurrency ? 0.005 : 0.01;
}

export function computePriceImpactPct(step: LiFiStep): number {
  const fromUsd = Number(step.estimate?.fromAmountUSD ?? "");
  const toUsd = Number(step.estimate?.toAmountUSD ?? "");
  if (!Number.isFinite(fromUsd) || !Number.isFinite(toUsd) || fromUsd <= 0) {
    return 0;
  }
  const rawPct = ((fromUsd - toUsd) / fromUsd) * 100;
  return rawPct > 0 ? Number(rawPct.toFixed(4)) : 0;
}

function scaleSamePegAmount(
  targetUnits: bigint,
  fromDecimals: number,
  toDecimals: number
): bigint {
  if (fromDecimals === toDecimals) return targetUnits;
  if (fromDecimals > toDecimals) {
    return targetUnits * 10n ** BigInt(fromDecimals - toDecimals);
  }
  const divisor = 10n ** BigInt(toDecimals - fromDecimals);
  // Ceiling division so input covers target output across decimal downscaling.
  return (targetUnits + divisor - 1n) / divisor;
}

function getIntegratorParams() {
  const integrator = process.env.LIFI_INTEGRATOR_ID?.trim() || "hira-workspace";
  const referrer = process.env.TREASURY_WALLET_ADDRESS?.trim();
  return {
    integrator,
    fee: HIRA_PLATFORM_FEE_RATE,
    ...(referrer && isAddress(referrer) ? { referrer } : {}),
  };
}

export async function getHiraQuote(
  input: HiraQuoteRequest,
  deps: LifiAdapterDeps = {}
): Promise<HiraQuoteResult> {
  if (!isSupportedChainId(input.fromChainId) || !isSupportedChainId(input.toChainId)) {
    return {
      ok: false,
      code: "UNSUPPORTED_CHAIN",
      message: "Selected network is not in Hira's supported EVM networks.",
    };
  }

  const fromToken = getTokenByAddress(input.fromChainId, input.fromTokenAddress);
  const toToken = getTokenByAddress(input.toChainId, input.toTokenAddress);
  if (!fromToken || !toToken) {
    return {
      ok: false,
      code: "UNSUPPORTED_TOKEN",
      message: "Selected asset is not in Hira's whitelisted stablecoins.",
    };
  }

  if (!isAddress(input.fromAddress) || !isAddress(input.toAddress)) {
    return {
      ok: false,
      code: "INVALID_ADDRESS",
      message: "Sender and recipient wallet addresses must be valid EVM addresses.",
    };
  }

  let requestedToUnits: bigint | undefined;
  let requestedFromUnits: bigint | undefined;
  try {
    if (input.toAmountUnits !== undefined) {
      requestedToUnits = toBigIntUnits(input.toAmountUnits);
      if (requestedToUnits <= 0n) throw new Error("zero");
    } else if (input.fromAmountUnits !== undefined) {
      requestedFromUnits = toBigIntUnits(input.fromAmountUnits);
      if (requestedFromUnits <= 0n) throw new Error("zero");
    } else {
      throw new Error("missing");
    }
  } catch {
    return {
      ok: false,
      code: "INVALID_AMOUNT",
      message: "Transfer amount must be greater than zero.",
    };
  }

  ensureLifiConfig();
  const callQuote =
    deps.getQuote ??
    ((params: QuoteRequestFromAmount | QuoteRequestToAmount) =>
      sdkGetQuote(params as QuoteRequestFromAmount));

  const slippage = getAllowedSlippage(fromToken, toToken);
  const baseParams = {
    fromChain: input.fromChainId,
    fromToken: fromToken.address,
    fromAddress: input.fromAddress,
    toChain: input.toChainId,
    toToken: toToken.address,
    toAddress: input.toAddress,
    slippage,
    ...getIntegratorParams(),
  };

  let step: LiFiStep | undefined;
  let quoteMode: QuoteMode =
    requestedToUnits !== undefined ? "EXACT_OUTPUT" : "EXACT_INPUT";

  if (requestedToUnits !== undefined) {
    try {
      step = await callQuote({
        ...baseParams,
        toAmount: requestedToUnits.toString(),
      });
    } catch {
      // Fallback to grossed-up exact-input quote for same-peg pairs when a bridge rejects toAmount.
      if (fromToken.peggedCurrency === toToken.peggedCurrency) {
        const grossTarget = applyFeeBps(
          requestedToUnits,
          HIRA_PLATFORM_FEE_BPS
        ).grossUnits;
        const fallbackFromUnits = scaleSamePegAmount(
          grossTarget,
          fromToken.decimals,
          toToken.decimals
        );
        try {
          step = await callQuote({
            ...baseParams,
            fromAmount: fallbackFromUnits.toString(),
          });
          quoteMode = "EXACT_INPUT_FALLBACK";
        } catch {
          step = undefined;
        }
      }
    }
  } else if (requestedFromUnits !== undefined) {
    try {
      step = await callQuote({
        ...baseParams,
        fromAmount: requestedFromUnits.toString(),
      });
    } catch {
      step = undefined;
    }
  }

  if (!step || !step.estimate) {
    return {
      ok: false,
      code: "NO_ROUTE",
      message: "No liquid route is currently available for this asset pair.",
    };
  }

  const priceImpactPct = computePriceImpactPct(step);
  if (priceImpactPct > MAX_PRICE_IMPACT_PCT) {
    return {
      ok: false,
      code: "HIGH_PRICE_IMPACT",
      priceImpactPct,
      message: `Route blocked: price impact (${priceImpactPct.toFixed(2)}%) exceeds the ${MAX_PRICE_IMPACT_PCT}% safety cap.`,
    };
  }

  const nowMs = (deps.now ?? Date.now)();
  return {
    ok: true,
    quoteMode,
    routeKind:
      input.fromChainId === input.toChainId ? "SAME_CHAIN" : "CROSS_CHAIN",
    tool: step.tool,
    fromChainId: input.fromChainId,
    toChainId: input.toChainId,
    fromToken,
    toToken,
    fromAmountUnits: step.estimate.fromAmount,
    toAmountUnits: step.estimate.toAmount,
    minAmountOutUnits: step.estimate.toAmountMin,
    approvalAddress: step.estimate.approvalAddress,
    executionDurationSeconds: step.estimate.executionDuration,
    priceImpactPct,
    platformFeeBps: HIRA_PLATFORM_FEE_BPS,
    slippage,
    feeCosts: step.estimate.feeCosts ?? [],
    gasCosts: step.estimate.gasCosts ?? [],
    transactionRequest: step.transactionRequest,
    expiresAt: new Date(nowMs + QUOTE_TTL_SECONDS * 1000).toISOString(),
  };
}

export type NormalizedTransferStatus =
  | "SUBMITTED"
  | "BRIDGING"
  | "COMPLETED"
  | "FAILED"
  | "REFUNDED";

export interface TransferStatusResult {
  readonly status: NormalizedTransferStatus;
  readonly substatus?: string;
  readonly message?: string;
  readonly destTxHash?: string;
  readonly explorerLink?: string;
}

export async function getTransferStatus(
  params: {
    readonly txHash: string;
    readonly fromChainId: SupportedChainId;
    readonly toChainId: SupportedChainId;
    readonly tool?: string;
  },
  deps: LifiAdapterDeps = {}
): Promise<TransferStatusResult> {
  ensureLifiConfig();
  const callStatus = deps.getStatus ?? sdkGetStatus;

  const response = await callStatus({
    txHash: params.txHash,
    fromChain: params.fromChainId,
    toChain: params.toChainId,
    ...(params.tool ? { bridge: params.tool } : {}),
  });

  let status: NormalizedTransferStatus = "BRIDGING";
  if (response.status === "DONE") {
    status = response.substatus === "REFUNDED" ? "REFUNDED" : "COMPLETED";
  } else if (response.status === "FAILED" || response.status === "INVALID") {
    status = "FAILED";
  } else if (response.status === "NOT_FOUND") {
    status = "SUBMITTED";
  }

  const receiving =
    "receiving" in response ? response.receiving : undefined;
  const rawDestTxHash =
    receiving && "txHash" in receiving ? receiving.txHash : undefined;
  const destTxHash =
    typeof rawDestTxHash === "string" ? rawDestTxHash : undefined;
  const rawExplorerLink =
    "lifiExplorerLink" in response ? response.lifiExplorerLink : undefined;
  const explorerLink =
    typeof rawExplorerLink === "string" ? rawExplorerLink : undefined;

  return {
    status,
    substatus: response.substatus,
    message: response.substatusMessage,
    destTxHash,
    explorerLink,
  };
}
