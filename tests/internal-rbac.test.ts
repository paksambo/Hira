import { describe, expect, it } from "vitest";
import {
  buildCsvDocument,
  canAccessMetricsDomain,
  canManageTargetRole,
  escapeCsvCell,
  hasInternalScope,
  INTERNAL_METRICS_DOMAINS,
  normalizeInternalRoleInput,
} from "@/lib/internal-rbac";
import {
  computeDomainMetricsFromSnapshot,
  type RawAnalyticsSnapshot,
} from "@/lib/internal-metrics";

const NOW = new Date("2026-12-30T12:00:00Z");

function buildSampleSnapshot(): RawAnalyticsSnapshot {
  return {
    users: [
      {
        id: "u_talent_1",
        privyUserId: "privy_t1",
        walletAddress: "0x1111111111111111111111111111111111111111",
        displayName: "Ari Talent",
        defaultMode: "TALENT",
        onboardingCompleted: true,
        defaultPayoutChainId: 8453,
        defaultPayoutToken: "USDC",
        email: "ari.secret@example.com",
        telegramHandle: "ari_dev",
        telegramChatId: "tg_101",
        telegramLinkToken: null,
        telegramLinkTokenExpiresAt: null,
        createdAt: new Date("2026-12-28T10:00:00Z"),
      },
      {
        id: "u_company_1",
        privyUserId: "privy_c1",
        walletAddress: "0x2222222222222222222222222222222222222222",
        displayName: "Acme Corp",
        defaultMode: "COMPANY",
        onboardingCompleted: true,
        defaultPayoutChainId: 8453,
        defaultPayoutToken: "USDC",
        email: "finance.secret@acme.example",
        telegramHandle: null,
        telegramChatId: null,
        telegramLinkToken: null,
        telegramLinkTokenExpiresAt: null,
        createdAt: new Date("2026-12-29T10:00:00Z"),
      },
      {
        id: "u_pending",
        privyUserId: "privy_p1",
        walletAddress: "0x3333333333333333333333333333333333333333",
        displayName: null,
        defaultMode: "TALENT",
        onboardingCompleted: false,
        defaultPayoutChainId: null,
        defaultPayoutToken: null,
        email: "pending.secret@example.com",
        telegramHandle: null,
        telegramChatId: null,
        telegramLinkToken: null,
        telegramLinkTokenExpiresAt: null,
        createdAt: new Date("2026-12-30T08:00:00Z"),
      },
    ],
    opportunities: [
      {
        id: "opp_bounty_1",
        origin: "NATIVE",
        creatorId: "u_company_1",
        sourceName: "Hira",
        externalId: null,
        sourceUrl: null,
        title: "Build SDK docs",
        companyName: "Acme Corp",
        description: "Write TypeScript examples",
        category: "TECH",
        jobType: "BOUNTY",
        tags: ["typescript", "docs"],
        compensationText: "$1,000 USDC",
        budgetUnits: "1000000000",
        budgetChainId: 8453,
        budgetTokenSymbol: "USDC",
        budgetDecimals: 6,
        fundsVerified: true,
        fundsVerifiedAt: new Date("2026-12-29T11:00:00Z"),
        deadlineAt: null,
        publishedAt: new Date("2026-12-29T11:00:00Z"),
        status: "ACTIVE",
        scrapedAt: new Date("2026-12-29T11:00:00Z"),
      },
      {
        id: "opp_ext_1",
        origin: "EXTERNAL",
        creatorId: null,
        sourceName: "RemoteOK",
        externalId: "rok-1",
        sourceUrl: "https://remoteok.com/remote-jobs/1",
        title: "Senior Frontend Engineer",
        companyName: "Remote Co",
        description: "React & Next.js",
        category: "TECH",
        jobType: "REMOTE",
        tags: ["react", "typescript"],
        compensationText: "$120k",
        budgetUnits: null,
        budgetChainId: null,
        budgetTokenSymbol: null,
        budgetDecimals: null,
        fundsVerified: false,
        fundsVerifiedAt: null,
        deadlineAt: null,
        publishedAt: new Date("2026-12-29T12:00:00Z"),
        status: "ACTIVE",
        scrapedAt: new Date("2026-12-29T12:00:00Z"),
      },
    ],
    invoices: [
      {
        id: "inv_1",
        slug: "inv-usdc-1",
        creatorId: "u_company_1",
        opportunityId: "opp_bounty_1",
        mode: "INVOICE",
        paymentType: "FULL",
        title: "Bounty payout",
        description: null,
        recipientAddress: "0x1111111111111111111111111111111111111111",
        targetChainId: 8453,
        targetTokenAddress: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
        targetTokenSymbol: "USDC",
        targetTokenDecimals: 6,
        totalAmountUnits: "1000000000", // 1000 USDC
        status: "COMPLETED",
        expiresAt: new Date("2027-01-10T00:00:00Z"),
        createdAt: new Date("2026-12-29T14:00:00Z"),
      },
      {
        id: "inv_2",
        slug: "inv-idrx-2",
        creatorId: "u_talent_1",
        opportunityId: null,
        mode: "DIRECT_SEND",
        paymentType: "FULL",
        title: "Direct IDRX transfer",
        description: null,
        recipientAddress: "0x1111111111111111111111111111111111111111",
        targetChainId: 8453,
        targetTokenAddress: "0x18Bc5bcC660cf2B9cE3cd51a404aFe1a0cBD3C22",
        targetTokenSymbol: "IDRX",
        targetTokenDecimals: 2,
        totalAmountUnits: "50000000", // 500,000 IDRX
        status: "COMPLETED",
        expiresAt: new Date("2027-01-10T00:00:00Z"),
        createdAt: new Date("2026-12-29T16:00:00Z"),
      },
    ],
    milestones: [
      {
        id: "ms_1",
        invoiceId: "inv_1",
        sequenceOrder: 1,
        title: "Full delivery",
        amountUnits: "1000000000",
        status: "COMPLETED",
        handoverCiphertext: null,
        handoverIv: null,
        handoverAuthTag: null,
        unlockedAt: new Date("2026-12-29T14:10:00Z"),
      },
      {
        id: "ms_2",
        invoiceId: "inv_2",
        sequenceOrder: 1,
        title: "Direct send",
        amountUnits: "50000000",
        status: "COMPLETED",
        handoverCiphertext: null,
        handoverIv: null,
        handoverAuthTag: null,
        unlockedAt: new Date("2026-12-29T16:05:00Z"),
      },
    ],
    paymentAttempts: [
      {
        id: "pa_1",
        milestoneId: "ms_1",
        senderAddress: "0x2222222222222222222222222222222222222222",
        sourceChainId: 42161,
        sourceTokenAddress: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831",
        sourceAmountUnits: "1003000000",
        minAmountOutUnits: "1000000000",
        platformFeeBps: 30,
        lifiTool: "across",
        sourceTxHash: "0xaaa1",
        destTxHash: "0xbbb1",
        status: "COMPLETED",
        failureReason: null,
        createdAt: new Date("2026-12-29T14:05:00Z"),
        updatedAt: new Date("2026-12-29T14:10:00Z"),
      },
      {
        id: "pa_2",
        milestoneId: "ms_2",
        senderAddress: "0x2222222222222222222222222222222222222222",
        sourceChainId: 8453,
        sourceTokenAddress: "0x18Bc5bcC660cf2B9cE3cd51a404aFe1a0cBD3C22",
        sourceAmountUnits: "50000000",
        minAmountOutUnits: "50000000",
        platformFeeBps: 0,
        lifiTool: null,
        sourceTxHash: "0xaaa2",
        destTxHash: "0xaaa2",
        status: "COMPLETED",
        failureReason: null,
        createdAt: new Date("2026-12-29T16:01:00Z"),
        updatedAt: new Date("2026-12-29T16:05:00Z"),
      },
    ],
    submissions: [
      {
        id: "sub_1",
        opportunityId: "opp_bounty_1",
        talentId: "u_talent_1",
        previewUrl: "https://github.com/org/repo",
        previewSummary: "Done",
        masterCiphertext: "enc",
        masterIv: "iv",
        masterAuthTag: "tag",
        proofSha256: "abc",
        status: "PAID",
        invoiceId: "inv_1",
        createdAt: new Date("2026-12-29T13:00:00Z"),
      },
    ],
    proposals: [],
    agentApiKeys: [
      {
        id: "ak_1",
        userId: "u_talent_1",
        name: "My Assistant",
        keyPrefix: "hira_live_ab",
        keyHash: "hash1",
        scopes: ["opportunities:read"],
        lastUsedAt: new Date("2026-12-29T20:00:00Z"),
        revokedAt: null,
        createdAt: new Date("2026-12-28T15:00:00Z"),
      },
    ],
    activeInternalMembersCount: 4,
    recentAuditLogs: [],
  };
}

