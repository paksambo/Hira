import { describe, expect, it } from "vitest";
import {
  applyFeeBps,
  formatTokenAmount,
  parseTokenAmount,
  sumMilestoneUnits,
  toBigIntUnits,
} from "@/lib/money";

describe("BigInt money utilities (T-05)", () => {
  it("parses and formats 6-decimal amounts (USDC/USDT) without floating-point loss", () => {
    const units = parseTokenAmount("500.123456", 6);
    expect(units).toBe(500_123_456n);
    expect(formatTokenAmount(units, 6)).toBe("500.123456");
    expect(formatTokenAmount("500000000", 6)).toBe("500");
    expect(formatTokenAmount(500_123_456n, 6, 2)).toBe("500.12");
    expect(formatTokenAmount(500_100_000n, 6, 2)).toBe("500.1");
    expect(formatTokenAmount(500_123_456n, 6, 0)).toBe("500");
  });

  it("parses and formats 18-decimal amounts (DAI/BSC USDC) beyond Number.MAX_SAFE_INTEGER", () => {
    const huge = "123456789012345.123456789012345678";
    const units = parseTokenAmount(huge, 18);
    expect(units).toBe(123_456_789_012_345_123_456_789_012_345_678n);
    expect(formatTokenAmount(units, 18)).toBe(huge);
    expect(parseTokenAmount("0.000000000000000001", 18)).toBe(1n);
    expect(formatTokenAmount(1n, 18)).toBe("0.000000000000000001");
  });

  it("supports 0-decimal and 2-decimal IDRX precision", () => {
    expect(parseTokenAmount("1500000", 0)).toBe(1_500_000n);
    expect(formatTokenAmount("1500000", 0)).toBe("1500000");
    expect(() => parseTokenAmount("1500.5", 0)).toThrow();

    expect(parseTokenAmount("1500000.25", 2)).toBe(150_000_025n);
    expect(formatTokenAmount(150_000_025n, 2)).toBe("1500000.25");
  });

  it("rejects invalid, negative, scientific, or over-precise amounts", () => {
    expect(() => parseTokenAmount("", 6)).toThrow();
    expect(() => parseTokenAmount("-10", 6)).toThrow();
    expect(() => parseTokenAmount("1e6", 6)).toThrow();
    expect(() => parseTokenAmount("1.1234567", 6)).toThrow();
    expect(() => parseTokenAmount("1.0.0", 6)).toThrow();
    expect(() => toBigIntUnits("-5")).toThrow();
    expect(() => toBigIntUnits("12.34")).toThrow();
  });

  it("sums milestone units accurately across mixed bigint and string inputs", () => {
    const total = sumMilestoneUnits([
      "150000000",
      200_000_000n,
      parseTokenAmount("150.5", 6),
    ]);
    expect(total).toBe(500_500_000n);
    expect(sumMilestoneUnits([])).toBe(0n);

    const total18 = sumMilestoneUnits([
      parseTokenAmount("0.1", 18),
      parseTokenAmount("0.2", 18),
    ]);
    // Classic IEEE-754 failure 0.1 + 0.2 !== 0.30000000000000004
    expect(formatTokenAmount(total18, 18)).toBe("0.3");
  });

  it("applies 0.3% (30 bps) fee and computes safe sender-pays-fees grossUp", () => {
    const usdc = applyFeeBps(parseTokenAmount("500", 6), 30);
    expect(usdc.feeUnits).toBe(1_500_000n); // $1.50
    expect(usdc.netUnits).toBe(498_500_000n); // $498.50
    expect(usdc.grossUnits).toBe(501_504_514n);
    // Deducting 30 bps (even with ceiling fee) leaves >= 500_000_000n
    const verifyFee = (usdc.grossUnits * 30n + 9_999n) / 10_000n;
    expect(usdc.grossUnits - verifyFee >= usdc.baseUnits).toBe(true);

    const dai = applyFeeBps(parseTokenAmount("1000", 18), 30);
    expect(dai.feeUnits).toBe(3_000_000_000_000_000_000n); // 3 DAI
    expect(dai.netUnits).toBe(997_000_000_000_000_000_000n);

    const zeroFee = applyFeeBps("1000000", 0);
    expect(zeroFee.feeUnits).toBe(0n);
    expect(zeroFee.grossUnits).toBe(1_000_000n);

    expect(() => applyFeeBps("100", -1)).toThrow();
    expect(() => applyFeeBps("100", 10_000)).toThrow();
  });
});
