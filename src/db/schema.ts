import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const USER_MODES = ["TALENT", "COMPANY"] as const;
export type UserMode = (typeof USER_MODES)[number];

export const INVOICE_MODES = ["INVOICE", "DIRECT_SEND"] as const;
export type InvoiceMode = (typeof INVOICE_MODES)[number];

export const PAYMENT_TYPES = ["FULL", "MILESTONE"] as const;
export type PaymentType = (typeof PAYMENT_TYPES)[number];

export const INVOICE_STATUSES = [
  "DRAFT",
  "AWAITING_PAYMENT",
  "IN_PROGRESS",
  "COMPLETED",
  "EXPIRED",
  "CANCELLED",
] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const MILESTONE_STATUSES = [
  "LOCKED",
  "AWAITING_PAYMENT",
  "PROCESSING",
  "COMPLETED",
  "FAILED",
  "REFUNDED",
] as const;
export type MilestoneStatus = (typeof MILESTONE_STATUSES)[number];

export const PAYMENT_ATTEMPT_STATUSES = [
  "SUBMITTED",
  "BRIDGING",
  "COMPLETED",
  "FAILED",
  "REFUNDED",
] as const;
export type PaymentAttemptStatus = (typeof PAYMENT_ATTEMPT_STATUSES)[number];

export const OPPORTUNITY_ORIGINS = ["EXTERNAL", "NATIVE"] as const;
export type OpportunityOrigin = (typeof OPPORTUNITY_ORIGINS)[number];

export const OPPORTUNITY_CATEGORIES = ["TECH", "NON_TECH"] as const;
export type OpportunityCategory = (typeof OPPORTUNITY_CATEGORIES)[number];

export const OPPORTUNITY_JOB_TYPES = [
  "BOUNTY",
  "CONTRACT",
  "FREELANCE",
  "REMOTE",
] as const;
export type OpportunityJobType = (typeof OPPORTUNITY_JOB_TYPES)[number];

export const OPPORTUNITY_STATUSES = ["ACTIVE", "CLOSED", "ARCHIVED"] as const;
export type OpportunityStatus = (typeof OPPORTUNITY_STATUSES)[number];

export const SUBMISSION_STATUSES = [
  "SUBMITTED",
  "WINNER_SELECTED",
  "PAID",
  "REJECTED",
] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];

export const PROPOSAL_STATUSES = ["PENDING", "HIRED", "REJECTED"] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

export const ESCROW_FUNDING_MODES = [
  "UPFRONT_FULL",
  "SEQUENTIAL_PER_MILESTONE",
] as const;
export type EscrowFundingMode = (typeof ESCROW_FUNDING_MODES)[number];

export const ESCROW_STATUSES = [
  "DRAFT",
  "AWAITING_DEPLOYMENT",
  "CREATED",
  "ACTIVE",
  "DISPUTED",
  "COMPLETED",
  "CANCELLED",
] as const;
export type EscrowStatus = (typeof ESCROW_STATUSES)[number];

export const ESCROW_MILESTONE_STATUSES = [
  "UNFUNDED",
  "FUNDING_PENDING",
  "FUNDED",
  "DELIVERED",
  "REVISION_REQUESTED",
  "DISPUTED",
  "RELEASED",
  "REFUNDED",
  "SPLIT_SETTLED",
] as const;
export type EscrowMilestoneStatus = (typeof ESCROW_MILESTONE_STATUSES)[number];

export const ESCROW_FUNDING_ATTEMPT_STATUSES = [
  "SUBMITTED",
  "BRIDGING",
  "CONFIRMED",
  "FAILED",
  "REFUNDED",
] as const;
export type EscrowFundingAttemptStatus =
  (typeof ESCROW_FUNDING_ATTEMPT_STATUSES)[number];

export const ESCROW_DISPUTE_STATUSES = [
  "OPEN_NEGOTIATION",
  "ESCALATED_TO_ARBITER",
  "RESOLVED_MUTUAL",
  "RESOLVED_ARBITER",
  "RESOLVED_TIMEOUT",
] as const;
export type EscrowDisputeStatus = (typeof ESCROW_DISPUTE_STATUSES)[number];