describe("Internal RBAC permission matrix", () => {
  it("normalizes role inputs including common Bussiness spelling", () => {
    expect(normalizeInternalRoleInput("owner")).toBe("OWNER");
    expect(normalizeInternalRoleInput("ADMIN")).toBe("ADMIN");
    expect(normalizeInternalRoleInput("Bussiness")).toBe("BUSINESS");
    expect(normalizeInternalRoleInput("business")).toBe("BUSINESS");
    expect(normalizeInternalRoleInput("growth")).toBe("GROWTH");
    expect(normalizeInternalRoleInput("marketing")).toBe("MARKETING");
    expect(normalizeInternalRoleInput("superadmin")).toBeNull();
  });

  it("enforces strict domain isolation across all 5 roles", () => {
    // OWNER accesses every domain
    for (const domain of INTERNAL_METRICS_DOMAINS) {
      expect(canAccessMetricsDomain("OWNER", domain)).toBe(true);
    }

    // ADMIN only operations (+ audit/roles, NOT overview/business/growth/marketing)
    expect(canAccessMetricsDomain("ADMIN", "operations")).toBe(true);
    expect(canAccessMetricsDomain("ADMIN", "overview")).toBe(false);
    expect(canAccessMetricsDomain("ADMIN", "business")).toBe(false);
    expect(canAccessMetricsDomain("ADMIN", "growth")).toBe(false);
    expect(canAccessMetricsDomain("ADMIN", "marketing")).toBe(false);

    // BUSINESS only business
    expect(canAccessMetricsDomain("BUSINESS", "business")).toBe(true);
    expect(canAccessMetricsDomain("BUSINESS", "operations")).toBe(false);
    expect(canAccessMetricsDomain("BUSINESS", "growth")).toBe(false);
    expect(canAccessMetricsDomain("BUSINESS", "marketing")).toBe(false);
    expect(canAccessMetricsDomain("BUSINESS", "overview")).toBe(false);

    // GROWTH only growth
    expect(canAccessMetricsDomain("GROWTH", "growth")).toBe(true);
    expect(canAccessMetricsDomain("GROWTH", "business")).toBe(false);
    expect(canAccessMetricsDomain("GROWTH", "marketing")).toBe(false);
    expect(canAccessMetricsDomain("GROWTH", "operations")).toBe(false);
    expect(canAccessMetricsDomain("GROWTH", "overview")).toBe(false);

    // MARKETING only marketing
    expect(canAccessMetricsDomain("MARKETING", "marketing")).toBe(true);
    expect(canAccessMetricsDomain("MARKETING", "business")).toBe(false);
    expect(canAccessMetricsDomain("MARKETING", "growth")).toBe(false);
    expect(canAccessMetricsDomain("MARKETING", "operations")).toBe(false);
    expect(canAccessMetricsDomain("MARKETING", "overview")).toBe(false);
  });

  it("enforces role management hierarchy (Owner all, Admin team-only, others none)", () => {
    expect(canManageTargetRole("OWNER", "OWNER")).toBe(true);
    expect(canManageTargetRole("OWNER", "ADMIN")).toBe(true);
    expect(canManageTargetRole("OWNER", "MARKETING")).toBe(true);

    expect(canManageTargetRole("ADMIN", "OWNER")).toBe(false);
    expect(canManageTargetRole("ADMIN", "ADMIN")).toBe(false);
    expect(canManageTargetRole("ADMIN", "MARKETING")).toBe(true);
    expect(canManageTargetRole("ADMIN", "BUSINESS")).toBe(true);
    expect(canManageTargetRole("ADMIN", "GROWTH")).toBe(true);

    for (const nonManager of ["MARKETING", "BUSINESS", "GROWTH"] as const) {
      expect(hasInternalScope(nonManager, "action:roles.read")).toBe(false);
      expect(canManageTargetRole(nonManager, "MARKETING")).toBe(false);
    }
  });
});

