import {
  encodeAbiParameters,
  encodeEventTopics,
  encodeFunctionData,
  erc20Abi,
  type Log,
} from "viem";
import { describe, expect, it } from "vitest";
import {
  verifySettlementOutcome,
  verifySourceTransactionOnChain,
  type VerificationClient,
} from "@/lib/payment-verification";

const SENDER = "0x1111111111111111111111111111111111111111";
const RECIPIENT = "0x2222222222222222222222222222222222222222";
const ATTACKER = "0x9999999999999999999999999999999999999999";
const LIFI_ROUTER = "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE";
const ARB_USDT = "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9";
const BASE_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const SRC_TX = `0x${"a".repeat(64)}` as `0x${string}`;
const DEST_TX = `0x${"b".repeat(64)}` as `0x${string}`;

function makeTransferLog(
  tokenAddress: string,
  from: `0x${string}`,
  to: `0x${string}`,
  value: bigint
): Log {
  const topics = encodeEventTopics({
    abi: erc20Abi,
    eventName: "Transfer",
    args: { from, to },
  });
  const data = encodeAbiParameters([{ type: "uint256" }], [value]);
  return {
    address: tokenAddress as `0x${string}`,
    blockHash: `0x${"1".repeat(64)}`,
    blockNumber: 100n,
    data,
    logIndex: 0,
    removed: false,
    topics: topics as [`0x${string}`, ...`0x${string}`[]],
    transactionHash: SRC_TX,
    transactionIndex: 0,
  };
}

