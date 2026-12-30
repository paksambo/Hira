import { applyFeeBps, toBigIntUnits } from "./money";

export const HIRA_PLATFORM_FEE_BPS = 30;
export const HIRA_DIRECT_TRANSFER_FEE_BPS = 0;
export const HIRA_PLATFORM_FEE_RATE = HIRA_PLATFORM_FEE_BPS / 10_000;
export const DIRECT_TRANSFER_TOOL = "direct";

export const ALLOWED_PLATFORM_FEE_BPS = [
  HIRA_DIRECT_TRANSFER_FEE_BPS,
  HIRA_PLATFORM_FEE_BPS,
] as const;

export interface FeeCostLike {
  readonly name?: string;
  readonly percentage?: string;
  readonly amount?: string;
  readonly included?: boolean;
}

export interface RouteAssetPair {
  readonly sourceChainId: number;
  readonly sourceTokenAddress: string;
  readonly targetChainId: number;
  readonly targetTokenAddress: string;
}

export interface ResolvePlatformFeeBpsInput extends RouteAssetPair {
  /**
   * Whether LI.FI integrator fee collection was active for this route.
   * When false (e.g. integrator fee fallback), resolves to 0 bps.
   */
  readonly integratorFeeActive?: boolean;
  /** Optional LI.FI feeCosts array from quote or settlement status. */
  readonly feeCosts?: readonly FeeCostLike[] | null;
  /** Optional candidate bps from quote or persisted attempt (validated against policy). */
  readonly quotedFeeBps?: number | null;
}

export interface CalculatePaymentFeeInput extends ResolvePlatformFeeBpsInput {
  readonly sourceAmountUnits: bigint | string;
}

export interface PaymentFeeSummary {
  readonly isDirectTransfer: boolean;
  readonly feeBps: number;
  readonly feeRate: number;
  readonly feePercentageLabel: string;
  readonly sourceAmountUnits: string;
  readonly feeUnits: string;
  readonly netSourceAmountUnits: string;
}

export interface ReconcileSettlementFeeInput extends RouteAssetPair {
  readonly recordedSourceAmountUnits: bigint | string;
  readonly recordedPlatformFeeBps?: number | null;
  readonly settledSourceAmountUnits?: bigint | string | null;
  readonly feeCosts?: readonly FeeCostLike[] | null;
}

/**
 * Canonical predicate for zero-fee direct same-chain, same-token transfers.
 * Never trusts client-supplied tool names alone.
 */
export function isDirectSameAssetTransfer(pair: RouteAssetPair): boolean {
  return (
    pair.sourceChainId === pair.targetChainId &&
    pair.sourceTokenAddress.trim().toLowerCase() ===
      pair.targetTokenAddress.trim().toLowerCase()
  );
}

/**
 * Validates that a platform fee bps value conforms to Hira's fee policy (0 or 30 bps).
 */
export function isAllowedPlatformFeeBps(bps: number): boolean {
  return (
    Number.isInteger(bps) &&
    (bps === HIRA_DIRECT_TRANSFER_FEE_BPS || bps === HIRA_PLATFORM_FEE_BPS)
  );
}

/**
 * Formats basis points consistently across quote, UI, transactions, and PDF receipts.
 * Examples: 0 -> "0%", 30 -> "0.3%", 25 -> "0.25%".
 */
export function formatFeePercentage(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) return "0%";
  const pct = bps / 100;
  return `${Number.isInteger(pct) ? pct : Number(pct.toFixed(2))}%`;
}

/**
 * Extracts Hira's integrator fee bps from LI.FI `feeCosts` when explicitly reported.
 * Returns null if no integrator fee entry is present in `feeCosts`.
 */
