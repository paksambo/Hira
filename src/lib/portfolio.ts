import type { TokenConfig } from "@/config/tokens";

export interface PortfolioTokenHolding {
  readonly token: TokenConfig;
  readonly balanceUnits: bigint;
  readonly usdEquivalent6: bigint;
}

export interface PortfolioSummary {
  readonly totalUsd6: bigint;
  readonly totalIdrx2: bigint;
  readonly nonZeroCount: number;
  readonly activeChainCount: number;
  readonly holdings: readonly PortfolioTokenHolding[];
}

export function scaleUnits(
  units: bigint,
  fromDecimals: number,
  toDecimals: number
): bigint {
  if (fromDecimals === toDecimals) return units;
  if (fromDecimals > toDecimals) {
    return units / 10n ** BigInt(fromDecimals - toDecimals);
  }
  return units * 10n ** BigInt(toDecimals - fromDecimals);
}

export function summarizePortfolio(
  tokens: readonly TokenConfig[],
  rawBalances: readonly (bigint | undefined)[]
): PortfolioSummary {
  let totalUsd6 = 0n;
  let totalIdrx2 = 0n;
  let nonZeroCount = 0;
  const activeChains = new Set<number>();

  const holdings: PortfolioTokenHolding[] = tokens.map((token, idx) => {
    const balanceUnits = rawBalances[idx] ?? 0n;
    const isUsd = token.peggedCurrency === "USD";
    const usdEquivalent6 = isUsd
      ? scaleUnits(balanceUnits, token.decimals, 6)
      : 0n;

    if (balanceUnits > 0n) {
      nonZeroCount += 1;
      activeChains.add(token.chainId);
      if (isUsd) {
        totalUsd6 += usdEquivalent6;
      } else if (token.symbol === "IDRX") {
        totalIdrx2 += scaleUnits(balanceUnits, token.decimals, 2);
      }
    }

    return {
      token,
      balanceUnits,
      usdEquivalent6,
    };
  });

  holdings.sort((a, b) => {
    if (a.usdEquivalent6 !== b.usdEquivalent6) {
      return a.usdEquivalent6 > b.usdEquivalent6 ? -1 : 1;
    }
    if (a.balanceUnits !== b.balanceUnits) {
      return a.balanceUnits > b.balanceUnits ? -1 : 1;
    }
    if (a.token.chainId === 8453 && b.token.chainId !== 8453) return -1;
    if (b.token.chainId === 8453 && a.token.chainId !== 8453) return 1;
    if (a.token.chainId !== b.token.chainId) {
      return a.token.chainId - b.token.chainId;
    }
    return a.token.symbol.localeCompare(b.token.symbol);
  });

  return {
    totalUsd6,
    totalIdrx2,
    nonZeroCount,
    activeChainCount: activeChains.size,
    holdings,
  };
}
