import type {
  InvoiceStatus,
  MilestoneStatus,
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
      return { label: "In Progress", tone: "pending" };
    case "AWAITING_PAYMENT":
      return { label: "Awaiting Payment", tone: "pending" };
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
      return { label: "Awaiting Payment", tone: "pending" };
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
      return { label: "Winner Selected", tone: "paid" };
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
          .replace(/\b\w/g, (ch) => ch.toUpperCase()),
        tone: "neutral",
      };
  }
}
