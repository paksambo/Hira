import {
  encodeAbiParameters,
  encodeFunctionData,
  getAddress,
  keccak256,
  parseAbiParameters,
  toHex,
} from "viem";
import type { EscrowFundingMode } from "@/db/schema";
import { HIRA_ESCROW_LIFI_RECEIVER_ABI, HIRA_ESCROW_VAULT_ABI } from "./abi";

export function fundingModeToSolidity(mode: EscrowFundingMode): number {
  return mode === "UPFRONT_FULL" ? 0 : 1;
}

export function solidityFundingModeToApp(value: number): EscrowFundingMode {
  return value === 0 ? "UPFRONT_FULL" : "SEQUENTIAL_PER_MILESTONE";
}

export function computeBytes32Hash(payload: string): `0x${string}` {
  return keccak256(toHex(payload));
}

export function computeEscrowSpecHash(params: {
  readonly title: string;
  readonly description?: string | null;
  readonly tokenAddress: string;
  readonly chainId: number;
  readonly milestones: ReadonlyArray<{
    readonly title: string;
    readonly amountUnits: string;
    readonly dueAt?: string | null;
  }>;
}): `0x${string}` {
  const canonical = JSON.stringify({
    v: 1,
    title: params.title.trim(),
    description: (params.description ?? "").trim(),
    chainId: params.chainId,
    tokenAddress: params.tokenAddress.toLowerCase(),
    milestones: params.milestones.map((m, idx) => ({
      index: idx,
      title: m.title.trim(),
      amountUnits: m.amountUnits,
      dueAt: m.dueAt ?? null,
    })),
  });
  return computeBytes32Hash(canonical);
}

export function computeOnchainEscrowId(params: {
  readonly chainId: number;
  readonly payerAddress: string;
  readonly payeeAddress: string;
  readonly salt: `0x${string}`;
}): `0x${string}` {
  return keccak256(
    encodeAbiParameters(
      parseAbiParameters("uint256, address, address, bytes32"),
      [
        BigInt(params.chainId),
        getAddress(params.payerAddress),
        getAddress(params.payeeAddress),
        params.salt,
      ]
    )
  );
}

export function encodeCreateEscrowCalldata(params: {
  readonly salt: `0x${string}`;
  readonly payeeAddress: string;
  readonly tokenAddress: string;
  readonly fundingMode: EscrowFundingMode;
  readonly reviewWindowSeconds: number;
  readonly disputeResponseWindowSeconds: number;
  readonly maxRevisions: number;
  readonly contractSpecHash: `0x${string}`;
  readonly milestoneAmounts: readonly bigint[];
  readonly milestoneDueDates: readonly bigint[];
}): `0x${string}` {
  return encodeFunctionData({
    abi: HIRA_ESCROW_VAULT_ABI,
    functionName: "createEscrow",
    args: [
      {
        salt: params.salt,
        payee: getAddress(params.payeeAddress),
        token: getAddress(params.tokenAddress),
        fundingMode: fundingModeToSolidity(params.fundingMode),
        reviewWindowSeconds: params.reviewWindowSeconds,
        disputeResponseWindowSeconds: params.disputeResponseWindowSeconds,
        maxRevisions: params.maxRevisions,
        contractSpecHash: params.contractSpecHash,
        milestoneAmounts: [...params.milestoneAmounts],
        milestoneDueDates: [...params.milestoneDueDates],
      },
    ],
  });
}

export function encodeFundMilestonesCalldata(
  escrowId: `0x${string}`,
  milestoneIndexes: readonly number[]
): `0x${string}` {
  return encodeFunctionData({
    abi: HIRA_ESCROW_VAULT_ABI,
    functionName: "fundMilestones",
    args: [escrowId, [...milestoneIndexes]],
  });
}

export function encodeCancelUnfundedEscrowCalldata(
  escrowId: `0x${string}`
): `0x${string}` {
  return encodeFunctionData({
    abi: HIRA_ESCROW_VAULT_ABI,
    functionName: "cancelUnfundedEscrow",
    args: [escrowId],
  });
}

export function encodeCancelUnfundedMilestoneCalldata(
  escrowId: `0x${string}`,
  milestoneIndex: number
): `0x${string}` {
  return encodeFunctionData({
    abi: HIRA_ESCROW_VAULT_ABI,
    functionName: "cancelUnfundedMilestone",
    args: [escrowId, milestoneIndex],
  });
}

export function encodeSubmitDeliverableCalldata(
  escrowId: `0x${string}`,
  milestoneIndex: number,
  deliverableHash: `0x${string}`
): `0x${string}` {
  return encodeFunctionData({
    abi: HIRA_ESCROW_VAULT_ABI,
    functionName: "submitDeliverable",
    args: [escrowId, milestoneIndex, deliverableHash],
  });
}