export function extractIntegratorFeeBpsFromFeeCosts(
  feeCosts?: readonly FeeCostLike[] | null
): number | null {
  if (!Array.isArray(feeCosts) || feeCosts.length === 0) return null;

  for (const entry of feeCosts) {
    if (!entry || typeof entry !== "object") continue;
    const name = typeof entry.name === "string" ? entry.name.trim() : "";
    const isIntegratorEntry = /integrator|hira/i.test(name);
    if (!isIntegratorEntry) continue;

    if (typeof entry.percentage === "string" && entry.percentage.trim() !== "") {
      const parsedPct = Number(entry.percentage);
      if (Number.isFinite(parsedPct) && parsedPct >= 0 && parsedPct < 1) {
        const bps = Math.round(parsedPct * 10_000);
        if (bps >= 0 && bps < 10_000) {
          return bps;
        }
      }
    }

    if (entry.amount === "0") {
      return HIRA_DIRECT_TRANSFER_FEE_BPS;
    }
  }

  return null;
}

/**
 * Resolves the canonical platform fee in basis points across quote, tracking/DB,
 * settlement, and receipt rendering.
 */
export function resolvePlatformFeeBps(input: ResolvePlatformFeeBpsInput): number {
  if (isDirectSameAssetTransfer(input)) {
    return HIRA_DIRECT_TRANSFER_FEE_BPS;
  }

  if (input.integratorFeeActive === false) {
    return HIRA_DIRECT_TRANSFER_FEE_BPS;
  }

  const fromFeeCosts = extractIntegratorFeeBpsFromFeeCosts(input.feeCosts);
  if (fromFeeCosts !== null) {
    return fromFeeCosts;
  }

  if (
    input.quotedFeeBps !== undefined &&
    input.quotedFeeBps !== null &&
    isAllowedPlatformFeeBps(input.quotedFeeBps)
  ) {
    return input.quotedFeeBps;
  }

  return HIRA_PLATFORM_FEE_BPS;
}

/**
 * Single source of truth for calculating Hira platform fee units and net source units
 * from integer base units.
 */
export function calculatePaymentFee(
  input: CalculatePaymentFeeInput
): PaymentFeeSummary {
  const isDirectTransfer = isDirectSameAssetTransfer(input);
  const feeBps = resolvePlatformFeeBps(input);
  const breakdown = applyFeeBps(input.sourceAmountUnits, feeBps);

  return {
    isDirectTransfer,
    feeBps,
    feeRate: feeBps / 10_000,
    feePercentageLabel: formatFeePercentage(feeBps),
    sourceAmountUnits: breakdown.baseUnits.toString(),
    feeUnits: breakdown.feeUnits.toString(),
    netSourceAmountUnits: breakdown.netUnits.toString(),
  };
}

/**
 * Computes the minimum gross source units required so that deducting `feeBps`
 * still yields at least `targetAmountUnits`.
 */
export function calculateGrossSourceUnits(
  targetAmountUnits: bigint | string,
  feeBps = HIRA_PLATFORM_FEE_BPS
): bigint {
  return applyFeeBps(targetAmountUnits, feeBps).grossUnits;
}

/**
 * Reconciles the authoritative fee summary during on-chain/bridge settlement so
 * database records, API responses, and PDF receipts never diverge from settled reality.
 */
export function reconcileSettlementFee(
  input: ReconcileSettlementFeeInput
): PaymentFeeSummary {
  let effectiveSourceUnits = toBigIntUnits(input.recordedSourceAmountUnits);

  if (
    input.settledSourceAmountUnits !== undefined &&
    input.settledSourceAmountUnits !== null
  ) {
    try {
      const settledUnits = toBigIntUnits(input.settledSourceAmountUnits);
      if (settledUnits > 0n) {
        effectiveSourceUnits = settledUnits;
      }
    } catch {
      // Keep recorded source amount if provider returned non-integer metadata.
    }
  }

  return calculatePaymentFee({
    sourceChainId: input.sourceChainId,
    sourceTokenAddress: input.sourceTokenAddress,
    targetChainId: input.targetChainId,
    targetTokenAddress: input.targetTokenAddress,
    sourceAmountUnits: effectiveSourceUnits,
    feeCosts: input.feeCosts,
    quotedFeeBps: input.recordedPlatformFeeBps,
  });
}
