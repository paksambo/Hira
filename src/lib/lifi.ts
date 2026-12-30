import {
  createConfig,
  getQuote as sdkGetQuote,
  getStatus as sdkGetStatus,
  getToken as sdkGetToken,
  type LiFiStep,
  type QuoteRequestFromAmount,
  type QuoteRequestToAmount,
  type StatusResponse,
} from "@lifi/sdk";
import { encodeFunctionData, erc20Abi, isAddress } from "viem";
import { isSupportedChainId, type SupportedChainId } from "@/config/chains";
import { getTokenByAddress, type TokenConfig } from "@/config/tokens";
import {
  calculateGrossSourceUnits,
  calculatePaymentFee,
  DIRECT_TRANSFER_TOOL,
  HIRA_PLATFORM_FEE_BPS,
  HIRA_PLATFORM_FEE_RATE,
  isDirectSameAssetTransfer,
  type FeeCostLike,
} from "./fees";
import { scaleTokenUnits, toBigIntUnits } from "./money";

export { DIRECT_TRANSFER_TOOL, HIRA_PLATFORM_FEE_BPS, HIRA_PLATFORM_FEE_RATE };
export const QUOTE_TTL_SECONDS = 45;
export const MAX_PRICE_IMPACT_PCT = 2.0;
const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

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
  readonly platformFeeUnits: string;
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
    | "HIGH_PRICE_IMPACT"
    | "UNVERIFIED_PRICE_IMPACT";
  readonly message: string;
  readonly priceImpactPct?: number;
}

export type HiraQuoteResult = HiraQuoteSuccess | HiraQuoteFailure;