describe("On-chain payment & settlement verification (P0 ON-01 & OFF-01)", () => {
  it("rejects non-existent source transactions on-chain (OFF-01)", async () => {
    const notFoundErr = Object.assign(
      new Error("Transaction receipt could not be found."),
      { name: "TransactionReceiptNotFoundError" }
    );
    const txNotFoundErr = Object.assign(
      new Error("Transaction could not be found."),
      { name: "TransactionNotFoundError" }
    );

    const client: VerificationClient = {
      getTransactionReceipt: async () => {
        throw notFoundErr;
      },
      getTransaction: async () => {
        throw txNotFoundErr;
      },
    };

    const res = await verifySourceTransactionOnChain(
      {
        sourceChainId: 42161,
        sourceTxHash: SRC_TX,
        expectedSenderAddress: SENDER,
        sourceTokenAddress: ARB_USDT,
        expectedSourceAmountUnits: 201_000_000n,
      },
      { getClient: () => client }
    );

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe("TX_NOT_FOUND");
      expect(res.status).toBe(422);
    }
  });

  it("rejects reverted, historical, wrong-sender, or under-funded source transactions", async () => {
    const invoiceCreatedAt = new Date("2026-12-23T12:00:00.000Z");

    const revertedRes = await verifySourceTransactionOnChain(
      {
        sourceChainId: 42161,
        sourceTxHash: SRC_TX,
        expectedSenderAddress: SENDER,
        sourceTokenAddress: ARB_USDT,
        expectedSourceAmountUnits: 201_000_000n,
      },
      {
        getClient: () => ({
          getTransactionReceipt: async () => ({
            status: "reverted",
            from: SENDER,
            to: LIFI_ROUTER,
            logs: [],
          }),
        }),
      }
    );
    expect(revertedRes).toMatchObject({ ok: false, code: "TX_REVERTED" });

    const oldBlockTs = BigInt(
      Math.floor((invoiceCreatedAt.getTime() - 3_600_000) / 1000)
    );
    const oldRes = await verifySourceTransactionOnChain(
      {
        sourceChainId: 42161,
        sourceTxHash: SRC_TX,
        expectedSenderAddress: SENDER,
        sourceTokenAddress: ARB_USDT,
        expectedSourceAmountUnits: 201_000_000n,
        invoiceCreatedAt,
      },
      {
        getClient: () => ({
          getTransactionReceipt: async () => ({
            status: "success",
            from: SENDER,
            to: LIFI_ROUTER,
            blockNumber: 50n,
            logs: [makeTransferLog(ARB_USDT, SENDER, LIFI_ROUTER, 201_000_000n)],
          }),
          getBlock: async () => ({ timestamp: oldBlockTs }),
        }),
      }
    );
    expect(oldRes).toMatchObject({ ok: false, code: "TX_TOO_OLD" });

    const wrongAmountRes = await verifySourceTransactionOnChain(
      {
        sourceChainId: 42161,
        sourceTxHash: SRC_TX,
        expectedSenderAddress: SENDER,
        sourceTokenAddress: ARB_USDT,
        expectedSourceAmountUnits: 201_000_000n,
      },
      {
        getClient: () => ({
          getTransactionReceipt: async () => ({
            status: "success",
            from: SENDER,
            to: LIFI_ROUTER,
            logs: [makeTransferLog(ARB_USDT, SENDER, LIFI_ROUTER, 1_000_000n)],
          }),
        }),
      }
    );
    expect(wrongAmountRes).toMatchObject({
      ok: false,
      code: "SOURCE_TRANSFER_MISMATCH",
    });
  });

  it("blocks settlement when LI.FI receiving recipient, token, chain, or amount mismatches (ON-01)", async () => {
    const validClient: VerificationClient = {
      getTransactionReceipt: async () => ({
        status: "success",
        from: LIFI_ROUTER,
        to: BASE_USDC,
        logs: [makeTransferLog(BASE_USDC, LIFI_ROUTER, RECIPIENT, 200_000_000n)],
      }),
    };

    const wrongRecipient = await verifySettlementOutcome(
      {
        attempt: {
          senderAddress: SENDER,
          sourceChainId: 42161,
          sourceTokenAddress: ARB_USDT,
          sourceTxHash: SRC_TX,
        },
        milestone: { amountUnits: "200000000" },
        invoice: {
          recipientAddress: RECIPIENT,
          targetChainId: 8453,
          targetTokenAddress: BASE_USDC,
        },
        lifiStatus: {
          status: "COMPLETED",
          destTxHash: DEST_TX,
          receiving: {
            chainId: 8453,
            txHash: DEST_TX,
            tokenAddress: BASE_USDC,
            amount: "200000000",
            address: ATTACKER,
          },
        },
      },
      { getClient: () => validClient }
    );
    expect(wrongRecipient).toMatchObject({
      ok: false,
      retryable: false,
      code: "RECIPIENT_MISMATCH",
    });

    const underpaid = await verifySettlementOutcome(
      {
        attempt: {
          senderAddress: SENDER,
          sourceChainId: 42161,
          sourceTokenAddress: ARB_USDT,
          sourceTxHash: SRC_TX,
        },
        milestone: { amountUnits: "200000000" },
        invoice: {
          recipientAddress: RECIPIENT,
          targetChainId: 8453,
          targetTokenAddress: BASE_USDC,
        },
        lifiStatus: {
          status: "COMPLETED",
          destTxHash: DEST_TX,
          receiving: {
            chainId: 8453,
            txHash: DEST_TX,
            tokenAddress: BASE_USDC,
            amount: "10000",
            address: RECIPIENT,
          },
        },
      },
      { getClient: () => validClient }
    );
    expect(underpaid).toMatchObject({
      ok: false,
      retryable: false,
      code: "AMOUNT_MISMATCH",
    });
  });

  it("blocks settlement when destination on-chain receipt lacks ERC-20 Transfer to recipient", async () => {
    const spoofedReceiptClient: VerificationClient = {
      getTransactionReceipt: async () => ({
        status: "success",
        from: LIFI_ROUTER,
        to: BASE_USDC,
        logs: [makeTransferLog(BASE_USDC, LIFI_ROUTER, ATTACKER, 200_000_000n)],
      }),
    };

    const res = await verifySettlementOutcome(
      {
        attempt: {
          senderAddress: SENDER,
          sourceChainId: 42161,
          sourceTokenAddress: ARB_USDT,
          sourceTxHash: SRC_TX,
        },
        milestone: { amountUnits: "200000000" },
        invoice: {
          recipientAddress: RECIPIENT,
          targetChainId: 8453,
          targetTokenAddress: BASE_USDC,
        },
        lifiStatus: {
          status: "COMPLETED",
          destTxHash: DEST_TX,
          sending: {
            chainId: 42161,
            tokenAddress: ARB_USDT,
            address: SENDER,
            amount: "201000000",
          },
          receiving: {
            chainId: 8453,
            txHash: DEST_TX,
            tokenAddress: BASE_USDC,
            amount: "200000000",
            address: RECIPIENT,
          },
        },
      },
      { getClient: () => spoofedReceiptClient }
    );

    expect(res).toMatchObject({
      ok: false,
      retryable: false,
      code: "ONCHAIN_TRANSFER_MISMATCH",
    });
  });

  it("F-02 regression: rejects unverified pending mempool txs and only accepts pending direct ERC-20 transfers matching recipient & amount", async () => {
    const receiptNotFound = Object.assign(
      new Error("Transaction receipt could not be found."),
      { name: "TransactionReceiptNotFoundError" }
    );

    // Non-ERC20 / arbitrary pending tx must NOT lock PROCESSING
    const dummyPendingRes = await verifySourceTransactionOnChain(
      {
        sourceChainId: 8453,
        sourceTxHash: SRC_TX,
        expectedSenderAddress: SENDER,
        sourceTokenAddress: BASE_USDC,
        expectedSourceAmountUnits: 200_000_000n,
        expectedRecipientAddress: RECIPIENT,
      },
      {
        getClient: () => ({
          getTransactionReceipt: async () => {
            throw receiptNotFound;
          },
          getTransaction: async () => ({
            from: SENDER,
            to: LIFI_ROUTER,
            input: "0xdeadbeef",
          }),
        }),
      }
    );
    expect(dummyPendingRes).toMatchObject({
      ok: false,
      code: "TX_PENDING_CONFIRMATION",
      status: 422,
    });

    // Pending direct ERC-20 transfer to recipient for full amount is accepted
    const validTransferInput = encodeFunctionData({
      abi: erc20Abi,
      functionName: "transfer",
      args: [RECIPIENT, 200_000_000n],
    });
    const validPendingRes = await verifySourceTransactionOnChain(
      {
        sourceChainId: 8453,
        sourceTxHash: SRC_TX,
        expectedSenderAddress: SENDER,
        sourceTokenAddress: BASE_USDC,
        expectedSourceAmountUnits: 200_000_000n,
        expectedRecipientAddress: RECIPIENT,
      },
      {
        getClient: () => ({
          getTransactionReceipt: async () => {
            throw receiptNotFound;
          },
          getTransaction: async () => ({
            from: SENDER,
            to: BASE_USDC,
            input: validTransferInput,
          }),
        }),
      }
    );
    expect(validPendingRes).toEqual({ ok: true, confirmedOnChain: false });
  });

  it("F-02 Bagian 2 regression: rejects same-tx round-trip flash-transfer loops with zero net outflow", async () => {
    const helperContract = "0x4444444444444444444444444444444444444444" as `0x${string}`;
    const roundTripClient = {
      getTransactionReceipt: async () => ({
        status: "success" as const,
        from: SENDER,
        to: helperContract,
        blockNumber: 100n,
        logs: [
          makeTransferLog(BASE_USDC, SENDER, helperContract, 200_000_000n),
          makeTransferLog(BASE_USDC, helperContract, SENDER, 200_000_000n),
        ],
      }),
      getBlock: async () => ({
        timestamp: BigInt(Math.floor(Date.now() / 1000)),
      }),
    };

    const res = await verifySourceTransactionOnChain(
      {
        sourceChainId: 8453,
        sourceTxHash: SRC_TX,
        expectedSenderAddress: SENDER,
        sourceTokenAddress: BASE_USDC,
        expectedSourceAmountUnits: 200_000_000n,
        expectedRecipientAddress: RECIPIENT,
      },
      { getClient: () => roundTripClient }
    );

    expect(res).toMatchObject({
      ok: false,
      code: "SOURCE_TRANSFER_MISMATCH",
      status: 422,
    });
  });
});
