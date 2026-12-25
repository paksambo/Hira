import { createConfig, getToken as sdkGetToken } from "@lifi/sdk";
import { getTokenBySymbol, type TokenConfig } from "@/config/tokens";
import { toBigIntUnits } from "./money";

export const DEFAULT_IDRX_PER_USD = 16_500;
const MIN_SANE_IDRX_PER_USD = 5_000;
const MAX_SANE_IDRX_PER_USD = 50_000;
const RATE_CACHE_TTL_MS = 5 * 60 * 1000;

export interface LiveIdrxRate {
  readonly idrxPerUsd: number;
  readonly usdPerIdrx: number;
  readonly source: "lifi" | "fallback";
  readonly updatedAt: string;
}

let cachedRate: { value: LiveIdrxRate; expiresAtMs: number } | null = null;
let lifiRateConfigInitialized = false;

function ensureLifiRateConfig() {
  if (lifiRateConfigInitialized) return;
  createConfig({
    integrator: process.env.LIFI_INTEGRATOR_ID?.trim() || "hira-workspace",
  });
  lifiRateConfigInitialized = true;
}

export async function getLiveIdrxRate(deps?: {
  readonly getToken?: (
    chainId: number,
    tokenAddress: string
  ) => Promise<{ priceUSD?: string }>;
  readonly now?: () => number;
  readonly bypassCache?: boolean;
}): Promise<LiveIdrxRate> {
  const nowMs = (deps?.now ?? Date.now)();
  if (!deps?.bypassCache && cachedRate && cachedRate.expiresAtMs > nowMs) {
    return cachedRate.value;
  }

  const baseIdrx = getTokenBySymbol(8453, "IDRX");
  const fetcher = deps?.getToken ?? sdkGetToken;

  if (baseIdrx) {
    try {
      if (!deps?.getToken) {
        ensureLifiRateConfig();
      }
      const tokenInfo = await fetcher(8453, baseIdrx.address);
      const priceUsd = Number(tokenInfo.priceUSD ?? "");
      if (Number.isFinite(priceUsd) && priceUsd > 0) {
        const computed = 1 / priceUsd;
        if (
          computed >= MIN_SANE_IDRX_PER_USD &&
          computed <= MAX_SANE_IDRX_PER_USD
        ) {
          const live: LiveIdrxRate = {
            idrxPerUsd: Math.round(computed),
            usdPerIdrx: priceUsd,
            source: "lifi",
            updatedAt: new Date(nowMs).toISOString(),
          };
          if (!deps?.getToken) {
            cachedRate = { value: live, expiresAtMs: nowMs + RATE_CACHE_TTL_MS };
          }
          return live;
        }
      }
    } catch {
      // Fall back to default reference rate cleanly.
    }
  }

  const fallback: LiveIdrxRate = {
    idrxPerUsd: DEFAULT_IDRX_PER_USD,
    usdPerIdrx: 1 / DEFAULT_IDRX_PER_USD,
    source: "fallback",
    updatedAt: new Date(nowMs).toISOString(),
  };
  if (!deps?.getToken) {
    cachedRate = { value: fallback, expiresAtMs: nowMs + 60_000 };
  }
  return fallback;
}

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
    if (!Number.isFinite(fromVal) || !Number.isFinite(toVal) || fromVal <= 0 || toVal <= 0) {
      return null;
    }

    if (fromToken.peggedCurrency === "USD" && toToken.peggedCurrency === "IDR") {
      const idrPerUsd = Math.round(toVal / fromVal);
      return `1 ${fromToken.symbol} ≈ ${idrPerUsd.toLocaleString("en-US")} ${toToken.symbol}`;
    }

    const idrPerUsd = Math.round(fromVal / toVal);
    return `1 ${toToken.symbol} ≈ ${idrPerUsd.toLocaleString("en-US")} ${fromToken.symbol}`;
  } catch {
    return null;
  }
}
