import { decodeFunctionData, erc20Abi, parseEventLogs, type Log } from "viem";
import type { SupportedChainId } from "@/config/chains";
import type { TransferStatusResult } from "./lifi";
import { getPublicClient } from "./rpc";

export const TX_HASH_REGEX = /^0x[0-9a-fA-F]{64}$/;
export const NOT_FOUND_GRACE_MS = 2 * 60 * 1000;
export const STALE_PROCESSING_TTL_MS = 15 * 60 * 1000;
const INVOICE_TIMESTAMP_SKEW_MS = 5 * 60 * 1000;

/**
 * Deterministic EIP-191 message signed by `senderAddress` to prove ownership
 * and bind a source transaction hash to a specific milestone.
 */
export function buildPaymentTrackingMessage(
  milestoneId: string,
  sourceTxHash: string
): string {
  return `Hira Payment Tracking\nMilestone: ${milestoneId}\nTransaction: ${sourceTxHash.toLowerCase()}`;
}

export interface VerificationClient {
  getTransactionReceipt: (args: { hash: `0x${string}` }) => Promise<{
    status: "success" | "reverted" | string;
    from: string;
    to: string | null;
    blockNumber?: bigint;
    logs: readonly Log[];
  }>;
  getTransaction?: (args: { hash: `0x${string}` }) => Promise<{
    from: string;
    to: string | null;
    input?: `0x${string}`;
  }>;
  getBlock?: (args: { blockNumber: bigint }) => Promise<{
    timestamp: bigint;
  }>;
}

export interface VerificationDeps {
  readonly getClient?: (chainId: SupportedChainId) => VerificationClient;
}

export type SourceTxVerificationResult =
  | { readonly ok: true; readonly confirmedOnChain: boolean }
  | {
      readonly ok: false;
      readonly code:
        | "TX_NOT_FOUND"
        | "TX_PENDING_CONFIRMATION"
        | "TX_REVERTED"
        | "SENDER_MISMATCH"
        | "INVALID_TX_TARGET"
        | "TX_TOO_OLD"
        | "SOURCE_TRANSFER_MISMATCH"
        | "RPC_UNAVAILABLE";
      readonly status: 422 | 503;
      readonly message: string;
    };

export type SettlementVerificationResult =
  | {
      readonly ok: true;
      readonly destTxHash: string;
      readonly settledAmountUnits: string;
      readonly settledSourceAmountUnits?: string;
    }
  | {
      readonly ok: false;
      readonly retryable: boolean;
      readonly code:
        | "MISSING_SETTLEMENT_DATA"
        | "DEST_CHAIN_MISMATCH"
        | "DEST_TOKEN_MISMATCH"
        | "RECIPIENT_MISMATCH"
        | "AMOUNT_MISMATCH"
        | "SOURCE_CHAIN_MISMATCH"
        | "SOURCE_TOKEN_MISMATCH"
        | "SOURCE_AMOUNT_INVALID"
        | "SENDER_MISMATCH"
        | "MISSING_DEST_TX_HASH"
        | "DEST_TX_NOT_FOUND"
        | "DEST_TX_REVERTED"
        | "ONCHAIN_TRANSFER_MISMATCH"
        | "RPC_UNAVAILABLE";
      readonly message: string;
    };

function isNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const name = "name" in err ? String(err.name) : "";
  const message = "message" in err ? String(err.message).toLowerCase() : "";
  return (
    name === "TransactionReceiptNotFoundError" ||
    name === "TransactionNotFoundError" ||
    message.includes("could not be found") ||
    message.includes("not found")
  );
}

/**
 * Sums ERC-20 `Transfer` amounts emitted by `tokenAddress` filtered by sender/recipient.
 */