export interface LifiAdapterDeps {
  readonly getQuote?: (
    params: QuoteRequestFromAmount | QuoteRequestToAmount
  ) => Promise<LiFiStep>;
  readonly getToken?: (
    chainId: number,
    tokenAddress: string
  ) => Promise<{ priceUSD?: string }>;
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

export type PriceImpactEvaluation =
  | { readonly ok: true; readonly priceImpactPct: number }
  | {
      readonly ok: false;
      readonly code: "HIGH_PRICE_IMPACT" | "UNVERIFIED_PRICE_IMPACT";
      readonly priceImpactPct?: number;
      readonly message: string;
    };

function computeSamePegUnitImpactPct(
  step: LiFiStep,
  fromToken: TokenConfig,
  toToken: TokenConfig,
  platformFeeBps = HIRA_PLATFORM_FEE_BPS
): number | null {
  try {
    const fromUnits = toBigIntUnits(step.estimate?.fromAmount ?? "");
    const toUnits = toBigIntUnits(step.estimate?.toAmount ?? "");
    if (fromUnits <= 0n || toUnits <= 0n) return null;

    const maxDecimals = Math.max(fromToken.decimals, toToken.decimals);
    const normFrom = fromUnits * 10n ** BigInt(maxDecimals - fromToken.decimals);
    const normTo = toUnits * 10n ** BigInt(maxDecimals - toToken.decimals);
    const effectiveBps =
      Number.isInteger(platformFeeBps) &&
      platformFeeBps >= 0 &&
      platformFeeBps < 10_000
        ? platformFeeBps
        : HIRA_PLATFORM_FEE_BPS;
    const netFromAfterFee =
      (normFrom * BigInt(10_000 - effectiveBps)) / 10_000n;
    if (netFromAfterFee <= 0n) return null;
    if (normTo >= netFromAfterFee) return 0;

    const scaledBps =
      ((netFromAfterFee - normTo) * 1_000_000n) / netFromAfterFee;
    return Number(scaledBps) / 10_000;
  } catch {
    return null;
  }
}

export function evaluatePriceImpact(
  step: LiFiStep,
  fromToken?: TokenConfig,
  toToken?: TokenConfig,
  platformFeeBps = HIRA_PLATFORM_FEE_BPS
): PriceImpactEvaluation {
  const fromUsdRaw = String(step.estimate?.fromAmountUSD ?? "").trim();
  const toUsdRaw = String(step.estimate?.toAmountUSD ?? "").trim();
  const fromUsd = fromUsdRaw ? Number(fromUsdRaw) : NaN;
  const toUsd = toUsdRaw ? Number(toUsdRaw) : NaN;

  if (
    Number.isFinite(fromUsd) &&
    Number.isFinite(toUsd) &&
    fromUsd > 0 &&
    toUsd > 0
  ) {
    const rawPct = ((fromUsd - toUsd) / fromUsd) * 100;
    const pct = rawPct > 0 ? Number(rawPct.toFixed(4)) : 0;
    if (pct > MAX_PRICE_IMPACT_PCT) {
      return {
        ok: false,
        code: "HIGH_PRICE_IMPACT",
        priceImpactPct: pct,
        message: `Route blocked: price impact (${pct.toFixed(2)}%) exceeds the ${MAX_PRICE_IMPACT_PCT}% safety cap.`,
      };
    }
    return { ok: true, priceImpactPct: pct };
  }

  if (!fromToken || !toToken) {
    return {
      ok: false,
      code: "UNVERIFIED_PRICE_IMPACT",
      message: "Route blocked: price impact metadata could not be verified.",
    };
  }

  if (fromToken.peggedCurrency !== toToken.peggedCurrency) {
    return {
      ok: false,
      code: "UNVERIFIED_PRICE_IMPACT",
      message:
        "Route blocked: USD valuation metadata is unavailable for this cross-currency route.",
    };
  }

  const unitImpactPct = computeSamePegUnitImpactPct(
    step,
    fromToken,
    toToken,
    platformFeeBps
  );
  if (unitImpactPct === null) {
    return {
      ok: false,
      code: "UNVERIFIED_PRICE_IMPACT",
      message: "Route blocked: quote amounts could not be verified.",
    };
  }

  if (unitImpactPct > MAX_PRICE_IMPACT_PCT) {
    return {
      ok: false,
      code: "HIGH_PRICE_IMPACT",
      priceImpactPct: unitImpactPct,
      message: `Route blocked: price impact (${unitImpactPct.toFixed(2)}%) exceeds the ${MAX_PRICE_IMPACT_PCT}% safety cap.`,
    };
  }

  return { ok: true, priceImpactPct: unitImpactPct };
}

function isIntegratorFeeConfigError(err: unknown): boolean {
  const msg =
    err instanceof Error ? err.message : typeof err === "string" ? err : "";
  return /not configured for collecting fees|configure your fee wallet|integrator.*fee/i.test(
    msg
  );
}

function estimateCrossCurrencyFromUnits(params: {
  readonly targetUnits: bigint;
  readonly fromToken: TokenConfig;
  readonly toToken: TokenConfig;
  readonly fromPriceUsd: number;
  readonly toPriceUsd: number;
  readonly slippage: number;
  readonly feeRate: number;
}): bigint | null {
  if (
    !Number.isFinite(params.fromPriceUsd) ||
    !Number.isFinite(params.toPriceUsd) ||
    params.fromPriceUsd <= 0 ||
    params.toPriceUsd <= 0
  ) {
    return null;
  }

  const targetHuman = Number(params.targetUnits) / 10 ** params.toToken.decimals;
  if (!Number.isFinite(targetHuman) || targetHuman <= 0) return null;

  const targetUsd = targetHuman * params.toPriceUsd;
  // Buffer slightly above slippage + fee so first fallback quote clears toAmountMin.
  const safetyMultiplier = 1 + params.slippage + params.feeRate + 0.005;
  const estFromHuman = (targetUsd / params.fromPriceUsd) * safetyMultiplier;
  const estUnitsNumber = Math.ceil(estFromHuman * 10 ** params.fromToken.decimals);
  if (!Number.isFinite(estUnitsNumber) || estUnitsNumber <= 0) return null;

  return BigInt(estUnitsNumber);
}

function getIntegratorParams(includeFee = true) {
  const integrator = process.env.LIFI_INTEGRATOR_ID?.trim() || "hira-workspace";
  const referrer = process.env.TREASURY_WALLET_ADDRESS?.trim();
  return {
    integrator,
    ...(includeFee ? { fee: HIRA_PLATFORM_FEE_RATE } : {}),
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

  // Fast-path: Direct same-chain, same-token ERC-20 transfer.
  // LI.FI rejects quotes where source and destination token on the same chain are identical.
  if (
    isDirectSameAssetTransfer({
      sourceChainId: input.fromChainId,
      sourceTokenAddress: fromToken.address,
      targetChainId: input.toChainId,
      targetTokenAddress: toToken.address,
    })
  ) {
    const directUnits = requestedToUnits ?? requestedFromUnits!;
    const directFee = calculatePaymentFee({
      sourceChainId: input.fromChainId,
      sourceTokenAddress: fromToken.address,
      targetChainId: input.toChainId,
      targetTokenAddress: toToken.address,
      sourceAmountUnits: directUnits,
    });
    const calldata = encodeFunctionData({
      abi: erc20Abi,
      functionName: "transfer",
      args: [input.toAddress as `0x${string}`, directUnits],
    });
    const nowMs = (deps.now ?? Date.now)();
    return {
      ok: true,
      quoteMode: requestedToUnits !== undefined ? "EXACT_OUTPUT" : "EXACT_INPUT",
      routeKind: "SAME_CHAIN",
      tool: DIRECT_TRANSFER_TOOL,
      fromChainId: input.fromChainId,
      toChainId: input.toChainId,
      fromToken,
      toToken,
      fromAmountUnits: directUnits.toString(),
      toAmountUnits: directUnits.toString(),
      minAmountOutUnits: directUnits.toString(),
      approvalAddress: ZERO_ADDRESS,
      executionDurationSeconds: 15,
      priceImpactPct: 0,
      platformFeeBps: directFee.feeBps,
      platformFeeUnits: directFee.feeUnits,
      slippage: 0,
      feeCosts: [],
      gasCosts: [],
      transactionRequest: {
        to: fromToken.address,
        data: calldata,
        value: "0",
        chainId: input.fromChainId,
      },
      expiresAt: new Date(nowMs + QUOTE_TTL_SECONDS * 1000).toISOString(),
    };
  }

  ensureLifiConfig();
  const rawCallQuote =
    deps.getQuote ??
    ((params: QuoteRequestFromAmount | QuoteRequestToAmount) =>
      sdkGetQuote(params as QuoteRequestFromAmount));
  const callGetToken = deps.getToken ?? sdkGetToken;

  const slippage = getAllowedSlippage(fromToken, toToken);
  let useIntegratorFee = true;

  const buildBaseParams = (includeFee: boolean) => ({
    fromChain: input.fromChainId,
    fromToken: fromToken.address,
    fromAddress: input.fromAddress,
    toChain: input.toChainId,
    toToken: toToken.address,
    toAddress: input.toAddress,
    slippage,
    ...getIntegratorParams(includeFee),
  });

  async function requestQuote(
    amountParams: { toAmount: string } | { fromAmount: string }
  ): Promise<LiFiStep> {
    try {
      return await rawCallQuote({
        ...buildBaseParams(useIntegratorFee),
        ...amountParams,
      } as QuoteRequestFromAmount | QuoteRequestToAmount);
    } catch (err) {
      if (useIntegratorFee && isIntegratorFeeConfigError(err)) {
        useIntegratorFee = false;
        return await rawCallQuote({
          ...buildBaseParams(false),
          ...amountParams,
        } as QuoteRequestFromAmount | QuoteRequestToAmount);
      }
      throw err;
    }
  }

  let step: LiFiStep | undefined;
  let quoteMode: QuoteMode =
    requestedToUnits !== undefined ? "EXACT_OUTPUT" : "EXACT_INPUT";

  if (requestedToUnits !== undefined) {
    try {
      step = await requestQuote({
        toAmount: requestedToUnits.toString(),
      });
    } catch {
      // Fallback to grossed-up exact-input quote when LI.FI rejects toAmount.
      if (fromToken.peggedCurrency === toToken.peggedCurrency) {
        const grossTarget = useIntegratorFee
          ? calculateGrossSourceUnits(requestedToUnits, HIRA_PLATFORM_FEE_BPS)
          : requestedToUnits;
        const fallbackFromUnits = scaleTokenUnits(
          grossTarget,
          toToken.decimals,
          fromToken.decimals,
          "ceil"
        );
        try {
          step = await requestQuote({
            fromAmount: fallbackFromUnits.toString(),
          });
          quoteMode = "EXACT_INPUT_FALLBACK";

          // Ensure fallback guaranteed minimum output still covers invoice target (FR-06).
          if (step?.estimate) {
            const minOut = toBigIntUnits(step.estimate.toAmountMin);
            if (minOut < requestedToUnits) {
              if (minOut > 0n && minOut * 100n >= requestedToUnits * 95n) {
                const adjustedFromUnits =
                  (fallbackFromUnits * requestedToUnits + minOut - 1n) / minOut;
                try {
                  const retryStep = await requestQuote({
                    fromAmount: adjustedFromUnits.toString(),
                  });
                  step = retryStep;
                } catch {
                  step = undefined;
                }
              } else {
                step = undefined;
              }
            }
          }
        } catch {
          step = undefined;
        }
      } else {
        // Cross-currency exact-output fallback (e.g., USD <-> IDR) using live token USD pricing.
        try {
          const [fromInfo, toInfo] = await Promise.all([
            callGetToken(input.fromChainId, fromToken.address),
            callGetToken(input.toChainId, toToken.address),
          ]);
          const fromPriceUsd = Number(fromInfo.priceUSD ?? "");
          const toPriceUsd = Number(toInfo.priceUSD ?? "");
          const initialFromUnits = estimateCrossCurrencyFromUnits({
            targetUnits: requestedToUnits,
            fromToken,
            toToken,
            fromPriceUsd,
            toPriceUsd,
            slippage,
            feeRate: useIntegratorFee ? HIRA_PLATFORM_FEE_RATE : 0,
          });

          if (initialFromUnits && initialFromUnits > 0n) {
            step = await requestQuote({
              fromAmount: initialFromUnits.toString(),
            });
            quoteMode = "EXACT_INPUT_FALLBACK";

            if (step?.estimate) {
              const minOut = toBigIntUnits(step.estimate.toAmountMin);
              if (minOut < requestedToUnits) {
                if (minOut > 0n && minOut * 100n >= requestedToUnits * 90n) {
                  const scaled =
                    (initialFromUnits * requestedToUnits + minOut - 1n) / minOut;
                  const buffered = (scaled * 1005n + 999n) / 1000n;
                  try {
                    const retryStep = await requestQuote({
                      fromAmount: buffered.toString(),
                    });
                    step = retryStep;
                  } catch {
                    step = undefined;
                  }
                } else {
                  step = undefined;
                }
              }
            }
          }
        } catch {
          step = undefined;
        }
      }
    }
  } else if (requestedFromUnits !== undefined) {
    try {
      step = await requestQuote({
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

  if (requestedToUnits !== undefined) {
    try {
      const guaranteedOut = toBigIntUnits(step.estimate.toAmountMin);
      if (guaranteedOut < requestedToUnits) {
        return {
          ok: false,
          code: "NO_ROUTE",
          message:
            "No route guarantees the full requested payout amount after slippage.",
        };
      }
    } catch {
      return {
        ok: false,
        code: "NO_ROUTE",
        message: "Quote returned an invalid minimum payout amount.",
      };
    }
  }

  const quoteFee = calculatePaymentFee({
    sourceChainId: input.fromChainId,
    sourceTokenAddress: fromToken.address,
    targetChainId: input.toChainId,
    targetTokenAddress: toToken.address,
    sourceAmountUnits: step.estimate.fromAmount,
    integratorFeeActive: useIntegratorFee,
    feeCosts: step.estimate.feeCosts,
  });

  const priceImpact = evaluatePriceImpact(
    step,
    fromToken,
    toToken,
    quoteFee.feeBps
  );
  if (!priceImpact.ok) {
    return {
      ok: false,
      code: priceImpact.code,
      ...(priceImpact.priceImpactPct !== undefined
        ? { priceImpactPct: priceImpact.priceImpactPct }
        : {}),
      message: priceImpact.message,
    };
  }
  const priceImpactPct = priceImpact.priceImpactPct;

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
    platformFeeBps: quoteFee.feeBps,
    platformFeeUnits: quoteFee.feeUnits,
    slippage,
    feeCosts: step.estimate.feeCosts ?? [],
    gasCosts: step.estimate.gasCosts ?? [],
    transactionRequest: step.transactionRequest,
    expiresAt: new Date(nowMs + QUOTE_TTL_SECONDS * 1000).toISOString(),
  };
}

export type NormalizedTransferStatus =
  | "NOT_FOUND"
  | "SUBMITTED"
  | "BRIDGING"
  | "COMPLETED"
  | "FAILED"
  | "REFUNDED";

export interface TransferEndpointDetails {
  readonly chainId?: number;
  readonly txHash?: string;
  readonly tokenAddress?: string;
  readonly amount?: string;
  readonly address?: string;
}

export interface TransferStatusResult {
  readonly status: NormalizedTransferStatus;
  readonly substatus?: string;
  readonly message?: string;
  readonly destTxHash?: string;
  readonly explorerLink?: string;
  readonly sending?: TransferEndpointDetails;
  readonly receiving?: TransferEndpointDetails;
  readonly feeCosts?: readonly FeeCostLike[];
}

function extractTransferEndpoint(
  raw: unknown,
  fallbackAddress: unknown,
  addressField: "fromAddress" | "toAddress"
): TransferEndpointDetails | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const obj = raw as Record<string, unknown>;
  const token =
    obj.token && typeof obj.token === "object"
      ? (obj.token as Record<string, unknown>)
      : undefined;

  const chainId = typeof obj.chainId === "number" ? obj.chainId : undefined;
  const txHash = typeof obj.txHash === "string" ? obj.txHash : undefined;
  const tokenAddress =
    token && typeof token.address === "string" ? token.address : undefined;
  const amount = typeof obj.amount === "string" ? obj.amount : undefined;
  const directAddr =
    typeof obj[addressField] === "string"
      ? (obj[addressField] as string)
      : undefined;
  const address =
    directAddr ??
    (typeof fallbackAddress === "string" ? fallbackAddress : undefined);

  if (
    chainId === undefined &&
    txHash === undefined &&
    tokenAddress === undefined &&
    amount === undefined &&
    address === undefined
  ) {
    return undefined;
  }

  return { chainId, txHash, tokenAddress, amount, address };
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
    status = "NOT_FOUND";
  }

  const record = response as unknown as Record<string, unknown>;
  const sending = extractTransferEndpoint(
    record.sending,
    record.fromAddress,
    "fromAddress"
  );
  const receiving = extractTransferEndpoint(
    record.receiving,
    record.toAddress,
    "toAddress"
  );
  const destTxHash = receiving?.txHash;
  const rawExplorerLink =
    "lifiExplorerLink" in response ? response.lifiExplorerLink : undefined;
  const explorerLink =
    typeof rawExplorerLink === "string" ? rawExplorerLink : undefined;

  const rawFeeCosts = Array.isArray(record.feeCosts)
    ? (record.feeCosts as FeeCostLike[])
    : record.sending &&
        typeof record.sending === "object" &&
        Array.isArray((record.sending as Record<string, unknown>).feeCosts)
      ? ((record.sending as Record<string, unknown>).feeCosts as FeeCostLike[])
      : undefined;

  return {
    status,
    substatus: response.substatus,
    message: response.substatusMessage,
    destTxHash,
    explorerLink,
    sending,
    receiving,
    ...(rawFeeCosts ? { feeCosts: rawFeeCosts } : {}),
  };
}