export function encodeRequestRevisionCalldata(
  escrowId: `0x${string}`,
  milestoneIndex: number,
  reasonHash: `0x${string}`
): `0x${string}` {
  return encodeFunctionData({
    abi: HIRA_ESCROW_VAULT_ABI,
    functionName: "requestRevision",
    args: [escrowId, milestoneIndex, reasonHash],
  });
}

export function encodeApproveMilestoneCalldata(
  escrowId: `0x${string}`,
  milestoneIndex: number
): `0x${string}` {
  return encodeFunctionData({
    abi: HIRA_ESCROW_VAULT_ABI,
    functionName: "approveMilestone",
    args: [escrowId, milestoneIndex],
  });
}

export function encodeClaimAutoReleaseCalldata(
  escrowId: `0x${string}`,
  milestoneIndex: number
): `0x${string}` {
  return encodeFunctionData({
    abi: HIRA_ESCROW_VAULT_ABI,
    functionName: "claimAutoRelease",
    args: [escrowId, milestoneIndex],
  });
}

export function encodeClaimAbandonedRefundCalldata(
  escrowId: `0x${string}`,
  milestoneIndex: number
): `0x${string}` {
  return encodeFunctionData({
    abi: HIRA_ESCROW_VAULT_ABI,
    functionName: "claimAbandonedRefund",
    args: [escrowId, milestoneIndex],
  });
}

export function encodeOpenDisputeCalldata(
  escrowId: `0x${string}`,
  milestoneIndex: number,
  reasonHash: `0x${string}`
): `0x${string}` {
  return encodeFunctionData({
    abi: HIRA_ESCROW_VAULT_ABI,
    functionName: "openDispute",
    args: [escrowId, milestoneIndex, reasonHash],
  });
}

export function encodeProposeMutualSplitCalldata(
  escrowId: `0x${string}`,
  milestoneIndex: number,
  payeeBps: number
): `0x${string}` {
  return encodeFunctionData({
    abi: HIRA_ESCROW_VAULT_ABI,
    functionName: "proposeMutualSplit",
    args: [escrowId, milestoneIndex, payeeBps],
  });
}

export function encodeAcceptMutualSplitCalldata(
  escrowId: `0x${string}`,
  milestoneIndex: number,
  expectedPayeeBps: number,
  expectedNonce: number
): `0x${string}` {
  return encodeFunctionData({
    abi: HIRA_ESCROW_VAULT_ABI,
    functionName: "acceptMutualSplit",
    args: [escrowId, milestoneIndex, expectedPayeeBps, expectedNonce],
  });
}

export function encodeEscalateToArbiterCalldata(
  escrowId: `0x${string}`,
  milestoneIndex: number
): `0x${string}` {
  return encodeFunctionData({
    abi: HIRA_ESCROW_VAULT_ABI,
    functionName: "escalateToArbiter",
    args: [escrowId, milestoneIndex],
  });
}

export function encodeResolveDisputeCalldata(
  escrowId: `0x${string}`,
  milestoneIndex: number,
  payeeBps: number,
  rulingHash: `0x${string}`
): `0x${string}` {
  return encodeFunctionData({
    abi: HIRA_ESCROW_VAULT_ABI,
    functionName: "resolveDispute",
    args: [escrowId, milestoneIndex, payeeBps, rulingHash],
  });
}

export function encodeClaimArbiterTimeoutSplitCalldata(
  escrowId: `0x${string}`,
  milestoneIndex: number
): `0x${string}` {
  return encodeFunctionData({
    abi: HIRA_ESCROW_VAULT_ABI,
    functionName: "claimArbiterTimeoutSplit",
    args: [escrowId, milestoneIndex],
  });
}

export function encodeClaimBalanceCalldata(tokenAddress: string): `0x${string}` {
  return encodeFunctionData({
    abi: HIRA_ESCROW_VAULT_ABI,
    functionName: "claimBalance",
    args: [getAddress(tokenAddress)],
  });
}

export function encodeLifiDepositCalldata(params: {
  readonly escrowId: `0x${string}`;
  readonly milestoneIndexes: readonly number[];
  readonly tokenAddress: string;
  readonly bridgedAmountUnits: bigint;
  readonly refundRecipient: string;
}): `0x${string}` {
  return encodeFunctionData({
    abi: HIRA_ESCROW_LIFI_RECEIVER_ABI,
    functionName: "depositFromBridge",
    args: [
      params.escrowId,
      [...params.milestoneIndexes],
      getAddress(params.tokenAddress),
      params.bridgedAmountUnits,
      getAddress(params.refundRecipient),
    ],
  });
}
