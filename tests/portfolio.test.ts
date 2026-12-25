import { describe, expect, it } from "vitest";
import { WHITELISTED_TOKENS } from "@/config/tokens";
import { scaleUnits, summarizePortfolio } from "@/lib/portfolio";

describe("Portfolio aggregation helpers", () => {
  it("scales token units across decimals cleanly", () => {
    expect(scaleUnits(1_000_000n, 6, 6)).toBe(1_000_000n);
    expect(scaleUnits(2_500_000_000_000_000_000n, 18, 6)).toBe(2_500_000n);
    expect(scaleUnits(150_000n, 0, 2)).toBe(15_000_000n);
  });

  it("sums USD-pegged stablecoins separately from IDRX and sorts funded assets first", () => {
    const rawBalances = WHITELISTED_TOKENS.map((token) => {
      if (token.chainId === 8453 && token.symbol === "USDC") {
        return 125_500_000n; // 125.50 USDC (6 decimals)
      }
      if (token.chainId === 56 && token.symbol === "USDT") {
        return 40_000_000_000_000_000_000n; // 40.00 USDT (18 decimals on BSC)
      }
      if (token.chainId === 8453 && token.symbol === "IDRX") {
        return 500_000_00n; // 500,000 IDRX (2 decimals on Base)
      }
      return 0n;
    });

    const summary = summarizePortfolio(WHITELISTED_TOKENS, rawBalances);

    expect(summary.totalUsd6).toBe(165_500_000n);
    expect(summary.totalIdrx2).toBe(500_000_00n);
    expect(summary.nonZeroCount).toBe(3);
    expect(summary.activeChainCount).toBe(2);
    expect(summary.holdings[0]?.token.symbol).toBe("USDC");
    expect(summary.holdings[0]?.token.chainId).toBe(8453);
    expect(summary.holdings[1]?.token.symbol).toBe("USDT");
    expect(summary.holdings[1]?.token.chainId).toBe(56);
    expect(summary.holdings[2]?.token.symbol).toBe("IDRX");
  });
});