export function sumMatchingErc20Transfers(
  logs: readonly Log[],
  tokenAddress: string,
  filter: { readonly from?: string; readonly to?: string }
): { total: bigint; count: number } {
  const normalizedToken = tokenAddress.toLowerCase();
  const normalizedFrom = filter.from?.toLowerCase();
  const normalizedTo = filter.to?.toLowerCase();

  const tokenLogs = logs.filter(
    (log) => log.address.toLowerCase() === normalizedToken
  );
  if (tokenLogs.length === 0) {
    return { total: 0n, count: 0 };
  }

  const parsed = parseEventLogs({
    abi: erc20Abi,
    eventName: "Transfer",
    logs: tokenLogs,
    strict: false,
  });

  let total = 0n;
  let count = 0;

  for (const event of parsed) {
    const args = event.args as { from?: string; to?: string; value?: bigint };
    if (
      normalizedFrom &&
      args.from?.toLowerCase() !== normalizedFrom
    ) {
      continue;
    }
    if (normalizedTo && args.to?.toLowerCase() !== normalizedTo) {
      continue;
    }
    if (
      args.from &&
      args.to &&
      args.from.toLowerCase() === args.to.toLowerCase()
    ) {
      // Ignore self-transfers to prevent zero-effect loop spoofing.
      continue;
    }
    if (typeof args.value === "bigint" && args.value > 0n) {
      total += args.value;
      count += 1;
    }
  }

  return { total, count };
}

/**
 * Verifies that `sourceTxHash` actually exists on `sourceChainId`, belongs to
 * `expectedSenderAddress`, was not mined before the invoice existed, and
 * moved at least `expectedSourceAmountUnits` of `sourceTokenAddress` when mined.
 */
export async function verifySourceTransactionOnChain(
  params: {
    readonly sourceChainId: SupportedChainId;
    readonly sourceTxHash: `0x${string}`;
    readonly expectedSenderAddress: string;
    readonly sourceTokenAddress: string;
    readonly expectedSourceAmountUnits: bigint;
    readonly expectedRecipientAddress?: string;
    readonly invoiceCreatedAt?: Date;
  },
  deps: VerificationDeps = {}
): Promise<SourceTxVerificationResult> {
  const client = (deps.getClient ?? getPublicClient)(params.sourceChainId);
  const expectedSender = params.expectedSenderAddress.toLowerCase();
  const normalizedSourceToken = params.sourceTokenAddress.toLowerCase();
  const normalizedRecipient = params.expectedRecipientAddress?.toLowerCase();

  try {
    const receipt = await client.getTransactionReceipt({
      hash: params.sourceTxHash,
    });

    if (receipt.status !== "success") {
      return {
        ok: false,
        code: "TX_REVERTED",
        status: 422,
        message: "Source transaction reverted on-chain.",
      };
    }

    if (!receipt.to || receipt.to.toLowerCase() === expectedSender) {
      return {
        ok: false,
        code: "INVALID_TX_TARGET",
        status: 422,
        message: "Source transaction target is not a valid payment contract.",
      };
    }

    if (
      params.invoiceCreatedAt &&
      receipt.blockNumber !== undefined &&
      client.getBlock
    ) {
      const block = await client.getBlock({ blockNumber: receipt.blockNumber });
      const blockTimeMs = Number(block.timestamp) * 1000;
      if (
        blockTimeMs <
        params.invoiceCreatedAt.getTime() - INVOICE_TIMESTAMP_SKEW_MS
      ) {
        return {
          ok: false,
          code: "TX_TOO_OLD",
          status: 422,
          message:
            "Transaction was mined before this invoice was created and cannot be used.",
        };
      }
    }

    const isDirectTokenCall =
      receipt.to.toLowerCase() === normalizedSourceToken;
    const transfers = sumMatchingErc20Transfers(
      receipt.logs,
      params.sourceTokenAddress,
      isDirectTokenCall && normalizedRecipient
        ? { from: expectedSender, to: normalizedRecipient }
        : { from: expectedSender }
    );
    const inflowsBackToSender = sumMatchingErc20Transfers(
      receipt.logs,
      params.sourceTokenAddress,
      { to: expectedSender }
    );
    const netOutflow =
      transfers.total > inflowsBackToSender.total
        ? transfers.total - inflowsBackToSender.total
        : 0n;

    const txFromMatches = receipt.from.toLowerCase() === expectedSender;
    if (!txFromMatches && transfers.count === 0) {
      return {
        ok: false,
        code: "SENDER_MISMATCH",
        status: 422,
        message: "Transaction sender does not match the provided wallet address.",
      };
    }

    if (
      transfers.count === 0 ||
      netOutflow < params.expectedSourceAmountUnits
    ) {
      return {
        ok: false,
        code: "SOURCE_TRANSFER_MISMATCH",
        status: 422,
        message:
          "On-chain token transfer does not match the quoted source asset, recipient, or amount.",
      };
    }

    return { ok: true, confirmedOnChain: true };
  } catch (err) {
    if (!isNotFoundError(err)) {
      return {
        ok: false,
        code: "RPC_UNAVAILABLE",
        status: 503,
        message: "Unable to verify source transaction on-chain right now.",
      };
    }
  }

  // Fallback for pending mempool transactions not yet included in a block.
  // Never lock PROCESSING on an unverified mempool transaction: only allow a pending
  // direct ERC-20 transfer whose decoded calldata matches recipient and required amount.
  if (!client.getTransaction) {
    return {
      ok: false,
      code: "TX_NOT_FOUND",
      status: 422,
      message: "Source transaction was not found on the selected network.",
    };
  }

  try {
    const pendingTx = await client.getTransaction({
      hash: params.sourceTxHash,
    });
    if (pendingTx.from.toLowerCase() !== expectedSender) {
      return {
        ok: false,
        code: "SENDER_MISMATCH",
        status: 422,
        message: "Transaction sender does not match the provided wallet address.",
      };
    }
    if (!pendingTx.to || pendingTx.to.toLowerCase() === expectedSender) {
      return {
        ok: false,
        code: "INVALID_TX_TARGET",
        status: 422,
        message: "Source transaction target is not a valid payment contract.",
      };
    }

    if (
      pendingTx.to.toLowerCase() === normalizedSourceToken &&
      pendingTx.input &&
      normalizedRecipient
    ) {
      try {
        const decoded = decodeFunctionData({
          abi: erc20Abi,
          data: pendingTx.input,
        });
        if (decoded.functionName === "transfer") {
          const [toAddr, amount] = decoded.args;
          if (
            typeof toAddr === "string" &&
            toAddr.toLowerCase() === normalizedRecipient &&
            typeof amount === "bigint" &&
            amount >= params.expectedSourceAmountUnits
          ) {
            return { ok: true, confirmedOnChain: false };
          }
        }
      } catch {
        // Calldata is not a matching ERC-20 transfer; require block confirmation.
      }
    }

    return {
      ok: false,
      code: "TX_PENDING_CONFIRMATION",
      status: 422,
      message:
        "Source transaction is still pending on-chain confirmation. Please wait for confirmation and retry tracking.",
    };
  } catch (err) {
    if (isNotFoundError(err)) {
      return {
        ok: false,
        code: "TX_NOT_FOUND",
        status: 422,
        message: "Source transaction was not found on the selected network.",
      };
    }
    return {
      ok: false,
      code: "RPC_UNAVAILABLE",
      status: 503,
      message: "Unable to verify source transaction on-chain right now.",
    };
  }
}

