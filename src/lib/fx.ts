import { createConfig, getToken as sdkGetToken } from "@lifi/sdk";
import { getTokenBySymbol } from "@/config/tokens";
import { DEFAULT_IDRX_PER_USD } from "./fx-format";

export {
  convertIdrxUnitsToUsdNumber,
  DEFAULT_IDRX_PER_USD,
  formatQuotedExchangeRate,
  formatUsdApproxFromIdrxInput,
  formatUsdApproxFromIdrxUnits,
} from "./fx-format";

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