export const ESCROW_DISPUTE_REASONS = [
  "QUALITY_MISMATCH",
  "MISSED_DEADLINE",
  "SCOPE_CREEP",
  "NON_RESPONSIVE",
  "OTHER",
] as const;
export type EscrowDisputeReason = (typeof ESCROW_DISPUTE_REASONS)[number];

export const ESCROW_EVIDENCE_ROLES = [
  "PAYER",
  "PAYEE",
  "ARBITER",
  "SYSTEM",
] as const;
export type EscrowEvidenceRole = (typeof ESCROW_EVIDENCE_ROLES)[number];

export const ESCROW_EVIDENCE_EVENT_TYPES = [
  "DELIVERABLE_SUBMITTED",
  "REVISION_REQUESTED",
  "DISPUTE_OPENED",
  "EVIDENCE_ADDED",
  "SPLIT_PROPOSED",
  "SPLIT_ACCEPTED",
  "ESCALATED",
  "ARBITER_RULED",
  "AUTO_RELEASED",
  "REFUNDED",
] as const;
export type EscrowEvidenceEventType =
  (typeof ESCROW_EVIDENCE_EVENT_TYPES)[number];

export const INTERNAL_ROLES = [
  "OWNER",
  "ADMIN",
  "MARKETING",
  "BUSINESS",
  "GROWTH",
] as const;
export type InternalRole = (typeof INTERNAL_ROLES)[number];

export const INTERNAL_MEMBER_STATUSES = ["ACTIVE", "REVOKED"] as const;
export type InternalMemberStatus = (typeof INTERNAL_MEMBER_STATUSES)[number];

