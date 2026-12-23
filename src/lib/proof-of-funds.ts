import { erc20Abi, getAddress, isAddress } from "viem";
import { isSupportedChainId, type SupportedChainId } from "@/config/chains";
import { getTokenByAddress, type SupportedTokenSymbol } from "@/config/tokens";
import { toBigIntUnits } from "./money";
import { getPublicClient } from "./rpc";

export type BalanceReader = (params: {
  chainId: SupportedChainId;
  tokenAddress: `0x${string}`;
  walletAddress: `0x${string}`;
}) => Promise<bigint>;

export interface ProofOfFundsInput {
  readonly walletAddress: string;
  readonly chainId: number;
  readonly tokenAddress: string;
  readonly requiredUnits: bigint | string;
  readonly readBalance?: BalanceReader;
}

export interface ProofOfFundsResult {
  readonly verified: boolean;
  readonly balanceUnits: bigint;
  readonly requiredUnits: bigint;
  readonly chainId?: SupportedChainId;
  readonly tokenSymbol?: SupportedTokenSymbol;
  readonly reason?:
    | "INVALID_ADDRESS"
    | "UNSUPPORTED_CHAIN"
    | "UNSUPPORTED_TOKEN"
    | "INVALID_AMOUNT"
    | "INSUFFICIENT_FUNDS"
    | "RPC_UNAVAILABLE";
}

async function defaultReadBalance({
  chainId,
  tokenAddress,
  walletAddress,
}: {
  chainId: SupportedChainId;
  tokenAddress: `0x${string}`;
  walletAddress: `0x${string}`;
}): Promise<bigint> {
  const client = getPublicClient(chainId);
  return client.readContract({
    address: tokenAddress,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: [walletAddress],
  });
}

export async function verifyProofOfFunds(
  input: ProofOfFundsInput
): Promise<ProofOfFundsResult> {
  let requiredUnits: bigint;
  try {
    requiredUnits = toBigIntUnits(input.requiredUnits);
  } catch {
    return {
      verified: false,
      balanceUnits: 0n,
      requiredUnits: 0n,
      reason: "INVALID_AMOUNT",
    };
  }

  if (!isAddress(input.walletAddress.trim())) {
    return {
      verified: false,
      balanceUnits: 0n,
      requiredUnits,
      reason: "INVALID_ADDRESS",
    };
  }

  if (!isSupportedChainId(input.chainId)) {
    return {
      verified: false,
      balanceUnits: 0n,
      requiredUnits,
      reason: "UNSUPPORTED_CHAIN",
    };
  }

  const token = getTokenByAddress(input.chainId, input.tokenAddress.trim());
  if (!token) {
    return {
      verified: false,
      balanceUnits: 0n,
      requiredUnits,
      chainId: input.chainId,
      reason: "UNSUPPORTED_TOKEN",
    };
  }

  const reader = input.readBalance ?? defaultReadBalance;
  const walletAddress = getAddress(input.walletAddress.trim());

  try {
    const balanceUnits = await reader({
      chainId: input.chainId,
      tokenAddress: token.address,
      walletAddress,
    });

    const verified = balanceUnits >= requiredUnits;
    return {
      verified,
      balanceUnits,
      requiredUnits,
      chainId: input.chainId,
      tokenSymbol: token.symbol,
      reason: verified ? undefined : "INSUFFICIENT_FUNDS",
    };
  } catch {
    return {
      verified: false,
      balanceUnits: 0n,
      requiredUnits,
      chainId: input.chainId,
      tokenSymbol: token.symbol,
      reason: "RPC_UNAVAILABLE",
    };
  }
}
