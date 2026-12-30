import { formatFeePercentage } from "@/lib/fees";
import type {
  EscrowDisputeStatus,
  EscrowMilestoneStatus,
  EscrowStatus,
  InvoiceStatus,
  MilestoneStatus,
  OpportunityJobType,
  OpportunityStatus,
  PaymentAttemptStatus,
  ProposalStatus,
  SubmissionStatus,
} from "@/db/schema";

export type StatusTone = "paid" | "pending" | "error" | "locked" | "neutral";

export interface StatusDescriptor {
  readonly label: string;
  readonly tone: StatusTone;
}

export function getInvoiceStatusMeta(status: InvoiceStatus): StatusDescriptor {
  switch (status) {
    case "COMPLETED":
      return { label: "Completed", tone: "paid" };
    case "IN_PROGRESS":
      return { label: "In progress", tone: "pending" };
    case "AWAITING_PAYMENT":
      return { label: "Awaiting payment", tone: "pending" };
    case "EXPIRED":
      return { label: "Expired", tone: "error" };
    case "CANCELLED":
      return { label: "Cancelled", tone: "error" };
    case "DRAFT":
      return { label: "Draft", tone: "locked" };
  }
}

export function getAttemptStatusMeta(
  status: PaymentAttemptStatus
): StatusDescriptor {
  switch (status) {
    case "COMPLETED":
      return { label: "Completed", tone: "paid" };
    case "SUBMITTED":
      return { label: "Submitted", tone: "pending" };
    case "BRIDGING":
      return { label: "Bridging", tone: "pending" };
    case "FAILED":
      return { label: "Failed", tone: "error" };
    case "REFUNDED":
      return { label: "Refunded", tone: "error" };
  }
}

export function getMilestoneStatusMeta(
  status: MilestoneStatus
): StatusDescriptor {
  switch (status) {
    case "COMPLETED":
      return { label: "Completed", tone: "paid" };
    case "PROCESSING":
      return { label: "Processing", tone: "pending" };
    case "AWAITING_PAYMENT":
      return { label: "Awaiting payment", tone: "pending" };
    case "FAILED":
      return { label: "Failed", tone: "error" };
    case "REFUNDED":
      return { label: "Refunded", tone: "error" };
    case "LOCKED":
      return { label: "Locked", tone: "locked" };
  }
}

export function getOpportunityEntityStatusMeta(
  status:
    | OpportunityStatus
    | SubmissionStatus
    | ProposalStatus
    | string
): StatusDescriptor {
  switch (status) {
    case "ACTIVE":
      return { label: "Active", tone: "paid" };
    case "PAID":
      return { label: "Paid", tone: "paid" };
    case "HIRED":
      return { label: "Hired", tone: "paid" };
    case "WINNER_SELECTED":
      return { label: "Winner selected", tone: "paid" };
    case "SUBMITTED":
      return { label: "Submitted", tone: "pending" };
    case "PENDING":
      return { label: "Pending", tone: "pending" };
    case "REJECTED":
      return { label: "Rejected", tone: "error" };
    case "CLOSED":
      return { label: "Closed", tone: "locked" };
    case "ARCHIVED":
      return { label: "Archived", tone: "locked" };
    default:
      return {
        label: status
          .toLowerCase()
          .replace(/_/g, " ")
          .replace(/^[a-z]/, (ch) => ch.toUpperCase()),
        tone: "neutral",
      };
  }
}

export function formatJobTypeLabel(jobType: OpportunityJobType): string {
  switch (jobType) {
    case "BOUNTY":
      return "Bounty";
    case "CONTRACT":
      return "Contract";
    case "FREELANCE":
      return "Freelance";
    case "REMOTE":
      return "Remote";
  }
}

export { formatFeePercentage };

export function formatRouteFeeText(
  platformFeeBps: number,
  lifiTool?: string | null
): string {
  const provider =
    lifiTool && lifiTool.trim().length > 0 && lifiTool.toLowerCase() !== "direct"
      ? lifiTool
      : "Direct";
  return `${provider} (${formatFeePercentage(platformFeeBps)} fee)`;
}

export function pluralize(
  count: number,
  singular: string,
  plural = `${singular}s`
): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export const NON_CUSTODIAL_SETTLEMENT_NOTE =
  "Non-custodial on-chain settlement. Transfers go directly to the recipient and cannot be reversed.";

export const NON_CUSTODIAL_ESCROW_NOTE =
  "Non-custodial smart contract vault. Funds lock on-chain until approved, auto-released after review window, or resolved via mutual split or arbiter ruling.";

export function getEscrowStatusMeta(status: EscrowStatus): StatusDescriptor {
  switch (status) {
    case "COMPLETED":
      return { label: "Completed", tone: "paid" };
    case "ACTIVE":
      return { label: "Active", tone: "paid" };
    case "CREATED":
      return { label: "Awaiting funding", tone: "pending" };
    case "AWAITING_DEPLOYMENT":
      return { label: "Awaiting on-chain setup", tone: "pending" };
    case "DISPUTED":
      return { label: "Disputed", tone: "error" };
    case "CANCELLED":
      return { label: "Cancelled", tone: "locked" };
    case "DRAFT":
      return { label: "Draft", tone: "locked" };
  }
}

export function getEscrowMilestoneStatusMeta(
  status: EscrowMilestoneStatus
): StatusDescriptor {
  switch (status) {
    case "RELEASED":
      return { label: "Released", tone: "paid" };
    case "SPLIT_SETTLED":
      return { label: "Split settled", tone: "paid" };
    case "FUNDED":
      return { label: "Funded & locked", tone: "paid" };
    case "DELIVERED":
      return { label: "In review", tone: "pending" };
    case "REVISION_REQUESTED":
      return { label: "Revision requested", tone: "pending" };
    case "FUNDING_PENDING":
      return { label: "Funding pending", tone: "pending" };
    case "DISPUTED":
      return { label: "Disputed", tone: "error" };
    case "REFUNDED":
      return { label: "Refunded", tone: "neutral" };
    case "UNFUNDED":
      return { label: "Unfunded", tone: "locked" };
  }
}

export function getDisputeStatusMeta(
  status: EscrowDisputeStatus
): StatusDescriptor {
  switch (status) {
    case "OPEN_NEGOTIATION":
      return { label: "Tier 1: Mutual negotiation", tone: "pending" };
    case "ESCALATED_TO_ARBITER":
      return { label: "Tier 2: Arbiter review", tone: "error" };
    case "RESOLVED_MUTUAL":
      return { label: "Resolved mutually", tone: "paid" };
    case "RESOLVED_ARBITER":
      return { label: "Resolved by arbiter", tone: "paid" };
    case "RESOLVED_TIMEOUT":
      return { label: "Timeout 50/50 split", tone: "neutral" };
  }
}
