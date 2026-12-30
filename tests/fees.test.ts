import { describe, expect, it } from "vitest";
import {
  calculateGrossSourceUnits,
  calculatePaymentFee,
  extractIntegratorFeeBpsFromFeeCosts,
  formatFeePercentage,
  HIRA_PLATFORM_FEE_BPS,
  HIRA_PLATFORM_FEE_RATE,
  isAllowedPlatformFeeBps,
  isDirectSameAssetTransfer,
  reconcileSettlementFee,
  resolvePlatformFeeBps,
} from "@/lib/fees";

const ARB_USDT = "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9";
const BASE_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";

describe("Unified payment fee calculation (Quote / Settlement / DB)", () => {
  it("derives fee rate from integer basis points without float drift", () => {
    expect(HIRA_PLATFORM_FEE_BPS).toBe(30);
    expect(HIRA_PLATFORM_FEE_RATE).toBe(0.003);
    expect(isAllowedPlatformFeeBps(0)).toBe(true);
    expect(isAllowedPlatformFeeBps(30)).toBe(true);
    expect(isAllowedPlatformFeeBps(15)).toBe(false);
    expect(isAllowedPlatformFeeBps(-1)).toBe(false);
    expect(formatFeePercentage(0)).toBe("0%");
    expect(formatFeePercentage(30)).toBe("0.3%");
    expect(formatFeePercentage(25)).toBe("0.25%");
  });

  it("forces 0 bps on direct same-chain same-token transfers regardless of quotedFeeBps", () => {
    expect(
      isDirectSameAssetTransfer({
        sourceChainId: 8453,
        sourceTokenAddress: BASE_USDC.toUpperCase(),
        targetChainId: 8453,
        targetTokenAddress: BASE_USDC.toLowerCase(),
      })
    ).toBe(true);

    const summary = calculatePaymentFee({
      sourceChainId: 8453,
      sourceTokenAddress: BASE_USDC,
      targetChainId: 8453,
      targetTokenAddress: BASE_USDC,
      sourceAmountUnits: "500000000",
      quotedFeeBps: 30,
    });

    expect(summary).toEqual({
      isDirectTransfer: true,
      feeBps: 0,
      feeRate: 0,
      feePercentageLabel: "0%",
      sourceAmountUnits: "500000000",
      feeUnits: "0",
      netSourceAmountUnits: "500000000",
    });
  });

  it("computes identical 0.3% fee breakdown across quote, DB, and settlement for swaps/bridges", () => {
    const gross = calculateGrossSourceUnits("500000000", HIRA_PLATFORM_FEE_BPS);
    expect(gross).toBe(501_504_514n);

    const quoteFee = calculatePaymentFee({
      sourceChainId: 42161,
      sourceTokenAddress: ARB_USDT,
      targetChainId: 8453,
      targetTokenAddress: BASE_USDC,
      sourceAmountUnits: gross,
      integratorFeeActive: true,
    });

    const dbFee = calculatePaymentFee({
      sourceChainId: 42161,
      sourceTokenAddress: ARB_USDT,
      targetChainId: 8453,
      targetTokenAddress: BASE_USDC,
      sourceAmountUnits: gross.toString(),
      quotedFeeBps: quoteFee.feeBps,
    });

    const settledFee = reconcileSettlementFee({
      sourceChainId: 42161,
      sourceTokenAddress: ARB_USDT,
      targetChainId: 8453,
      targetTokenAddress: BASE_USDC,
      recordedSourceAmountUnits: gross.toString(),
      recordedPlatformFeeBps: dbFee.feeBps,
      settledSourceAmountUnits: gross.toString(),
    });

    expect(quoteFee).toEqual(dbFee);
    expect(settledFee).toEqual(quoteFee);
    expect(settledFee.feeBps).toBe(30);
    expect(settledFee.feeUnits).toBe("1504513");
    expect(settledFee.netSourceAmountUnits).toBe("500000001");
  });

  it("preserves 0 bps when LI.FI integrator fee fallback is active or feeCosts reports 0", () => {
    expect(
      resolvePlatformFeeBps({
        sourceChainId: 42161,
        sourceTokenAddress: ARB_USDT,
        targetChainId: 8453,
        targetTokenAddress: BASE_USDC,
        integratorFeeActive: false,
      })
    ).toBe(0);

    expect(
      extractIntegratorFeeBpsFromFeeCosts([
        { name: "Protocol fee", percentage: "0.001", amount: "100" },
        { name: "LI.FI Integrator Fee", percentage: "0.003", amount: "1500000" },
      ])
    ).toBe(30);

    expect(
      extractIntegratorFeeBpsFromFeeCosts([
        { name: "Hira integrator fee", percentage: "0", amount: "0" },
      ])
    ).toBe(0);

    // Reconciling a direct transfer that had a stale 30 bps in DB corrects it to 0
    const reconciledDirect = reconcileSettlementFee({
      sourceChainId: 8453,
      sourceTokenAddress: BASE_USDC,
      targetChainId: 8453,
      targetTokenAddress: BASE_USDC,
      recordedSourceAmountUnits: "200000000",
      recordedPlatformFeeBps: 30,
    });
    expect(reconciledDirect.feeBps).toBe(0);
    expect(reconciledDirect.feeUnits).toBe("0");
  });
});