/**
 * Verifies that a `COMPLETED` LI.FI transfer actually delivered at least
 * `milestone.amountUnits` of `invoice.targetTokenAddress` to `invoice.recipientAddress`
 * on `invoice.targetChainId`, backed by an on-chain destination receipt.
 */
export async function verifySettlementOutcome(
  params: {
    readonly attempt: {
      readonly senderAddress: string;
      readonly sourceChainId: SupportedChainId;
      readonly sourceTokenAddress: string;
      readonly sourceTxHash: string;
    };
    readonly milestone: {
      readonly amountUnits: string;
    };
    readonly invoice: {
      readonly recipientAddress: string;
      readonly targetChainId: SupportedChainId;
      readonly targetTokenAddress: string;
    };
    readonly lifiStatus: TransferStatusResult;
  },
  deps: VerificationDeps = {}
): Promise<SettlementVerificationResult> {
  const { attempt, milestone, invoice, lifiStatus } = params;
  const { sending, receiving } = lifiStatus;

  if (sending) {
    if (
      sending.chainId !== undefined &&
      sending.chainId !== attempt.sourceChainId
    ) {
      return {
        ok: false,
        retryable: false,
        code: "SOURCE_CHAIN_MISMATCH",
        message: "Transfer source network does not match payment attempt.",
      };
    }
    if (
      sending.address &&
      sending.address.toLowerCase() !== attempt.senderAddress.toLowerCase()
    ) {
      return {
        ok: false,
        retryable: false,
        code: "SENDER_MISMATCH",
        message: "Transfer sender does not match payment attempt.",
      };
    }
    if (
      sending.tokenAddress &&
      sending.tokenAddress.toLowerCase() !==
        attempt.sourceTokenAddress.toLowerCase()
    ) {
      return {
        ok: false,
        retryable: false,
        code: "SOURCE_TOKEN_MISMATCH",
        message: "Transfer source asset does not match payment attempt.",
      };
    }
    if (sending.amount !== undefined) {
      try {
        const settledSource = BigInt(sending.amount);
        if (settledSource <= 0n) {
          throw new Error("non-positive");
        }
      } catch {
        return {
          ok: false,
          retryable: false,
          code: "SOURCE_AMOUNT_INVALID",
          message: "Transfer source amount format is invalid.",
        };
      }
    }
  }

  if (
    !receiving ||
    receiving.chainId === undefined ||
    !receiving.tokenAddress ||
    !receiving.address ||
    !receiving.amount
  ) {
    return {
      ok: false,
      retryable: false,
      code: "MISSING_SETTLEMENT_DATA",
      message:
        "Routing provider returned incomplete settlement details; payout cannot be verified.",
    };
  }

  if (receiving.chainId !== invoice.targetChainId) {
    return {
      ok: false,
      retryable: false,
      code: "DEST_CHAIN_MISMATCH",
      message: "Settlement destination network does not match the invoice.",
    };
  }

  if (
    receiving.tokenAddress.toLowerCase() !==
    invoice.targetTokenAddress.toLowerCase()
  ) {
    return {
      ok: false,
      retryable: false,
      code: "DEST_TOKEN_MISMATCH",
      message: "Settlement asset does not match the invoice asset.",
    };
  }

  if (
    receiving.address.toLowerCase() !== invoice.recipientAddress.toLowerCase()
  ) {
    return {
      ok: false,
      retryable: false,
      code: "RECIPIENT_MISMATCH",
      message:
        "Settlement recipient address does not match the invoice recipient.",
    };
  }

  let receivedUnits: bigint;
  let requiredUnits: bigint;
  try {
    receivedUnits = BigInt(receiving.amount);
    requiredUnits = BigInt(milestone.amountUnits);
  } catch {
    return {
      ok: false,
      retryable: false,
      code: "AMOUNT_MISMATCH",
      message: "Settlement amount format is invalid.",
    };
  }

  if (receivedUnits < requiredUnits) {
    return {
      ok: false,
      retryable: false,
      code: "AMOUNT_MISMATCH",
      message: "Settled payout amount is below the required milestone amount.",
    };
  }

  const destHash =
    lifiStatus.destTxHash ??
    (attempt.sourceChainId === invoice.targetChainId
      ? attempt.sourceTxHash
      : undefined);

  if (!destHash || !TX_HASH_REGEX.test(destHash)) {
    return {
      ok: false,
      retryable: false,
      code: "MISSING_DEST_TX_HASH",
      message: "Destination transaction hash is missing or malformed.",
    };
  }

  const targetClient = (deps.getClient ?? getPublicClient)(
    invoice.targetChainId
  );

  try {
    const destReceipt = await targetClient.getTransactionReceipt({
      hash: destHash as `0x${string}`,
    });

    if (destReceipt.status !== "success") {
      return {
        ok: false,
        retryable: false,
        code: "DEST_TX_REVERTED",
        message: "Destination settlement transaction reverted on-chain.",
      };
    }

    const delivered = sumMatchingErc20Transfers(
      destReceipt.logs,
      invoice.targetTokenAddress,
      { to: invoice.recipientAddress }
    );

    if (delivered.count === 0 || delivered.total < requiredUnits) {
      return {
        ok: false,
        retryable: false,
        code: "ONCHAIN_TRANSFER_MISMATCH",
        message:
          "On-chain destination receipt did not transfer the required amount to the invoice recipient.",
      };
    }

    return {
      ok: true,
      destTxHash: destHash,
      settledAmountUnits: delivered.total.toString(),
      ...(sending?.amount ? { settledSourceAmountUnits: sending.amount } : {}),
    };
  } catch (err) {
    if (isNotFoundError(err)) {
      return {
        ok: false,
        retryable: true,
        code: "DEST_TX_NOT_FOUND",
        message:
          "Destination receipt is not indexed on RPC yet; retrying verification.",
      };
    }
    return {
      ok: false,
      retryable: true,
      code: "RPC_UNAVAILABLE",
      message:
        "Unable to verify destination settlement receipt on RPC right now.",
    };
  }
}
