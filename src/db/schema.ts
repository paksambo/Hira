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
    platformFeeBps: integer("platform_fee_bps").notNull().default(30),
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

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Invoice = typeof invoices.$inferSelect;
export type Milestone = typeof milestones.$inferSelect;
export type PaymentAttempt = typeof paymentAttempts.$inferSelect;
export type Opportunity = typeof opportunities.$inferSelect;
export type Submission = typeof submissions.$inferSelect;
export type Proposal = typeof proposals.$inferSelect;
export type AgentApiKey = typeof agentApiKeys.$inferSelect;
export type InternalMember = typeof internalMembers.$inferSelect;
export type NewInternalMember = typeof internalMembers.$inferInsert;
export type InternalAuditLog = typeof internalAuditLogs.$inferSelect;
