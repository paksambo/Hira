export type WalletErrorContext =
  | "approve"
  | "pay"
  | "sign"
  | "switch_chain"
  | "transfer";

interface ErrorLike {
  name?: string;
  code?: number | string;
  shortMessage?: string;
  message?: string;
  details?: string;
  cause?: unknown;
}

function collectErrorSignals(err: unknown): {
  names: string[];
  codes: string[];
  messages: string[];
} {
  const names: string[] = [];
  const codes: string[] = [];
  const messages: string[] = [];
  const seen = new Set<unknown>();

  let current: unknown = err;
  let depth = 0;

  while (current && depth < 5 && !seen.has(current)) {
    seen.add(current);
    if (typeof current === "string") {
      messages.push(current);
      break;
    }
    if (typeof current === "object") {
      const obj = current as ErrorLike;
      if (typeof obj.name === "string" && obj.name) names.push(obj.name);
      if (obj.code !== undefined && obj.code !== null) {
        codes.push(String(obj.code));
      }
      if (typeof obj.shortMessage === "string" && obj.shortMessage) {
        messages.push(obj.shortMessage);
      }
      if (typeof obj.details === "string" && obj.details) {
        messages.push(obj.details);
      }
      if (typeof obj.message === "string" && obj.message) {
        messages.push(obj.message);
      }
      current = obj.cause;
    } else {
      break;
    }
    depth += 1;
  }

  return { names, codes, messages };
}

function isCleanUserFacingMessage(message: string): boolean {
  const trimmed = message.trim();
  if (!trimmed || trimmed.length > 220) return false;
  if (
    /Request Arguments:|Contract Call:|Raw Call Arguments:|Docs:\s*https?:|Version:\s*viem@|Details:\s*|0x[0-9a-fA-F]{32,}|\n\s*\n/.test(
      trimmed
    )
  ) {
    return false;
  }
  return true;
}

function defaultFallback(context?: WalletErrorContext): string {
  switch (context) {
    case "approve":
      return "Token approval did not go through. Approve the exact amount in your wallet and try again.";
    case "sign":
      return "Could not verify your wallet signature. Your on-chain payment is unaffected; retry signing to unlock tracking and your receipt.";
    case "switch_chain":
      return "Could not switch your wallet to the selected network. Switch networks in your wallet and try again.";
    case "transfer":
    case "pay":
    default:
      return "Payment could not be completed. Refresh the quote and try again.";
  }
}

/**
 * Maps raw wallet, RPC, and Privy errors to concise, actionable 1-2 sentence
 * messages safe to display in checkout and direct-send UI.
 */
export function formatWalletError(
  err: unknown,
  context?: WalletErrorContext
): string {
  const { names, codes, messages } = collectErrorSignals(err);
  const combined = messages.join(" | ");
  const lower = combined.toLowerCase();

  // 1. User cancelled / rejected in wallet
  const isRejected =
    names.includes("UserRejectedRequestError") ||
    codes.includes("4001") ||
    codes.includes("ACTION_REJECTED") ||
    /user rejected|user denied|rejected the request|denied transaction|action_rejected|cancelled by user|canceled by user|user closed modal|user exited/.test(
      lower
    );

  if (isRejected) {
    switch (context) {
      case "approve":
        return "Token approval was cancelled in your wallet. Nothing was spent; approve when you are ready.";
      case "sign":
        return "Verification signature was cancelled. Your payment was already sent on-chain; retry signing to unlock live tracking and your deliverable.";
      case "switch_chain":
        return "Network switch was cancelled in your wallet. Switch to the selected network to continue.";
      case "transfer":
      case "pay":
        return "Payment was cancelled in your wallet. No funds were sent.";
      default:
        return "Request was cancelled in your wallet. No funds were moved.";
    }
  }

  // 2. Insufficient native gas token
  if (
    names.includes("InsufficientFundsError") ||
    /insufficient funds for gas|insufficient funds for intrinsic|exceeds the balance of the account|not enough eth|not enough bnb|not enough matic|not enough pol|gas \* price \+ value/.test(
      lower
    )
  ) {
    return "Not enough native gas token (ETH, BNB, or POL) in your wallet to pay the network fee. Add a small amount of gas on this network and try again.";
  }

  // 3. Insufficient ERC-20 token balance or allowance
  if (
    /transfer amount exceeds balance|erc20:\s*transfer amount exceeds|insufficient token balance|erc20insufficientbalance|insufficient allowance|erc20insufficientallowance/.test(
      lower
    )
  ) {
    return "Your wallet does not hold enough of this token or approval allowance for this transfer. Refresh the quote or switch to another funded asset.";
  }

  // 4. Chain switch failed or unsupported chain in wallet
  if (
    names.includes("SwitchChainError") ||
    codes.includes("4902") ||
    /unrecognized chain|wallet_addethereumchain|chain not configured|failed to switch chain/.test(
      lower
    )
  ) {
    return "Could not switch your wallet to the selected network. Add or select that network directly in your wallet, then try again.";
  }

  // 5. Pending / nonce collision
  if (
    /nonce too low|replacement transaction underpriced|already known|transaction underpriced/.test(
      lower
    )
  ) {
    return "A previous wallet transaction is still confirming. Wait for it to finish in your wallet, then try again.";
  }

  // 6. RPC / network timeout or rate limit
  if (
    names.includes("TimeoutError") ||
    names.includes("HttpRequestError") ||
    /timed out|timeout|failed to fetch|networkerror|http request failed|429|rate limit|502|503|gateway/.test(
      lower
    )
  ) {
    return "The blockchain network is temporarily slow or unreachable. Wait a few seconds and try again.";
  }

  // 7. On-chain simulation / revert
  if (
    names.includes("ContractFunctionExecutionError") ||
    names.includes("CallExecutionError") ||
    names.includes("EstimateGasExecutionError") ||
    /execution reverted|call exception|estimategas/.test(lower)
  ) {
    return "This transaction could not be prepared on-chain because the rate, balance, or allowance changed. Refresh the quote and try again.";
  }

  // 8. Preserve clean application-level errors (e.g., server responses from /api/payments/track)
  const firstClean = messages.find(isCleanUserFacingMessage);
  if (firstClean) {
    return firstClean.trim();
  }

  return defaultFallback(context);
}
