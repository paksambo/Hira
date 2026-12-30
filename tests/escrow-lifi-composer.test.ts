import type { ContractCallsQuoteRequest, LiFiStep } from "@lifi/sdk";
import { describe, expect, it, vi } from "vitest";
import {
  ESCROW_DIRECT_FUND_TOOL,
  getEscrowFundingQuote,
} from "@/lib/escrow/lifi-composer";

const ESCROW_ID = `0x${"cd".repeat(32)}` as `0x${string}`;
const VAULT = "0x3333333333333333333333333333333333333333" as `0x${string}`;
const RECEIVER = "0x4444444444444444444444444444444444444444" as `0x${string}`;
const PAYER = "0x1111111111111111111111111111111111111111";
const BASE_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const ARB_USDC = "0xaf88d065e77c8cC2239327C5EDb3A432268e5831";
const BASE_SEPOLIA_USDC = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";

describe("Escrow LI.FI Composer funding quotes", () => {
  it("uses 0%-fee direct vault fast path for same-chain same-token funding", async () => {
    const res = await getEscrowFundingQuote({
      escrowId: ESCROW_ID,
      vaultAddress: VAULT,
      lifiReceiverAddress: RECEIVER,
      milestoneIndexes: [0],
      requiredAmountUnits: "1000000000",
      payerAddress: PAYER,
      fromAddress: PAYER,
      fromChainId: 8453,
      fromTokenAddress: BASE_USDC,
      toChainId: 8453,
      toTokenAddress: BASE_USDC,
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.routeKind).toBe("SAME_CHAIN_DIRECT");
    expect(res.tool).toBe(ESCROW_DIRECT_FUND_TOOL);
    expect(res.platformFeeBps).toBe(0);
    expect(res.approvalAddress).toBe(VAULT);
    expect(res.transactionRequest?.to).toBe(VAULT);
  });

  it("builds LI.FI Composer contractCalls targeting HiraEscrowLifiReceiver on cross-chain deposit", async () => {
    const mockComposer = vi.fn<
      (req: ContractCallsQuoteRequest) => Promise<LiFiStep>
    >(async (_req) => {
      return {
        tool: "stargateV2",
        estimate: {
          fromAmount: "1005000000",
          toAmount: "1002000000",
          toAmountMin: "1000000000",
          fromAmountUSD: "1005.00",
          toAmountUSD: "1002.00",
          approvalAddress: "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE",
          executionDuration: 60,
          feeCosts: [],
          gasCosts: [],
        },
        transactionRequest: {
          to: "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE",
          data: "0xdeadbeef",
          value: "0",
          chainId: 42161,
        },
      } as unknown as LiFiStep;
    });

    const res = await getEscrowFundingQuote(
      {
        escrowId: ESCROW_ID,
        vaultAddress: VAULT,
        lifiReceiverAddress: RECEIVER,
        milestoneIndexes: [0, 1],
        requiredAmountUnits: "1000000000",
        payerAddress: PAYER,
        fromAddress: PAYER,
        fromChainId: 42161,
        fromTokenAddress: ARB_USDC,
        toChainId: 8453,
        toTokenAddress: BASE_USDC,
      },
      { getContractCallsQuote: mockComposer }
    );

    expect(mockComposer).toHaveBeenCalledTimes(1);
    const reqArg = mockComposer.mock.calls[0]?.[0];
    expect(reqArg?.toFallbackAddress).toBe(PAYER);
    expect(reqArg?.contractCalls?.[0]?.toContractAddress).toBe(RECEIVER);

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.routeKind).toBe("CROSS_CHAIN_COMPOSER");
    expect(res.tool).toBe("stargateV2");
    expect(res.minAmountOutUnits).toBe("1000000000");
  });

  it("blocks cross-chain escrow routes with price impact > 2%", async () => {
    const mockComposer = vi.fn<
      (req: ContractCallsQuoteRequest) => Promise<LiFiStep>
    >(async () => {
      return {
        tool: "high-impact-bridge",
        estimate: {
          fromAmount: "1100000000",
          toAmount: "1000000000",
          toAmountMin: "1000000000",
          fromAmountUSD: "1100.00",
          toAmountUSD: "1000.00",
          approvalAddress: "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE",
          executionDuration: 60,
        },
      } as unknown as LiFiStep;
    });

    const res = await getEscrowFundingQuote(
      {
        escrowId: ESCROW_ID,
        vaultAddress: VAULT,
        lifiReceiverAddress: RECEIVER,
        milestoneIndexes: [0],
        requiredAmountUnits: "1000000000",
        payerAddress: PAYER,
        fromAddress: PAYER,
        fromChainId: 42161,
        fromTokenAddress: ARB_USDC,
        toChainId: 8453,
        toTokenAddress: BASE_USDC,
      },
      { getContractCallsQuote: mockComposer }
    );

    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.code).toBe("HIGH_PRICE_IMPACT");
  });

  it("explains clearly that cross-chain LI.FI routing is unsupported on Base Sepolia testnet", async () => {
    const prev = process.env.NEXT_PUBLIC_ENABLE_TESTNETS;
    process.env.NEXT_PUBLIC_ENABLE_TESTNETS = "true";
    try {
      const res = await getEscrowFundingQuote({
        escrowId: ESCROW_ID,
        vaultAddress: VAULT,
        lifiReceiverAddress: RECEIVER,
        milestoneIndexes: [0],
        requiredAmountUnits: "100000000",
        payerAddress: PAYER,
        fromAddress: PAYER,
        fromChainId: 42161,
        fromTokenAddress: ARB_USDC,
        toChainId: 84532,
        toTokenAddress: BASE_SEPOLIA_USDC,
      });

      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.code).toBe("TESTNET_CROSS_CHAIN_UNSUPPORTED");
    } finally {
      if (prev === undefined) delete process.env.NEXT_PUBLIC_ENABLE_TESTNETS;
      else process.env.NEXT_PUBLIC_ENABLE_TESTNETS = prev;
    }
  });
});
