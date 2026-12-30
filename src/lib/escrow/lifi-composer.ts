import {
  createConfig,
  getContractCallsQuote as sdkGetContractCallsQuote,
  type ContractCallsQuoteRequest,
  type LiFiStep,
} from "@lifi/sdk";
import { getAddress, isAddress } from "viem";
import {
  isSupportedChainId,
  isSupportedEscrowChainId,
  type EscrowChainId,
} from "@/config/chains";
import { getEscrowDeployment } from "@/config/escrow-contracts";
import {
  getEscrowTokenByAddress,
  type EscrowTokenConfig,
  type TokenConfig,
} from "@/config/tokens";
import {
  evaluatePriceImpact,
  getAllowedSlippage,
  HIRA_PLATFORM_FEE_BPS,
  HIRA_PLATFORM_FEE_RATE,
  QUOTE_TTL_SECONDS,
} from "@/lib/lifi";
import { toBigIntUnits } from "@/lib/money";
import {
  encodeFundMilestonesCalldata,
  encodeLifiDepositCalldata,
} from "./calldata";

export const ESCROW_DIRECT_FUND_TOOL = "escrow-direct";

let lifiComposerConfigured = false;
function ensureLifiComposerConfig(): void {
  if (lifiComposerConfigured) return;
  createConfig({
    integrator: process.env.LIFI_INTEGRATOR_ID?.trim() || "hira-workspace",
  });
  lifiComposerConfigured = true;
}

export interface EscrowFundQuoteRequest {
  readonly escrowId: `0x${string}`;
  readonly vaultAddress: `0x${string}`;
  readonly lifiReceiverAddress?: `0x${string}` | null;
  readonly milestoneIndexes: readonly number[];
  readonly requiredAmountUnits: bigint | string;
  readonly payerAddress: string;
  readonly fromAddress: string;
  readonly fromChainId: number;
  readonly fromTokenAddress: string;
  readonly toChainId: number;
  readonly toTokenAddress: string;
}

