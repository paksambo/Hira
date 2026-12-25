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

  it("normalizes LI.FI status polling states and extracts endpoint details", async () => {
    const doneResponse = {
      status: "DONE",
      substatus: "COMPLETED",
      tool: "stargateV2",
      fromAddress: SENDER,
      toAddress: RECIPIENT,
      sending: {
        txHash: "0xsrc",
        chainId: 42161,
        amount: "502000000",
        token: { address: ARB_USDT },
        txLink: "",
      },
      receiving: {
        txHash: "0xdest",
        chainId: 8453,
        amount: "500000000",
        token: { address: BASE_USDC },
        txLink: "",
      },
      lifiExplorerLink: "https://scan.li.fi/tx/0xsrc",
    } as unknown as StatusResponse;

    const done = await getTransferStatus(
      { txHash: "0xsrc", fromChainId: 42161, toChainId: 8453, tool: "stargateV2" },
      { getStatus: async () => doneResponse }
    );
    expect(done.status).toBe("COMPLETED");
    expect(done.destTxHash).toBe("0xdest");
    expect(done.sending).toMatchObject({
      chainId: 42161,
      tokenAddress: ARB_USDT,
      amount: "502000000",
      address: SENDER,
    });
    expect(done.receiving).toMatchObject({
      chainId: 8453,
      txHash: "0xdest",
      tokenAddress: BASE_USDC,
      amount: "500000000",
      address: RECIPIENT,
    });

    const notFound = await getTransferStatus(
      { txHash: "0xmissing", fromChainId: 42161, toChainId: 8453 },
      {
        getStatus: async () =>
          ({
            status: "NOT_FOUND",
            tool: "stargateV2",
            sending: { txHash: "0xmissing", chainId: 42161, txLink: "" },
            receiving: { chainId: 8453 },
          }) as unknown as StatusResponse,
      }
    );
    expect(notFound.status).toBe("NOT_FOUND");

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

  it("blocks same-peg routes > 2% unit deviation when USD metadata is empty (ON-02)", async () => {
    const getQuote = vi.fn(async () =>
      makeMockStep({
        fromAmount: "500000000",
        fromAmountUSD: "",
        toAmount: "480000000", // ~3.71% below net input after 30 bps fee
        toAmountMin: "479000000",
        toAmountUSD: "",
      })
    );

    const blocked = await getHiraQuote(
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

    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.code).toBe("HIGH_PRICE_IMPACT");
      expect(blocked.priceImpactPct).toBeGreaterThan(2);
    }

    const healthyDaiQuote = vi.fn(async () =>
      makeMockStep({
        fromAmount: "501504514000000000000", // 501.50 DAI (18 dec)
        fromAmountUSD: "",
        toAmount: "500000000", // 500 USDC (6 dec)
        toAmountMin: "500000000",
        toAmountUSD: "",
      })
    );

    const allowed = await getHiraQuote(
      {
        fromChainId: 8453,
        fromTokenAddress: BASE_DAI,
        fromAddress: SENDER,
        toChainId: 8453,
        toTokenAddress: BASE_USDC,
        toAddress: RECIPIENT,
        fromAmountUnits: "501504514000000000000",
      },
      { getQuote: healthyDaiQuote }
    );
    expect(allowed.ok).toBe(true);
  });

  it("blocks cross-peg routes when USD valuation metadata is unavailable (ON-02)", async () => {
    const getQuote = vi.fn(async () =>
      makeMockStep({
        tool: "1inch",
        fromAmount: "100300000",
        fromAmountUSD: "",
        toAmount: "160000000",
        toAmountMin: "158400000",
        toAmountUSD: "",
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

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("UNVERIFIED_PRICE_IMPACT");
    }
  });

  it("enforces minAmountOutUnits >= requestedToUnits in EXACT_INPUT_FALLBACK (ON-03)", async () => {
    const underpayingFallback = vi
      .fn()
      .mockRejectedValueOnce(new Error("toAmount unsupported"))
      .mockResolvedValueOnce(
        makeMockStep({
          fromAmount: "501504514000000000000",
          fromAmountUSD: "501.50",
          toAmount: "500000000",
          toAmountMin: "497500000",
          toAmountUSD: "500.00",
        })
      )
      .mockResolvedValueOnce(
        makeMockStep({
          fromAmount: "504024637185929648242",
          fromAmountUSD: "504.02",
          toAmount: "502500000",
          toAmountMin: "499000000", // still short of 500_000_000
          toAmountUSD: "502.50",
        })
      );

    const rejected = await getHiraQuote(
      {
        fromChainId: 8453,
        fromTokenAddress: BASE_DAI,
        fromAddress: SENDER,
        toChainId: 8453,
        toTokenAddress: BASE_USDC,
        toAddress: RECIPIENT,
        toAmountUnits: "500000000",
      },
      { getQuote: underpayingFallback }
    );

    expect(rejected.ok).toBe(false);
    if (!rejected.ok) {
      expect(rejected.code).toBe("NO_ROUTE");
    }

    const adjustedFallback = vi
      .fn()
      .mockRejectedValueOnce(new Error("toAmount unsupported"))
      .mockResolvedValueOnce(
        makeMockStep({
          fromAmount: "501504514000000000000",
          fromAmountUSD: "501.50",
          toAmount: "500000000",
          toAmountMin: "497500000",
          toAmountUSD: "500.00",
        })
      )
      .mockResolvedValueOnce(
        makeMockStep({
          fromAmount: "504024637185929648242",
          fromAmountUSD: "504.02",
          toAmount: "502512562",
          toAmountMin: "500000000",
          toAmountUSD: "502.51",
        })
      );

    const succeeded = await getHiraQuote(
      {
        fromChainId: 8453,
        fromTokenAddress: BASE_DAI,
        fromAddress: SENDER,
        toChainId: 8453,
        toTokenAddress: BASE_USDC,
        toAddress: RECIPIENT,
        toAmountUnits: "500000000",
      },
      { getQuote: adjustedFallback }
    );

    expect(succeeded.ok).toBe(true);
    if (succeeded.ok) {
      expect(succeeded.quoteMode).toBe("EXACT_INPUT_FALLBACK");
      expect(BigInt(succeeded.minAmountOutUnits)).toBeGreaterThanOrEqual(500_000_000n);
    }
  });

  it("returns direct ERC-20 transfer route for same-chain same-token without calling LI.FI", async () => {
    const getQuote = vi.fn();
    const result = await getHiraQuote(
      {
        fromChainId: 8453,
        fromTokenAddress: BASE_USDC,
        fromAddress: SENDER,
        toChainId: 8453,
        toTokenAddress: BASE_USDC,
        toAddress: RECIPIENT,
        toAmountUnits: "25000000",
      },
      { getQuote, now: () => 1_700_000_000_000 }
    );

    expect(getQuote).not.toHaveBeenCalled();
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.tool).toBe("direct");
      expect(result.routeKind).toBe("SAME_CHAIN");
      expect(result.fromAmountUnits).toBe("25000000");
      expect(result.minAmountOutUnits).toBe("25000000");
      expect(result.approvalAddress).toBe("0x0000000000000000000000000000000000000000");
      expect(result.transactionRequest?.to).toBe(BASE_USDC);
      expect(result.transactionRequest?.data).toMatch(/^0xa9059cbb/);
    }
  });

  it("retries without integrator fee when LI.FI integrator fee wallet is unconfigured", async () => {
    const getQuote = vi
      .fn()
      .mockRejectedValueOnce(
        new Error(
          'Integrator "hira-workspace" is not configured for collecting fees. Please sign up on https://portal.li.fi/'
        )
      )
      .mockResolvedValueOnce(
        makeMockStep({
          tool: "across",
          fromAmount: "500500000",
          fromAmountUSD: "500.50",
          toAmount: "500000000",
          toAmountMin: "500000000",
          toAmountUSD: "500.00",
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
        fromAmountUnits: "500500000",
      },
      { getQuote }
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.platformFeeBps).toBe(0);
    }
    expect(getQuote).toHaveBeenCalledTimes(2);
    expect(getQuote.mock.calls[1]?.[0]).not.toHaveProperty("fee");
  });

  it("supports cross-currency exact-output fallback (USDC -> IDRX) using live token pricing", async () => {
    const getQuote = vi
      .fn()
      .mockRejectedValueOnce(new Error("toAmount unsupported"))
      .mockResolvedValueOnce(
        makeMockStep({
          tool: "sushiswap",
          fromAmount: "56000000",
          fromAmountUSD: "56.00",
          toAmount: "101500000",
          toAmountMin: "100500000",
          toAmountUSD: "55.60",
        })
      );
    const getToken = vi.fn(async (_chainId: number, addr: string) => ({
      priceUSD:
        addr.toLowerCase() === BASE_IDRX.toLowerCase() ? "0.000055" : "1.00",
    }));

    const result = await getHiraQuote(
      {
        fromChainId: 8453,
        fromTokenAddress: BASE_USDC,
        fromAddress: SENDER,
        toChainId: 8453,
        toTokenAddress: BASE_IDRX,
        toAddress: RECIPIENT,
        toAmountUnits: "100000000", // 1,000,000.00 IDRX
      },
      { getQuote, getToken }
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.quoteMode).toBe("EXACT_INPUT_FALLBACK");
      expect(BigInt(result.minAmountOutUnits)).toBeGreaterThanOrEqual(100_000_000n);
    }
    expect(getToken).toHaveBeenCalledTimes(2);
  });
});
