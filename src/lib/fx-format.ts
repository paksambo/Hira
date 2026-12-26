import type { TokenConfig } from "@/config/tokens";
import { toBigIntUnits } from "./money";

export const DEFAULT_IDRX_PER_USD = 16_500;

export function convertIdrxUnitsToUsdNumber(
  units: bigint | string,
  decimals: number,
  idrxPerUsd: number
): number | null {
  if (!Number.isFinite(idrxPerUsd) || idrxPerUsd <= 0) return null;
  try {
    const raw = toBigIntUnits(units);
    if (raw < 0n) return null;
    const idrxAmount = Number(raw) / 10 ** decimals;
    if (!Number.isFinite(idrxAmount)) return null;
    return idrxAmount / idrxPerUsd;
  } catch {
    return null;
  }
}

export function formatUsdApproxFromIdrxUnits(
  units: bigint | string,
  decimals: number,
  idrxPerUsd: number
): string | null {
  const usd = convertIdrxUnitsToUsdNumber(units, decimals, idrxPerUsd);
  if (usd === null) return null;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(usd);
}

export function formatUsdApproxFromIdrxInput(
  humanAmount: string,
  idrxPerUsd: number
): string | null {
  const cleaned = humanAmount.replace(/,/g, "").trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0 || idrxPerUsd <= 0) return null;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num / idrxPerUsd);
}

export function formatQuotedExchangeRate(
  fromToken: Pick<TokenConfig, "symbol" | "decimals" | "peggedCurrency">,
  fromAmountUnits: string,
  toToken: Pick<TokenConfig, "symbol" | "decimals" | "peggedCurrency">,
  toAmountUnits: string
): string | null {
  if (fromToken.peggedCurrency === toToken.peggedCurrency) return null;
  try {
    const fromVal = Number(BigInt(fromAmountUnits)) / 10 ** fromToken.decimals;
    const toVal = Number(BigInt(toAmountUnits)) / 10 ** toToken.decimals;
    if (
      !Number.isFinite(fromVal) ||
      !Number.isFinite(toVal) ||
      fromVal <= 0 ||
      toVal <= 0
    ) {
      return null;
    }

    if (
      fromToken.peggedCurrency === "USD" &&
      toToken.peggedCurrency === "IDR"
    ) {
      const idrPerUsd = Math.round(toVal / fromVal);
      return `1 ${fromToken.symbol} ≈ ${idrPerUsd.toLocaleString("en-US")} ${toToken.symbol}`;
    }

    const idrPerUsd = Math.round(fromVal / toVal);
    return `1 ${toToken.symbol} ≈ ${idrPerUsd.toLocaleString("en-US")} ${fromToken.symbol}`;
  } catch {
    return null;
  }
}
