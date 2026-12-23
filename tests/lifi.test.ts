import type { LiFiStep, StatusResponse } from "@lifi/sdk";
import { describe, expect, it, vi } from "vitest";
import { getHiraQuote, getTransferStatus } from "@/lib/lifi";

const SENDER = "0x1111111111111111111111111111111111111111";
const RECIPIENT = "0x2222222222222222222222222222222222222222";
const ARB_USDT = "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9";
const BASE_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const BASE_DAI = "0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb";
const BASE_IDRX = "0x18Bc5bcC660cf2B9cE3cd51a404aFe1a0cBD3C22";

function makeMockStep(overrides: {
  tool?: string;
  fromAmount?: string;
  fromAmountUSD?: string;
  toAmount?: string;
  toAmountMin?: string;
  toAmountUSD?: string;
}): LiFiStep {
  return {
    id: "step-1",
    type: "lifi",
    tool: overrides.tool ?? "stargateV2",
    toolDetails: { key: "stargateV2", name: "Stargate V2", logoURI: "" },
    action: {
      fromChainId: 42161,
      fromAmount: overrides.fromAmount ?? "502000000",
      fromToken: { address: ARB_USDT, chainId: 42161, symbol: "USDT", decimals: 6, name: "Tether USD", priceUSD: "1.00" },
      fromAddress: SENDER,
      toChainId: 8453,
      toToken: { address: BASE_USDC, chainId: 8453, symbol: "USDC", decimals: 6, name: "USD Coin", priceUSD: "1.00" },
      toAddress: RECIPIENT,
      slippage: 0.005,
    },
    estimate: {
      tool: overrides.tool ?? "stargateV2",
      fromAmount: overrides.fromAmount ?? "502000000",
      fromAmountUSD: overrides.fromAmountUSD ?? "502.00",
      toAmount: overrides.toAmount ?? "500000000",
      toAmountMin: overrides.toAmountMin ?? "500000000",
      toAmountUSD: overrides.toAmountUSD ?? "500.00",
      approvalAddress: "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE",
      executionDuration: 35,
      feeCosts: [],
      gasCosts: [],
    },
    transactionRequest: {
      to: "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE",
      data: "0xdeadbeef",
      value: "0",
      chainId: 42161,
    },
    includedSteps: [],
  };
}

