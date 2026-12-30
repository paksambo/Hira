import type {
  EscrowContract,
  EscrowDispute,
  EscrowEvidence,
  EscrowFundingAttempt,
  EscrowMilestone,
  User,
} from "@/db/schema";
import {
  buildEscrowFinalHandoverAad,
  buildEscrowReviewDeliverableAad,
  decryptHandover,
} from "@/lib/crypto";
import { isUserEscrowArbiter } from "./arbiter-auth";

export type EscrowViewerRole = "PAYER" | "PAYEE" | "ARBITER" | "NONE";

export function resolveEscrowViewerRole(
  user: Pick<User, "id" | "walletAddress">,
  escrow: Pick<
    EscrowContract,
    "payerUserId" | "payeeUserId" | "payerAddress" | "payeeAddress" | "arbiterAddress"
  >
): EscrowViewerRole {
  const wallet = user.walletAddress?.trim().toLowerCase() ?? "";
  if (
    escrow.payerUserId === user.id ||
    (wallet !== "" && escrow.payerAddress.toLowerCase() === wallet)
  ) {
    return "PAYER";
  }
  if (
    escrow.payeeUserId === user.id ||
    (wallet !== "" && escrow.payeeAddress.toLowerCase() === wallet)
  ) {
    return "PAYEE";
  }
  if (isUserEscrowArbiter(wallet, escrow.arbiterAddress)) {
    return "ARBITER";
  }
  return "NONE";
}

export interface DecryptedDeliverablePayload {
  readonly url: string | null;
  readonly note?: string | null;
}

export function sanitizeEscrowMilestone(
  milestone: EscrowMilestone,
  viewerRole: EscrowViewerRole
) {
  const hasReviewDeliverable = Boolean(
    milestone.reviewDeliverableCiphertext &&
      milestone.reviewDeliverableIv &&
      milestone.reviewDeliverableAuthTag
  );
  const hasFinalHandover = Boolean(
    milestone.finalHandoverCiphertext &&
      milestone.finalHandoverIv &&
      milestone.finalHandoverAuthTag
  );

  const canViewReview =
    hasReviewDeliverable &&
    (viewerRole === "PAYEE" ||
      ((viewerRole === "PAYER" || viewerRole === "ARBITER") &&
        (milestone.status === "DELIVERED" ||
          milestone.status === "REVISION_REQUESTED" ||
          milestone.status === "DISPUTED" ||
          milestone.status === "RELEASED" ||
          milestone.status === "SPLIT_SETTLED")));

  const canViewFinalHandover =
    hasFinalHandover &&
    (viewerRole === "PAYEE" ||
      ((viewerRole === "PAYER" || viewerRole === "ARBITER") &&
        (milestone.status === "RELEASED" ||
          milestone.status === "SPLIT_SETTLED")));

  let reviewDeliverable: DecryptedDeliverablePayload | null = null;
  if (canViewReview) {
    try {
      const plaintext = decryptHandover(
        {
          ciphertext: milestone.reviewDeliverableCiphertext!,
          iv: milestone.reviewDeliverableIv!,
          authTag: milestone.reviewDeliverableAuthTag!,
        },
        { aad: buildEscrowReviewDeliverableAad(milestone.id) }
      );
      reviewDeliverable = JSON.parse(plaintext) as DecryptedDeliverablePayload;
    } catch {
      reviewDeliverable = null;
    }
  }

  let finalHandover: DecryptedDeliverablePayload | null = null;
  if (canViewFinalHandover) {
    try {
      const plaintext = decryptHandover(
        {
          ciphertext: milestone.finalHandoverCiphertext!,
          iv: milestone.finalHandoverIv!,
          authTag: milestone.finalHandoverAuthTag!,
        },
        { aad: buildEscrowFinalHandoverAad(milestone.id) }
      );
      finalHandover = JSON.parse(plaintext) as DecryptedDeliverablePayload;
    } catch {
      finalHandover = null;
    }
  }

  return {
    id: milestone.id,
    escrowId: milestone.escrowId,
    milestoneIndex: milestone.milestoneIndex,
    title: milestone.title,
    description: milestone.description,
    amountUnits: milestone.amountUnits,
    dueAt: milestone.dueAt,
    status: milestone.status,
    deliverableSummary: milestone.deliverableSummary,
    deliverableHash: milestone.deliverableHash,
    submittedAt: milestone.submittedAt,
    reviewDeadline: milestone.reviewDeadline,
    revisionCount: milestone.revisionCount,
    settledAt: milestone.settledAt,
    releaseTxHash: milestone.releaseTxHash,
    hasReviewDeliverable,
    hasFinalHandover,
    reviewDeliverable,
    finalHandover,
  };
}

export function sanitizeEscrowBundle(params: {
  readonly escrow: EscrowContract;
  readonly milestones: readonly EscrowMilestone[];
  readonly disputes: readonly EscrowDispute[];
  readonly evidence: readonly EscrowEvidence[];
  readonly fundingAttempts: readonly EscrowFundingAttempt[];
  readonly viewerRole: EscrowViewerRole;
}) {
  return {
    escrow: params.escrow,
    viewerRole: params.viewerRole,
    milestones: params.milestones.map((m) =>
      sanitizeEscrowMilestone(m, params.viewerRole)
    ),
    disputes: params.disputes,
    evidence: params.evidence,
    fundingAttempts: params.fundingAttempts,
  };
}
