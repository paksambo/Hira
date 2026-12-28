import { describe, expect, it } from "vitest";
import {
  DEFAULT_IDRX_PER_USD,
  formatQuotedExchangeRate,
  formatUsdApproxFromIdrxInput,
  formatUsdApproxFromIdrxUnits,
} from "@/lib/fx-format";
import { formatCurrencyDisplay, scaleTokenUnits } from "@/lib/money";
import { onboardingSchema } from "@/lib/onboarding-schema";
import {
  resolveOpportunityDecimals,
  splitTwoMilestones,
} from "@/lib/opportunity-format";
import {
  formatFeePercentage,
  formatJobTypeLabel,
  formatRouteFeeText,
  getAttemptStatusMeta,
  getInvoiceStatusMeta,
  getMilestoneStatusMeta,
  getOpportunityEntityStatusMeta,
  pluralize,
} from "@/lib/status";
import { formatWalletError } from "@/lib/wallet-errors";

describe("status formatting helpers", () => {
  it("formats invoice, milestone, attempt, and opportunity status labels consistently", () => {
    expect(getInvoiceStatusMeta("COMPLETED")).toEqual({
      label: "Completed",
      tone: "paid",
    });
    expect(getInvoiceStatusMeta("AWAITING_PAYMENT")).toEqual({
      label: "Awaiting payment",
      tone: "pending",
    });
    expect(getMilestoneStatusMeta("LOCKED")).toEqual({
      label: "Locked",
      tone: "locked",
    });
    expect(getAttemptStatusMeta("BRIDGING")).toEqual({
      label: "Bridging",
      tone: "pending",
    });
    expect(getOpportunityEntityStatusMeta("WINNER_SELECTED")).toEqual({
      label: "Winner selected",
      tone: "paid",
    });
  });

  it("formats fee percentage and route copy for 0% direct and 0.3% swap/bridge", () => {
    expect(formatFeePercentage(0)).toBe("0%");
    expect(formatFeePercentage(30)).toBe("0.3%");
    expect(formatFeePercentage(125)).toBe("1.25%");
    expect(formatRouteFeeText(0, "direct")).toBe("Direct (0% fee)");
    expect(formatRouteFeeText(30, "across")).toBe("across (0.3% fee)");
  });

  it("formats job type labels and pluralization cleanly", () => {
    expect(formatJobTypeLabel("BOUNTY")).toBe("Bounty");
    expect(formatJobTypeLabel("CONTRACT")).toBe("Contract");
    expect(formatJobTypeLabel("REMOTE")).toBe("Remote");
    expect(pluralize(1, "listing")).toBe("1 listing");
    expect(pluralize(3, "listing")).toBe("3 listings");
  });
});

describe("fx-format pure helpers", () => {
  it("formats IDRX units and user inputs into approximate USD strings", () => {
    // 16,500,000 IDRX (2 decimals = 1,650,000,000 units) at 16,500 IDRX/USD = $1,000.00
    expect(
      formatUsdApproxFromIdrxUnits(1_650_000_000n, 2, 16_500)
    ).toBe("$1,000.00");
    expect(formatUsdApproxFromIdrxUnits(0n, 2, DEFAULT_IDRX_PER_USD)).toBe(
      "$0.00"
    );
    expect(formatUsdApproxFromIdrxUnits(100n, 2, 0)).toBeNull();
    expect(formatUsdApproxFromIdrxInput("165000", 16_500)).toBe("$10.00");
    expect(formatUsdApproxFromIdrxInput("not-a-number", 16_500)).toBeNull();
  });

  it("formats quoted cross-asset exchange rates", () => {
    const rate = formatQuotedExchangeRate(
      { symbol: "USDC", decimals: 6, peggedCurrency: "USD" },
      "100000000", // 100 USDC
      { symbol: "IDRX", decimals: 2, peggedCurrency: "IDR" },
      "165000000" // 1,650,000 IDRX
    );
    expect(rate).toBe("1 USDC ≈ 16,500 IDRX");
    expect(
      formatQuotedExchangeRate(
        { symbol: "USDC", decimals: 6, peggedCurrency: "USD" },
        "100000000",
        { symbol: "USDT", decimals: 6, peggedCurrency: "USD" },
        "100000000"
      )
    ).toBeNull();
  });
});