describe("Scoped domain metrics & PII redaction", () => {
  it("computes exact BigInt GMV and 0.3% fee revenue for Business", () => {
    const payload = computeDomainMetricsFromSnapshot(
      "business",
      buildSampleSnapshot(),
      { range: "30d", now: NOW }
    );
    expect(payload.domain).toBe("business");
    if (payload.domain !== "business") return;

    // 1000 USDC settled = 1_000_000_000 micro units, 0.3% fee = 3_000_000 ($3.00)
    expect(payload.summary.settledUsdMicroUnits).toBe("1000000000");
    expect(payload.summary.estimatedFeeUsdMicroUnits).toBe("3000000");
    // 500,000 IDRX direct transfer = 0% fee
    expect(payload.summary.settledIdrxUnits).toBe("50000000");
    expect(payload.summary.estimatedFeeIdrxUnits).toBe("0");
    expect(payload.summary.directZeroFeeCount).toBe(1);
    expect(payload.summary.routedFeeBearingCount).toBe(1);
  });

  it("produces strictly PII-free payload for Marketing", () => {
    const payload = computeDomainMetricsFromSnapshot(
      "marketing",
      buildSampleSnapshot(),
      { range: "30d", now: NOW }
    );
    expect(payload.domain).toBe("marketing");
    if (payload.domain !== "marketing") return;

    expect(payload.piiRedacted).toBe(true);
    const serialized = JSON.stringify(payload);
    expect(serialized).not.toContain("ari.secret@example.com");
    expect(serialized).not.toContain("finance.secret@acme.example");
    expect(serialized).not.toContain("0x1111111111111111111111111111111111111111");
    expect(serialized).not.toContain("privy_t1");
    expect(payload.summary.totalActiveOpportunities).toBe(2);
    expect(payload.topTags[0]?.tag).toBe("typescript");
  });

  it("computes Growth funnel and bounty liquidity metrics accurately", () => {
    const payload = computeDomainMetricsFromSnapshot(
      "growth",
      buildSampleSnapshot(),
      { range: "30d", now: NOW }
    );
    expect(payload.domain).toBe("growth");
    if (payload.domain !== "growth") return;

    expect(payload.summary.totalUsers).toBe(3);
    expect(payload.funnel[0]?.count).toBe(3);
    expect(payload.funnel[1]?.count).toBe(2); // onboarded
    expect(payload.funnel[2]?.count).toBe(2); // activated (company + talent)
    expect(payload.liquidity.bountyPaidRatePct).toBe(100);
    expect(payload.summary.activeAgentKeysCount).toBe(1);
    expect(payload.summary.recentlyUsedAgentKeysCount).toBe(1);
  });
});

describe("CSV export sanitization", () => {
  it("neutralizes spreadsheet formula injection prefixes and escapes commas/quotes", () => {
    expect(escapeCsvCell("=cmd|' /C calc'!A0")).toBe("'=cmd|' /C calc'!A0");
    expect(escapeCsvCell("+1+2")).toBe("'+1+2");
    expect(escapeCsvCell("-100")).toBe("'-100");
    expect(escapeCsvCell("@SUM(A1:A2)")).toBe("'@SUM(A1:A2)");
    expect(escapeCsvCell('hello, "world"')).toBe('"hello, ""world"""');

    const doc = buildCsvDocument(["name", "formula"], [["ok", "=HYPERLINK()"]]);
    expect(doc).toBe("name,formula\r\nok,'=HYPERLINK()\r\n");
  });
});