export const users = pgTable(
  "users",
  {
    id: text("id").primaryKey(),
    privyUserId: text("privy_user_id").notNull().unique(),
    walletAddress: text("wallet_address").notNull(),
    displayName: text("display_name"),
    defaultMode: text("default_mode").$type<UserMode>().notNull().default("TALENT"),
    onboardingCompleted: boolean("onboarding_completed").notNull().default(false),
    defaultPayoutChainId: integer("default_payout_chain_id"),
    defaultPayoutToken: text("default_payout_token"),
    email: text("email"),
    telegramHandle: text("telegram_handle"),
    telegramChatId: text("telegram_chat_id"),
    telegramLinkToken: text("telegram_link_token"),
    telegramLinkTokenExpiresAt: timestamp("telegram_link_token_expires_at", {
      withTimezone: true,
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("users_wallet_address_idx").on(t.walletAddress)]
);

export const opportunities = pgTable(
  "opportunities",
  {
    id: text("id").primaryKey(),
    origin: text("origin").$type<OpportunityOrigin>().notNull(),
    creatorId: text("creator_id").references(() => users.id, {
      onDelete: "set null",
    }),
    sourceName: text("source_name").notNull(),
    externalId: text("external_id"),
    sourceUrl: text("source_url").unique(),
    title: text("title").notNull(),
    companyName: text("company_name").notNull(),
    description: text("description").notNull(),
    category: text("category").$type<OpportunityCategory>().notNull(),
    jobType: text("job_type").$type<OpportunityJobType>().notNull(),
    tags: text("tags")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    compensationText: text("compensation_text"),
    // Monetary values stored strictly as TEXT base units (BigInt), never floating-point.
    budgetUnits: text("budget_units"),
    budgetChainId: integer("budget_chain_id"),
    budgetTokenSymbol: text("budget_token_symbol"),
    budgetDecimals: integer("budget_decimals"),
    fundsVerified: boolean("funds_verified").notNull().default(false),
    fundsVerifiedAt: timestamp("funds_verified_at", { withTimezone: true }),
    deadlineAt: timestamp("deadline_at", { withTimezone: true }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    status: text("status").$type<OpportunityStatus>().notNull().default("ACTIVE"),
    scrapedAt: timestamp("scraped_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("opportunities_source_external_uidx").on(t.sourceName, t.externalId),
    index("opportunities_status_origin_idx").on(t.status, t.origin),
  ]
);

export const invoices = pgTable(
  "invoices",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    creatorId: text("creator_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    opportunityId: text("opportunity_id").references(() => opportunities.id, {
      onDelete: "set null",
    }),
    mode: text("mode").$type<InvoiceMode>().notNull().default("INVOICE"),
    paymentType: text("payment_type").$type<PaymentType>().notNull().default("FULL"),
    title: text("title").notNull(),
    description: text("description"),
    recipientAddress: text("recipient_address").notNull(),
    targetChainId: integer("target_chain_id").notNull(),
    targetTokenAddress: text("target_token_address").notNull(),
    targetTokenSymbol: text("target_token_symbol").notNull(),
    targetTokenDecimals: integer("target_token_decimals").notNull(),
    totalAmountUnits: text("total_amount_units").notNull(),
    status: text("status")
      .$type<InvoiceStatus>()
      .notNull()
      .default("AWAITING_PAYMENT"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("invoices_creator_idx").on(t.creatorId),
    index("invoices_recipient_idx").on(t.recipientAddress),
  ]
);

export const milestones = pgTable(
  "milestones",
  {
    id: text("id").primaryKey(),
    invoiceId: text("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "cascade" }),
    sequenceOrder: integer("sequence_order").notNull(),
    title: text("title").notNull(),
    amountUnits: text("amount_units").notNull(),
    status: text("status")
      .$type<MilestoneStatus>()
      .notNull()
      .default("AWAITING_PAYMENT"),
    handoverCiphertext: text("handover_ciphertext"),
    handoverIv: text("handover_iv"),
    handoverAuthTag: text("handover_auth_tag"),
    unlockedAt: timestamp("unlocked_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("milestones_invoice_seq_uidx").on(t.invoiceId, t.sequenceOrder),
  ]
);

export const paymentAttempts = pgTable(
  "payment_attempts",
  {
    id: text("id").primaryKey(),
    milestoneId: text("milestone_id")
      .notNull()
      .references(() => milestones.id, { onDelete: "cascade" }),
    senderAddress: text("sender_address").notNull(),
    sourceChainId: integer("source_chain_id").notNull(),
    sourceTokenAddress: text("source_token_address").notNull(),
    sourceAmountUnits: text("source_amount_units").notNull(),
    minAmountOutUnits: text("min_amount_out_units").notNull(),
    platformFeeBps: integer("platform_fee_bps").notNull().default(0),
    lifiTool: text("lifi_tool"),
    sourceTxHash: text("source_tx_hash").notNull().unique(),
    destTxHash: text("dest_tx_hash"),
    status: text("status")
      .$type<PaymentAttemptStatus>()
      .notNull()
      .default("SUBMITTED"),
    failureReason: text("failure_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("payment_attempts_milestone_idx").on(t.milestoneId),
    index("payment_attempts_sender_idx").on(t.senderAddress),
    uniqueIndex("payment_attempts_one_completed_per_milestone_uidx")
      .on(t.milestoneId)
      .where(sql`${t.status} = 'COMPLETED'`),
    uniqueIndex("payment_attempts_one_active_per_milestone_uidx")
      .on(t.milestoneId)
      .where(sql`${t.status} IN ('SUBMITTED', 'BRIDGING')`),
  ]
);

export const submissions = pgTable(
  "submissions",
  {
    id: text("id").primaryKey(),
    opportunityId: text("opportunity_id")
      .notNull()
      .references(() => opportunities.id, { onDelete: "cascade" }),
    talentId: text("talent_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    previewUrl: text("preview_url").notNull(),
    previewSummary: text("preview_summary"),
    masterCiphertext: text("master_ciphertext").notNull(),
    masterIv: text("master_iv").notNull(),
    masterAuthTag: text("master_auth_tag").notNull(),
    proofSha256: text("proof_sha256").notNull(),
    status: text("status")
      .$type<SubmissionStatus>()
      .notNull()
      .default("SUBMITTED"),
    invoiceId: text("invoice_id").references(() => invoices.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("submissions_opportunity_idx").on(t.opportunityId),
    index("submissions_opportunity_talent_idx").on(t.opportunityId, t.talentId),
  ]
);

export const proposals = pgTable(
  "proposals",
  {
    id: text("id").primaryKey(),
    opportunityId: text("opportunity_id")
      .notNull()
      .references(() => opportunities.id, { onDelete: "cascade" }),
    talentId: text("talent_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    pitch: text("pitch").notNull(),
    portfolioUrl: text("portfolio_url").notNull(),
    proposedBudgetUnits: text("proposed_budget_units").notNull(),
    status: text("status").$type<ProposalStatus>().notNull().default("PENDING"),
    invoiceId: text("invoice_id").references(() => invoices.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("proposals_opportunity_idx").on(t.opportunityId),
    uniqueIndex("proposals_opportunity_talent_uidx").on(
      t.opportunityId,
      t.talentId
    ),
  ]
);

export const agentApiKeys = pgTable(
  "agent_api_keys",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    keyPrefix: text("key_prefix").notNull(),
    keyHash: text("key_hash").notNull().unique(),
    scopes: text("scopes")
      .array()
      .notNull()
      .default(
        sql`ARRAY['opportunities:read','invoices:read','invoices:write','proposals:write']::text[]`
      ),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("agent_api_keys_user_idx").on(t.userId)]
);

export const internalMembers = pgTable(
  "internal_members",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    email: text("email"),
    walletAddress: text("wallet_address"),
    role: text("role").$type<InternalRole>().notNull(),
    status: text("status")
      .$type<InternalMemberStatus>()
      .notNull()
      .default("ACTIVE"),
    notes: text("notes"),
    assignedBy: text("assigned_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("internal_members_user_uidx").on(t.userId),
    uniqueIndex("internal_members_email_uidx").on(t.email),
    uniqueIndex("internal_members_wallet_uidx").on(t.walletAddress),
    index("internal_members_role_status_idx").on(t.role, t.status),
  ]
);

export const internalAuditLogs = pgTable(
  "internal_audit_logs",
  {
    id: text("id").primaryKey(),
    actorUserId: text("actor_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    actorEmail: text("actor_email"),
    actorRole: text("actor_role").$type<InternalRole>().notNull(),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id"),
    summary: text("summary").notNull(),
    metadataJson: text("metadata_json"),
    ipAddress: text("ip_address"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("internal_audit_logs_created_idx").on(t.createdAt),
    index("internal_audit_logs_actor_idx").on(t.actorUserId),
    index("internal_audit_logs_action_idx").on(t.action),
  ]
);

export const escrowContracts = pgTable(
  "escrow_contracts",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    onchainEscrowId: text("onchain_escrow_id"),
    salt: text("salt").notNull(),
    contractAddress: text("contract_address"),
    chainId: integer("chain_id").notNull(),
    opportunityId: text("opportunity_id").references(() => opportunities.id, {
      onDelete: "set null",
    }),
    proposalId: text("proposal_id").references(() => proposals.id, {
      onDelete: "set null",
    }),
    payerUserId: text("payer_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    payeeUserId: text("payee_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    payerAddress: text("payer_address").notNull(),
    payeeAddress: text("payee_address").notNull(),
    arbiterAddress: text("arbiter_address").notNull(),
    tokenAddress: text("token_address").notNull(),
    tokenSymbol: text("token_symbol").notNull(),
    tokenDecimals: integer("token_decimals").notNull(),
    totalAmountUnits: text("total_amount_units").notNull(),
    fundedAmountUnits: text("funded_amount_units").notNull().default("0"),
    releasedAmountUnits: text("released_amount_units").notNull().default("0"),
    refundedAmountUnits: text("refunded_amount_units").notNull().default("0"),
    fundingMode: text("funding_mode")
      .$type<EscrowFundingMode>()
      .notNull()
      .default("SEQUENTIAL_PER_MILESTONE"),
    platformFeeBps: integer("platform_fee_bps").notNull().default(50),
    arbiterFeeBps: integer("arbiter_fee_bps").notNull().default(200),
    reviewWindowSeconds: integer("review_window_seconds")
      .notNull()
      .default(604800),
    disputeResponseWindowSeconds: integer("dispute_response_window_seconds")
      .notNull()
      .default(432000),
    maxRevisions: integer("max_revisions").notNull().default(2),
    contractSpecHash: text("contract_spec_hash").notNull(),
    title: text("title").notNull(),
    description: text("description"),
    status: text("status")
      .$type<EscrowStatus>()
      .notNull()
      .default("AWAITING_DEPLOYMENT"),
    createTxHash: text("create_tx_hash"),
    createdOnchainAt: timestamp("created_onchain_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("escrow_contracts_chain_onchain_uidx").on(
      t.chainId,
      t.onchainEscrowId
    ),
    index("escrow_contracts_payer_idx").on(t.payerUserId, t.payerAddress),
    index("escrow_contracts_payee_idx").on(t.payeeUserId, t.payeeAddress),
    index("escrow_contracts_arbiter_idx").on(t.arbiterAddress, t.status),
  ]
);

export const escrowMilestones = pgTable(
  "escrow_milestones",
  {
    id: text("id").primaryKey(),
    escrowId: text("escrow_id")
      .notNull()
      .references(() => escrowContracts.id, { onDelete: "cascade" }),
    milestoneIndex: integer("milestone_index").notNull(),
    title: text("title").notNull(),
    description: text("description"),
    amountUnits: text("amount_units").notNull(),
    dueAt: timestamp("due_at", { withTimezone: true }),
    status: text("status")
      .$type<EscrowMilestoneStatus>()
      .notNull()
      .default("UNFUNDED"),
    reviewDeliverableCiphertext: text("review_deliverable_ciphertext"),
    reviewDeliverableIv: text("review_deliverable_iv"),
    reviewDeliverableAuthTag: text("review_deliverable_auth_tag"),
    finalHandoverCiphertext: text("final_handover_ciphertext"),
    finalHandoverIv: text("final_handover_iv"),
    finalHandoverAuthTag: text("final_handover_auth_tag"),
    deliverableSummary: text("deliverable_summary"),
    deliverableHash: text("deliverable_hash"),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    reviewDeadline: timestamp("review_deadline", { withTimezone: true }),
    revisionCount: integer("revision_count").notNull().default(0),
    settledAt: timestamp("settled_at", { withTimezone: true }),
    releaseTxHash: text("release_tx_hash"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("escrow_milestones_escrow_idx_uidx").on(
      t.escrowId,
      t.milestoneIndex
    ),
    index("escrow_milestones_review_deadline_idx").on(
      t.status,
      t.reviewDeadline
    ),
  ]
);

export const escrowFundingAttempts = pgTable(
  "escrow_funding_attempts",
  {
    id: text("id").primaryKey(),
    escrowId: text("escrow_id")
      .notNull()
      .references(() => escrowContracts.id, { onDelete: "cascade" }),
    milestoneIndexes: integer("milestone_indexes").array().notNull(),
    senderAddress: text("sender_address").notNull(),
    sourceChainId: integer("source_chain_id").notNull(),
    sourceTokenAddress: text("source_token_address").notNull(),
    sourceAmountUnits: text("source_amount_units").notNull(),
    minAmountOutUnits: text("min_amount_out_units").notNull(),
    lifiTool: text("lifi_tool"),
    sourceTxHash: text("source_tx_hash").notNull().unique(),
    destTxHash: text("dest_tx_hash"),
    status: text("status")
      .$type<EscrowFundingAttemptStatus>()
      .notNull()
      .default("SUBMITTED"),
    failureReason: text("failure_reason"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("escrow_funding_attempts_escrow_idx").on(t.escrowId),
    index("escrow_funding_attempts_sender_idx").on(t.senderAddress),
  ]
);

export const escrowDisputes = pgTable(
  "escrow_disputes",
  {
    id: text("id").primaryKey(),
    escrowId: text("escrow_id")
      .notNull()
      .references(() => escrowContracts.id, { onDelete: "cascade" }),
    milestoneId: text("milestone_id")
      .notNull()
      .references(() => escrowMilestones.id, { onDelete: "cascade" }),
    openedByUserId: text("opened_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    openedByAddress: text("opened_by_address").notNull(),
    openedTxHash: text("opened_tx_hash"),
    status: text("status")
      .$type<EscrowDisputeStatus>()
      .notNull()
      .default("OPEN_NEGOTIATION"),
    reasonCategory: text("reason_category")
      .$type<EscrowDisputeReason>()
      .notNull()
      .default("OTHER"),
    reasonSummary: text("reason_summary").notNull(),
    reasonHash: text("reason_hash").notNull(),
    proposedPayeeBps: integer("proposed_payee_bps"),
    splitProposerAddress: text("split_proposer_address"),
    splitProposalNonce: integer("split_proposal_nonce").notNull().default(0),
    escalatedAt: timestamp("escalated_at", { withTimezone: true }),
    escalateTxHash: text("escalate_tx_hash"),
    arbiterRulingPayeeBps: integer("arbiter_ruling_payee_bps"),
    arbiterRulingNotes: text("arbiter_ruling_notes"),
    arbiterRulingHash: text("arbiter_ruling_hash"),
    resolveTxHash: text("resolve_tx_hash"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("escrow_disputes_milestone_uidx").on(t.milestoneId),
    index("escrow_disputes_escrow_status_idx").on(t.escrowId, t.status),
  ]
);

export const escrowEvidence = pgTable(
  "escrow_evidence",
  {
    id: text("id").primaryKey(),
    escrowId: text("escrow_id")
      .notNull()
      .references(() => escrowContracts.id, { onDelete: "cascade" }),
    milestoneId: text("milestone_id").references(() => escrowMilestones.id, {
      onDelete: "cascade",
    }),
    disputeId: text("dispute_id").references(() => escrowDisputes.id, {
      onDelete: "cascade",
    }),
    authorUserId: text("author_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    authorAddress: text("author_address"),
    authorRole: text("author_role").$type<EscrowEvidenceRole>().notNull(),
    eventType: text("event_type").$type<EscrowEvidenceEventType>().notNull(),
    body: text("body").notNull(),
    attachmentUrl: text("attachment_url"),
    contentSha256: text("content_sha256").notNull(),
    txHash: text("tx_hash"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("escrow_evidence_escrow_created_idx").on(t.escrowId, t.createdAt),
    index("escrow_evidence_milestone_idx").on(t.milestoneId),
  ]
);

export const escrowEvents = pgTable(
  "escrow_events",
  {
    id: text("id").primaryKey(),
    escrowId: text("escrow_id").references(() => escrowContracts.id, {
      onDelete: "cascade",
    }),
    chainId: integer("chain_id").notNull(),
    contractAddress: text("contract_address").notNull(),
    txHash: text("tx_hash").notNull(),
    logIndex: integer("log_index").notNull(),
    blockNumber: text("block_number").notNull(),
    eventName: text("event_name").notNull(),
    payloadJson: text("payload_json").notNull(),
    processedAt: timestamp("processed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("escrow_events_chain_tx_log_uidx").on(
      t.chainId,
      t.txHash,
      t.logIndex
    ),
    index("escrow_events_escrow_idx").on(t.escrowId),
  ]
);

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Invoice = typeof invoices.$inferSelect;
export type Milestone = typeof milestones.$inferSelect;
export type PaymentAttempt = typeof paymentAttempts.$inferSelect;
export type Opportunity = typeof opportunities.$inferSelect;
export type Submission = typeof submissions.$inferSelect;
export type Proposal = typeof proposals.$inferSelect;
export type AgentApiKey = typeof agentApiKeys.$inferSelect;
export type EscrowContract = typeof escrowContracts.$inferSelect;
export type EscrowMilestone = typeof escrowMilestones.$inferSelect;
export type EscrowFundingAttempt = typeof escrowFundingAttempts.$inferSelect;
export type EscrowDispute = typeof escrowDisputes.$inferSelect;
export type EscrowEvidence = typeof escrowEvidence.$inferSelect;
export type EscrowEvent = typeof escrowEvents.$inferSelect;
export type InternalMember = typeof internalMembers.$inferSelect;
export type NewInternalMember = typeof internalMembers.$inferInsert;
export type InternalAuditLog = typeof internalAuditLogs.$inferSelect;
