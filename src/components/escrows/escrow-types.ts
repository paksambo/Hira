import type {
  EscrowDisputeReason,
  EscrowDisputeStatus,
  EscrowEvidenceEventType,
  EscrowEvidenceRole,
  EscrowFundingAttemptStatus,
  EscrowFundingMode,
  EscrowMilestoneStatus,
  EscrowStatus,
} from "@/db/schema";

export type EscrowViewerRole = "PAYER" | "PAYEE" | "ARBITER" | "NONE";

export interface EscrowMilestoneView {
  id: string;
  escrowId: string;
  milestoneIndex: number;
  title: string;
  description: string | null;
  amountUnits: string;
  dueAt: string | null;
  status: EscrowMilestoneStatus;
  deliverableSummary: string | null;
  deliverableHash: string | null;
  submittedAt: string | null;
  reviewDeadline: string | null;
  revisionCount: number;
  settledAt: string | null;
  releaseTxHash: string | null;
  hasReviewDeliverable: boolean;
  hasFinalHandover: boolean;
  reviewDeliverable: { url: string | null; note?: string | null } | null;
  finalHandover: { url: string | null; note?: string | null } | null;
}

export interface EscrowDisputeView {
  id: string;
  escrowId: string;
  milestoneId: string;
  openedByAddress: string;
  openedTxHash: string | null;
  status: EscrowDisputeStatus;
  reasonCategory: EscrowDisputeReason;
  reasonSummary: string;
  reasonHash: string;
  proposedPayeeBps: number | null;
  splitProposerAddress: string | null;
  splitProposalNonce: number;
  escalatedAt: string | null;
  escalateTxHash: string | null;
  arbiterRulingPayeeBps: number | null;
  arbiterRulingNotes: string | null;
  arbiterRulingHash: string | null;
  resolveTxHash: string | null;
  resolvedAt: string | null;
  createdAt: string;
}

export interface EscrowEvidenceView {
  id: string;
  escrowId: string;
  milestoneId: string | null;
  disputeId: string | null;
  authorAddress: string | null;
  authorRole: EscrowEvidenceRole;
  eventType: EscrowEvidenceEventType;
  body: string;
  attachmentUrl: string | null;
  contentSha256: string;
  txHash: string | null;
  createdAt: string;
}

export interface EscrowFundingAttemptView {
  id: string;
  escrowId: string;
  milestoneIndexes: number[];
  senderAddress: string;
  sourceChainId: number;
  sourceTokenAddress: string;
  sourceAmountUnits: string;
  minAmountOutUnits: string;
  lifiTool: string | null;
  sourceTxHash: string;
  destTxHash: string | null;
  status: EscrowFundingAttemptStatus;
  failureReason: string | null;
  createdAt: string;
}

export interface EscrowContractView {
  id: string;
  slug: string;
  onchainEscrowId: string | null;
  salt: string;
  contractAddress: string | null;
  chainId: number;
  opportunityId: string | null;
  proposalId: string | null;
  payerAddress: string;
  payeeAddress: string;
  arbiterAddress: string;
  tokenAddress: string;
  tokenSymbol: string;
  tokenDecimals: number;
  totalAmountUnits: string;
  fundedAmountUnits: string;
  releasedAmountUnits: string;
  refundedAmountUnits: string;
  fundingMode: EscrowFundingMode;
  platformFeeBps: number;
  arbiterFeeBps: number;
  reviewWindowSeconds: number;
  disputeResponseWindowSeconds: number;
  maxRevisions: number;
  contractSpecHash: string;
  title: string;
  description: string | null;
  status: EscrowStatus;
  createTxHash: string | null;
  createdOnchainAt: string | null;
  createdAt: string;
}

export interface EscrowDetailResponse {
  escrow: EscrowContractView;
  viewerRole: EscrowViewerRole;
  milestones: EscrowMilestoneView[];
  disputes: EscrowDisputeView[];
  evidence: EscrowEvidenceView[];
  fundingAttempts: EscrowFundingAttemptView[];
  vaultAddress: string | null;
  lifiReceiverAddress: string | null;
  onchainCreateTx: {
    to: string;
    data: `0x${string}`;
    chainId: number;
  } | null;
}
