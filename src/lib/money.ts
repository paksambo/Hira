import { formatUnits, parseUnits } from "viem";

const BASE_UNIT_REGEX = /^\d+$/;
const DECIMAL_AMOUNT_REGEX = /^\d+(?:\.\d+)?$/;
const BPS_DENOMINATOR = 10_000n;

function assertValidDecimals(decimals: number): void {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
    throw new RangeError(`Invalid token decimals: ${decimals}`);
  }
}

export function toBigIntUnits(units: bigint | string): bigint {
  if (typeof units === "bigint") {
    if (units < 0n) {
      throw new RangeError("Token base units cannot be negative");
    }
    return units;
  }
  const trimmed = units.trim();
  if (!BASE_UNIT_REGEX.test(trimmed)) {
    throw new Error(`Invalid token base units string: "${units}"`);
  }
  return BigInt(trimmed);
}

export function parseTokenAmount(amount: string, decimals: number): bigint {
  assertValidDecimals(decimals);
  const trimmed = amount.trim();
  if (!DECIMAL_AMOUNT_REGEX.test(trimmed)) {
    throw new Error(`Invalid token amount: "${amount}"`);
  }

  const [, fraction = ""] = trimmed.split(".");
  if (fraction.length > decimals) {
    throw new Error(
      `Amount "${amount}" exceeds maximum precision of ${decimals} decimals`
    );
  }

  return parseUnits(trimmed, decimals);
}

export function formatTokenAmount(
  units: bigint | string,
  decimals: number,
  maxFractionDigits?: number
): string {
  assertValidDecimals(decimals);
  const formatted = formatUnits(toBigIntUnits(units), decimals);

  if (maxFractionDigits === undefined) {
    return formatted;
  }
  if (!Number.isInteger(maxFractionDigits) || maxFractionDigits < 0) {
    throw new RangeError(`Invalid maxFractionDigits: ${maxFractionDigits}`);
  }

  const [whole, fraction] = formatted.split(".");
  if (!fraction || maxFractionDigits === 0) {
    return whole ?? "0";
  }

  const clipped = fraction.slice(0, maxFractionDigits).replace(/0+$/, "");
  return clipped.length > 0 ? `${whole}.${clipped}` : (whole ?? "0");
}

/**
 * Formats a token amount consistently for UI display.
 * Regional IDR-pegged tokens (IDRX) always render with 0 fraction digits;
 * USD-pegged stablecoins default to 2 fraction digits unless overridden.
 */
export function formatCurrencyDisplay(
  units: bigint | string,
  decimals: number,
  symbol?: string | null,
  usdMaxFractionDigits = 2
): string {
  const normalizedSymbol = symbol?.trim().toUpperCase();
  const maxDigits = normalizedSymbol === "IDRX" ? 0 : usdMaxFractionDigits;
  return formatTokenAmount(units, decimals, maxDigits);
}

export function sumMilestoneUnits(amounts: readonly (bigint | string)[]): bigint {
  let total = 0n;
  for (const amount of amounts) {
    total += toBigIntUnits(amount);
  }
  return total;
}

/**
 * Converts integer base units between two decimal precisions for same-peg assets.
 * Uses ceiling rounding by default so required payout/verification amounts never round down.
 */
export function scaleTokenUnits(
  units: bigint | string,
  fromDecimals: number,
  toDecimals: number,
  rounding: "ceil" | "floor" = "ceil"
): bigint {
  assertValidDecimals(fromDecimals);
  assertValidDecimals(toDecimals);
  const value = toBigIntUnits(units);
  if (fromDecimals === toDecimals) return value;
  if (toDecimals > fromDecimals) {
    return value * 10n ** BigInt(toDecimals - fromDecimals);
  }
  const factor = 10n ** BigInt(fromDecimals - toDecimals);
  if (rounding === "floor") {
    return value / factor;
  }
  return value === 0n ? 0n : (value + factor - 1n) / factor;
}

export interface FeeBreakdown {
  readonly baseUnits: bigint;
  readonly feeBps: number;
  readonly feeUnits: bigint;
  readonly netUnits: bigint;
  readonly grossUnits: bigint;
}

export function applyFeeBps(
  amountUnits: bigint | string,
  feeBps = 30
): FeeBreakdown {
  if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps >= 10_000) {
    throw new RangeError(`Invalid feeBps: ${feeBps}`);
  }

  const baseUnits = toBigIntUnits(amountUnits);
  const bps = BigInt(feeBps);
  const feeUnits = (baseUnits * bps) / BPS_DENOMINATOR;
  const netUnits = baseUnits - feeUnits;

  // Ceiling division ensures grossUnits - ceil(grossUnits * bps / 10_000) >= baseUnits.
  const keepBps = BPS_DENOMINATOR - bps;
  const grossUnits =
    bps === 0n
      ? baseUnits
      : (baseUnits * BPS_DENOMINATOR + (keepBps - 1n)) / keepBps;

  return {
    baseUnits,
    feeBps,
    feeUnits,
    netUnits,
    grossUnits,
  };
}