describe("LI.FI wrapper & liquidity gate (T-08)", () => {
  it("quotes cross-chain exact-output with 0.3% fee, 0.5% USD slippage, and 45s expiry", async () => {
    const getQuote = vi.fn(async () => makeMockStep({}));
    const result = await getHiraQuote(
      {
        fromChainId: 42161,
        fromTokenAddress: ARB_USDT,
        fromAddress: SENDER,
        toChainId: 8453,
        toTokenAddress: BASE_USDC,
        toAddress: RECIPIENT,
        toAmountUnits: "500000000",
      },
      { getQuote, now: () => 1_700_000_000_000 }
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.routeKind).toBe("CROSS_CHAIN");
      expect(result.quoteMode).toBe("EXACT_OUTPUT");
      expect(result.platformFeeBps).toBe(30);
      expect(result.slippage).toBe(0.005);
      expect(result.minAmountOutUnits).toBe("500000000");
      expect(result.expiresAt).toBe(new Date(1_700_000_045_000).toISOString());
    }
    expect(getQuote).toHaveBeenCalledWith(
      expect.objectContaining({
        fee: 0.003,
        slippage: 0.005,
        toAmount: "500000000",
      })
    );
  });

  it("quotes same-chain swap and applies 1.0% slippage cap for USD <-> IDR", async () => {
    const getQuote = vi.fn(async () =>
      makeMockStep({
        tool: "1inch",
        fromAmount: "100300000",
        fromAmountUSD: "100.30",
        toAmount: "160000000",
        toAmountMin: "158400000",
        toAmountUSD: "99.80",
      })
    );

    const result = await getHiraQuote(
      {
        fromChainId: 8453,
        fromTokenAddress: BASE_USDC,
        fromAddress: SENDER,
        toChainId: 8453,
        toTokenAddress: BASE_IDRX,
        toAddress: RECIPIENT,
        fromAmountUnits: "100300000",
      },
      { getQuote }
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.routeKind).toBe("SAME_CHAIN");
      expect(result.quoteMode).toBe("EXACT_INPUT");
      expect(result.slippage).toBe(0.01);
    }
  });

  it("falls back from toAmount to grossed-up fromAmount across 6 <-> 18 decimals", async () => {
    const getQuote = vi
      .fn()
      .mockRejectedValueOnce(new Error("toAmount unsupported for bridge"))
      .mockResolvedValueOnce(
        makeMockStep({
          fromAmount: "501504514000000000000",
          fromAmountUSD: "501.50",
          toAmount: "500000000",
          toAmountMin: "500000000",
          toAmountUSD: "500.00",
        })
      );

    const result = await getHiraQuote(
      {
        fromChainId: 8453,
        fromTokenAddress: BASE_DAI,
        fromAddress: SENDER,
        toChainId: 8453,
        toTokenAddress: BASE_USDC,
        toAddress: RECIPIENT,
        toAmountUnits: "500000000",
      },
      { getQuote }
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.quoteMode).toBe("EXACT_INPUT_FALLBACK");
    }
    expect(getQuote).toHaveBeenCalledTimes(2);
    expect(getQuote.mock.calls[1]?.[0]).toMatchObject({
      fromAmount: "501504514000000000000",
    });
  });

  it("blocks routes with price impact > 2% (HIGH_PRICE_IMPACT)", async () => {
    const getQuote = vi.fn(async () =>
      makeMockStep({
        fromAmount: "500000000",
        fromAmountUSD: "500.00",
        toAmount: "485000000",
        toAmountMin: "482000000",
        toAmountUSD: "485.00", // 3.0% impact
      })
    );

    const result = await getHiraQuote(
      {
        fromChainId: 42161,
        fromTokenAddress: ARB_USDT,
        fromAddress: SENDER,
        toChainId: 8453,
        toTokenAddress: BASE_USDC,
        toAddress: RECIPIENT,
        fromAmountUnits: "500000000",
      },
      { getQuote }
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("HIGH_PRICE_IMPACT");
      expect(result.priceImpactPct).toBeCloseTo(3, 2);
    }
  });

  it("returns NO_ROUTE when LI.FI has no route available", async () => {
    const getQuote = vi.fn(async () => {
      throw new Error("No available quotes for the requested transfer");
    });

    const result = await getHiraQuote(
      {
        fromChainId: 42161,
        fromTokenAddress: ARB_USDT,
        fromAddress: SENDER,
        toChainId: 8453,
        toTokenAddress: BASE_USDC,
        toAddress: RECIPIENT,
        toAmountUnits: "500000000",
      },
      { getQuote }
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("NO_ROUTE");
    }
  });

  it("normalizes LI.FI status polling states", async () => {
    const doneResponse = {
      status: "DONE",
      substatus: "COMPLETED",
      tool: "stargateV2",
      sending: { txHash: "0xsrc", chainId: 42161, txLink: "" },
      receiving: { txHash: "0xdest", chainId: 8453, txLink: "" },
      lifiExplorerLink: "https://scan.li.fi/tx/0xsrc",
    } as unknown as StatusResponse;

    const done = await getTransferStatus(
      { txHash: "0xsrc", fromChainId: 42161, toChainId: 8453, tool: "stargateV2" },
      { getStatus: async () => doneResponse }
    );
    expect(done.status).toBe("COMPLETED");
    expect(done.destTxHash).toBe("0xdest");

    const refunded = await getTransferStatus(
      { txHash: "0xsrc", fromChainId: 42161, toChainId: 8453 },
      {
        getStatus: async () =>
          ({
            status: "DONE",
            substatus: "REFUNDED",
            tool: "across",
            sending: { txHash: "0xsrc", chainId: 42161, txLink: "" },
            receiving: { chainId: 8453 },
          }) as unknown as StatusResponse,
      }
    );
    expect(refunded.status).toBe("REFUNDED");

    const pending = await getTransferStatus(
      { txHash: "0xsrc", fromChainId: 42161, toChainId: 8453 },
      {
        getStatus: async () =>
          ({
            status: "PENDING",
            substatus: "WAIT_DESTINATION_TRANSACTION",
            tool: "across",
            sending: { txHash: "0xsrc", chainId: 42161, txLink: "" },
            receiving: { chainId: 8453 },
          }) as unknown as StatusResponse,
      }
    );
    expect(pending.status).toBe("BRIDGING");
  });
});