describe("onboardingSchema validation", () => {
  it("accepts valid Talent and Company payloads and normalizes empty optional strings", () => {
    const talent = onboardingSchema.safeParse({
      defaultMode: "TALENT",
      displayName: "Dina Wijaya",
      email: "dina@example.com",
      telegramHandle: "@dinawijaya",
      defaultPayoutChainId: 8453,
      defaultPayoutToken: "IDRX",
    });
    expect(talent.success).toBe(true);

    const company = onboardingSchema.safeParse({
      defaultMode: "COMPANY",
      displayName: "Acme Labs",
      email: "",
      telegramHandle: "",
      defaultPayoutChainId: null,
      defaultPayoutToken: null,
    });
    expect(company.success).toBe(true);
  });

  it("rejects invalid display names, emails, telegram handles, and unsupported payout pairs", () => {
    const invalid = onboardingSchema.safeParse({
      defaultMode: "TALENT",
      displayName: "A",
      email: "not-an-email",
      telegramHandle: "bad handle!",
      defaultPayoutChainId: 1,
      defaultPayoutToken: "IDRX", // IDRX is not on Ethereum Mainnet (1)
    });
    expect(invalid.success).toBe(false);
    if (!invalid.success) {
      const errors = invalid.error.flatten().fieldErrors;
      expect(errors.displayName).toBeDefined();
      expect(errors.email).toBeDefined();
      expect(errors.telegramHandle).toBeDefined();
      expect(errors.defaultPayoutToken).toBeDefined();
    }
  });
});

describe("opportunity-format & splitTwoMilestones", () => {
  it("splits IDRX (2 decimals) accurately without 10,000x drift", () => {
    // 10,000,000 IDRX with 2 decimals = 1,000,000,000 base units
    const milestones = splitTwoMilestones("1000000000", 2);
    expect(milestones).toHaveLength(2);
    expect(milestones[0]?.amount).toBe("5000000");
    expect(milestones[1]?.amount).toBe("5000000");
  });

  it("preserves exact sum on odd base units for USDC (6 decimals) and DAI (18 decimals)", () => {
    const usdc = splitTwoMilestones("1000001", 6);
    expect(usdc[0]?.amount).toBe("0.5");
    expect(usdc[1]?.amount).toBe("0.500001");

    const dai = splitTwoMilestones("100000000000000000", 18); // 0.1 DAI
    expect(dai[0]?.amount).toBe("0.05");
    expect(dai[1]?.amount).toBe("0.05");
  });

  it("resolves decimals from explicit metadata or token lookup", () => {
    expect(
      resolveOpportunityDecimals({
        budgetChainId: 8453,
        budgetTokenSymbol: "IDRX",
      })
    ).toBe(2);
    expect(
      resolveOpportunityDecimals({
        budgetChainId: 8453,
        budgetTokenSymbol: "DAI",
      })
    ).toBe(18);
    expect(resolveOpportunityDecimals({ budgetDecimals: 6 })).toBe(6);
  });
});

describe("money currency formatting & scaling", () => {
  it("always formats IDRX with 0 decimals and USD tokens with 2 decimals by default", () => {
    expect(formatCurrencyDisplay("150000050", 2, "IDRX")).toBe("1500000");
    expect(formatCurrencyDisplay("1500500000", 6, "USDC")).toBe("1500.5");
    expect(scaleTokenUnits(2_500_000_000_000_000_000n, 18, 6, "floor")).toBe(
      2_500_000n
    );
  });
});

describe("wallet-errors formatWalletError", () => {
  it("maps user rejections, insufficient balance, and network switch rejections to clear messages", () => {
    expect(
      formatWalletError(
        new Error("UserRejectedRequestError: User rejected the request."),
        "approve"
      )
    ).toMatch(/token approval was cancelled/i);

    expect(
      formatWalletError(
        new Error("insufficient funds for intrinsic transaction cost"),
        "pay"
      )
    ).toMatch(/enough native gas/i);

    expect(
      formatWalletError(
        new Error("ERC20: transfer amount exceeds balance"),
        "pay"
      )
    ).toMatch(/does not hold enough/i);

    expect(
      formatWalletError(
        new Error("Request timed out after 30000ms"),
        "pay"
      )
    ).toMatch(/temporarily slow or unreachable/i);
  });
});