export interface EscrowFundQuoteSuccess {
  readonly ok: true;
  readonly routeKind: "SAME_CHAIN_DIRECT" | "CROSS_CHAIN_COMPOSER";
  readonly tool: string;
  readonly fromChainId: EscrowChainId;
  readonly toChainId: EscrowChainId;
  readonly fromToken: EscrowTokenConfig;
  readonly toToken: EscrowTokenConfig;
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

export interface EscrowFundQuoteFailure {
  readonly ok: false;
  readonly code:
    | "UNSUPPORTED_CHAIN"
    | "UNSUPPORTED_TOKEN"
    | "INVALID_ADDRESS"
    | "INVALID_AMOUNT"
    | "TESTNET_CROSS_CHAIN_UNSUPPORTED"
    | "RECEIVER_NOT_DEPLOYED"
    | "NO_ROUTE"
    | "HIGH_PRICE_IMPACT"
    | "UNVERIFIED_PRICE_IMPACT";
  readonly message: string;
  readonly priceImpactPct?: number;
}

export type EscrowFundQuoteResult =
  | EscrowFundQuoteSuccess
  | EscrowFundQuoteFailure;

export interface EscrowLifiDeps {
  readonly getContractCallsQuote?: (
    params: ContractCallsQuoteRequest
  ) => Promise<LiFiStep>;
  readonly now?: () => number;
}

function isIntegratorFeeConfigError(err: unknown): boolean {
  const msg =
    err instanceof Error ? err.message : typeof err === "string" ? err : "";
  return /not configured for collecting fees|configure your fee wallet|integrator.*fee/i.test(
    msg
  );
}

/**
 * Generates either a 0% LI.FI-fee same-chain `HiraEscrowVault.fundMilestones` transaction
 * or a cross-chain/swap LI.FI Composer quote targeting `HiraEscrowLifiReceiver.depositFromBridge`.
 */
export async function getEscrowFundingQuote(
  input: EscrowFundQuoteRequest,
  deps: EscrowLifiDeps = {}
): Promise<EscrowFundQuoteResult> {
  if (
    !isSupportedEscrowChainId(input.fromChainId) ||
    !isSupportedEscrowChainId(input.toChainId)
  ) {
    return {
      ok: false,
      code: "UNSUPPORTED_CHAIN",
      message: "Selected network is not supported for Hira escrow funding.",
    };
  }

  const fromToken = getEscrowTokenByAddress(
    input.fromChainId,
    input.fromTokenAddress
  );
  const toToken = getEscrowTokenByAddress(input.toChainId, input.toTokenAddress);
  if (!fromToken || !toToken) {
    return {
      ok: false,
      code: "UNSUPPORTED_TOKEN",
      message: "Selected stablecoin is not whitelisted on this network.",
    };
  }

  if (
    !isAddress(input.fromAddress) ||
    !isAddress(input.payerAddress) ||
    !isAddress(input.vaultAddress)
  ) {
    return {
      ok: false,
      code: "INVALID_ADDRESS",
      message: "Wallet and vault addresses must be valid EVM addresses.",
    };
  }

  let requiredUnits: bigint;
  try {
    requiredUnits = toBigIntUnits(input.requiredAmountUnits);
    if (requiredUnits <= 0n || input.milestoneIndexes.length === 0) {
      throw new Error("invalid");
    }
  } catch {
    return {
      ok: false,
      code: "INVALID_AMOUNT",
      message: "Milestone funding amount must be greater than zero.",
    };
  }

  const nowMs = (deps.now ?? Date.now)();

  // Fast-path: same-chain, same-token direct deposit into HiraEscrowVault (0% routing fee).
  if (
    input.fromChainId === input.toChainId &&
    fromToken.address.toLowerCase() === toToken.address.toLowerCase()
  ) {
    const calldata = encodeFundMilestonesCalldata(
      input.escrowId,
      input.milestoneIndexes
    );
    return {
      ok: true,
      routeKind: "SAME_CHAIN_DIRECT",
      tool: ESCROW_DIRECT_FUND_TOOL,
      fromChainId: input.fromChainId,
      toChainId: input.toChainId,
      fromToken,
      toToken,
      fromAmountUnits: requiredUnits.toString(),
      toAmountUnits: requiredUnits.toString(),
      minAmountOutUnits: requiredUnits.toString(),
      approvalAddress: getAddress(input.vaultAddress),
      executionDurationSeconds: 15,
      priceImpactPct: 0,
      platformFeeBps: 0,
      slippage: 0,
      feeCosts: [],
      gasCosts: [],
      transactionRequest: {
        to: getAddress(input.vaultAddress),
        data: calldata,
        value: "0",
        chainId: input.fromChainId,
      },
      expiresAt: new Date(nowMs + QUOTE_TTL_SECONDS * 1000).toISOString(),
    };
  }

  // Cross-chain / swap funding via LI.FI Composer requires supported mainnet routes.
  if (
    !isSupportedChainId(input.fromChainId) ||
    !isSupportedChainId(input.toChainId)
  ) {
    return {
      ok: false,
      code: "TESTNET_CROSS_CHAIN_UNSUPPORTED",
      message:
        "Cross-chain LI.FI routing is available on mainnets only. On Base Sepolia testnet, fund directly with Base Sepolia USDC.",
    };
  }

  const receiverAddress =
    input.lifiReceiverAddress ??
    getEscrowDeployment(input.toChainId).lifiReceiverAddress;

  if (!receiverAddress || !isAddress(receiverAddress)) {
    return {
      ok: false,
      code: "RECEIVER_NOT_DEPLOYED",
      message:
        "Cross-chain escrow deposit adapter is not configured on the destination network.",
    };
  }

  ensureLifiComposerConfig();
  const callComposerQuote =
    deps.getContractCallsQuote ??
    ((params: ContractCallsQuoteRequest) => sdkGetContractCallsQuote(params));

  const slippage = getAllowedSlippage(
    fromToken as TokenConfig,
    toToken as TokenConfig
  );
  const depositCalldata = encodeLifiDepositCalldata({
    escrowId: input.escrowId,
    milestoneIndexes: input.milestoneIndexes,
    tokenAddress: toToken.address,
    bridgedAmountUnits: requiredUnits,
    refundRecipient: input.payerAddress,
  });

  const integrator = process.env.LIFI_INTEGRATOR_ID?.trim() || "hira-workspace";
  const referrer = process.env.TREASURY_WALLET_ADDRESS?.trim();

  const buildRequest = (includeFee: boolean): ContractCallsQuoteRequest => ({
    fromAddress: getAddress(input.fromAddress),
    fromChain: input.fromChainId,
    fromToken: fromToken.address,
    toChain: input.toChainId,
    toToken: toToken.address,
    toAmount: requiredUnits.toString(),
    toFallbackAddress: getAddress(input.payerAddress),
    slippage,
    integrator,
    ...(includeFee ? { fee: HIRA_PLATFORM_FEE_RATE } : {}),
    ...(referrer && isAddress(referrer) ? { referrer } : {}),
    contractCalls: [
      {
        fromAmount: requiredUnits.toString(),
        fromTokenAddress: toToken.address,
        toContractAddress: getAddress(receiverAddress),
        toContractCallData: depositCalldata,
        toContractGasLimit: "350000",
      },
    ],
  });

  let useFee = true;
  let step: LiFiStep | undefined;
  try {
    step = await callComposerQuote(buildRequest(true));
  } catch (err) {
    if (isIntegratorFeeConfigError(err)) {
      useFee = false;
      try {
        step = await callComposerQuote(buildRequest(false));
      } catch {
        step = undefined;
      }
    } else {
      step = undefined;
    }
  }

  if (!step || !step.estimate) {
    return {
      ok: false,
      code: "NO_ROUTE",
      message:
        "No liquid cross-chain route is currently available to fund this escrow.",
    };
  }

  try {
    const minOut = toBigIntUnits(step.estimate.toAmountMin);
    if (minOut < requiredUnits) {
      return {
        ok: false,
        code: "NO_ROUTE",
        message:
          "Available bridge route does not guarantee the exact milestone funding amount after slippage.",
      };
    }
  } catch {
    return {
      ok: false,
      code: "NO_ROUTE",
      message: "Routing quote returned an invalid minimum output amount.",
    };
  }

  const priceImpact = evaluatePriceImpact(
    step,
    fromToken as TokenConfig,
    toToken as TokenConfig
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

  return {
    ok: true,
    routeKind: "CROSS_CHAIN_COMPOSER",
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
    priceImpactPct: priceImpact.priceImpactPct,
    platformFeeBps: useFee ? HIRA_PLATFORM_FEE_BPS : 0,
    slippage,
    feeCosts: step.estimate.feeCosts ?? [],
    gasCosts: step.estimate.gasCosts ?? [],
    transactionRequest: step.transactionRequest,
    expiresAt: new Date(nowMs + QUOTE_TTL_SECONDS * 1000).toISOString(),
  };
}
