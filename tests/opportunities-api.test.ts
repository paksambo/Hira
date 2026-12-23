import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  invoices,
  milestones,
  opportunities,
  proposals,
  submissions,
  users,
} from "@/db/schema";
import { decryptHandover } from "@/lib/crypto";

const TEST_ENCRYPTION_KEY =
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

const COMPANY_USER = {
  id: "user_company",
  privyUserId: "did:privy:company",
  walletAddress: "0x1111111111111111111111111111111111111111",
  displayName: "Acme Labs",
  defaultMode: "COMPANY" as const,
  onboardingCompleted: true,
  defaultPayoutChainId: 8453,
  defaultPayoutToken: "USDC",
  email: "hiring@acmelabs.io",
  telegramHandle: "acmelabs",
  telegramChatId: null,
  telegramLinkToken: null,
  telegramLinkTokenExpiresAt: null,
  createdAt: new Date("2026-12-01T00:00:00Z"),
};

const TALENT_USER = {
  id: "user_talent",
  privyUserId: "did:privy:talent",
  walletAddress: "0x2222222222222222222222222222222222222222",
  displayName: "Raka Dev",
  defaultMode: "TALENT" as const,
  onboardingCompleted: true,
  defaultPayoutChainId: 8453,
  defaultPayoutToken: "USDC",
  email: "raka@dev.io",
  telegramHandle: "rakadev",
  telegramChatId: null,
  telegramLinkToken: null,
  telegramLinkTokenExpiresAt: null,
  createdAt: new Date("2026-12-01T00:00:00Z"),
};

const OTHER_USER = {
  ...TALENT_USER,
  id: "user_other",
  privyUserId: "did:privy:other",
  walletAddress: "0x3333333333333333333333333333333333333333",
  displayName: "Other Viewer",
};

interface MockState {
  activeUser: typeof COMPANY_USER | typeof TALENT_USER | typeof OTHER_USER | null;
  users: Array<typeof COMPANY_USER | typeof TALENT_USER | typeof OTHER_USER>;
  opportunities: Array<Record<string, unknown>>;
  submissions: Array<Record<string, unknown>>;
  proposals: Array<Record<string, unknown>>;
  invoices: Array<Record<string, unknown>>;
  milestones: Array<Record<string, unknown>>;
}

let state: MockState;

function resetState() {
  state = {
    activeUser: COMPANY_USER,
    users: [COMPANY_USER, TALENT_USER, OTHER_USER],
    opportunities: [],
    submissions: [],
    proposals: [],
    invoices: [],
    milestones: [],
  };
}

function getTableName(table: unknown): string {
  if (table === opportunities) return "opportunities";
  if (table === submissions) return "submissions";
  if (table === proposals) return "proposals";
  if (table === users) return "users";
  if (table === invoices) return "invoices";
  if (table === milestones) return "milestones";
  return "";
}

function extractEqParams(condition: unknown): unknown[] {
  if (!condition) return [];
  if (Array.isArray(condition)) {
    return condition.flatMap((item) => extractEqParams(item));
  }
  if (typeof condition !== "object") return [];
  if ("value" in condition && "encoder" in condition) {
    const val = (condition as { value: unknown }).value;
    return Array.isArray(val) ? val : [val];
  }
  const chunks = (condition as { queryChunks?: unknown[] }).queryChunks;
  if (!Array.isArray(chunks)) return [];
  return chunks.flatMap((chunk) => extractEqParams(chunk));
}

function createMockDb() {
  function runSelect(
    tableName: string,
    fields: Record<string, unknown> | undefined,
    condition: unknown
  ): unknown[] {
    const params = extractEqParams(condition);

    if (tableName === "opportunities") {
      // Reputation groupBy count query check
      if (fields && "count" in fields) {
        const creatorIds = params.filter((p): p is string => typeof p === "string");
        return creatorIds.map((cid) => ({
          creatorId: cid,
          count: state.opportunities.filter(
            (o) =>
              o.creatorId === cid &&
              o.origin === "NATIVE" &&
              o.jobType === "BOUNTY"
          ).length,
        }));
      }
      if (params.length === 1 && typeof params[0] === "string" && params[0] !== "ACTIVE") {
        return state.opportunities.filter((o) => o.id === params[0]);
      }
      return state.opportunities.filter((o) => o.status === "ACTIVE");
    }

    if (tableName === "submissions") {
      if (fields && "count" in fields) {
        const creatorIds = params.filter((p): p is string => typeof p === "string");
        return creatorIds.map((cid) => ({
          creatorId: cid,
          count: state.submissions.filter((s) => {
            const opp = state.opportunities.find((o) => o.id === s.opportunityId);
            return opp?.creatorId === cid && s.status === "PAID";
          }).length,
        }));
      }

      const matched = state.submissions.filter((s) =>
        params.length === 2
          ? s.id === params[0] && s.opportunityId === params[1]
          : s.opportunityId === params[0]
      );
      if (fields && "talentName" in fields) {
        return matched.map((s) => {
          const talent = state.users.find((u) => u.id === s.talentId);
          const inv = state.invoices.find((i) => i.id === s.invoiceId);
          return {
            id: s.id,
            opportunityId: s.opportunityId,
            talentId: s.talentId,
            talentName: talent?.displayName ?? null,
            talentWalletAddress: talent?.walletAddress ?? "",
            previewUrl: s.previewUrl,
            previewSummary: s.previewSummary,
            proofSha256: s.proofSha256,
            status: s.status,
            invoiceId: s.invoiceId,
            invoiceSlug: inv?.slug ?? null,
            createdAt: s.createdAt,
          };
        });
      }
      return matched;
    }

    if (tableName === "proposals") {
      const matched = state.proposals.filter((p) =>
        params.length === 2
          ? p.id === params[0] && p.opportunityId === params[1]
          : p.opportunityId === params[0]
      );
      if (fields && "talentName" in fields) {
        return matched.map((p) => {
          const talent = state.users.find((u) => u.id === p.talentId);
          const inv = state.invoices.find((i) => i.id === p.invoiceId);
          return {
            id: p.id,
            opportunityId: p.opportunityId,
            talentId: p.talentId,
            talentName: talent?.displayName ?? null,
            talentWalletAddress: talent?.walletAddress ?? "",
            talentEmail: talent?.email ?? null,
            talentTelegram: talent?.telegramHandle ?? null,
            pitch: p.pitch,
            portfolioUrl: p.portfolioUrl,
            proposedBudgetUnits: p.proposedBudgetUnits,
            status: p.status,
            invoiceId: p.invoiceId,
            invoiceSlug: inv?.slug ?? null,
            createdAt: p.createdAt,
          };
        });
      }
      return matched;
    }

    if (tableName === "users") {
      return state.users.filter((u) => u.id === params[0]);
    }

    return [];
  }

  function makeSelectBuilder(fields?: Record<string, unknown>) {
    return {
      from: (table: unknown) => {
        const tableName = getTableName(table);
        let cond: unknown;
        const chain = {
          innerJoin: () => chain,
          leftJoin: () => chain,
          where: (c: unknown) => {
            cond = c;
            return chain;
          },
          groupBy: () => Promise.resolve(runSelect(tableName, fields, cond)),
          orderBy: () => chain,
          limit: () => Promise.resolve(runSelect(tableName, fields, cond)),
          then: (resolve: (val: unknown[]) => void) =>
            resolve(runSelect(tableName, fields, cond)),
        };
        return chain;
      },
    };
  }

  function projectRows(
    items: Array<Record<string, unknown>>,
    projection?: Record<string, unknown>
  ): Array<Record<string, unknown>> {
    if (!projection) return items;
    const keys = Object.keys(projection);
    return items.map((row) => {
      const out: Record<string, unknown> = {};
      for (const k of keys) {
        out[k] = row[k];
      }
      return out;
    });
  }

  function makeInsertOp(table: unknown) {
    const tableName = getTableName(table);
    return {
      values: (val: Record<string, unknown> | Array<Record<string, unknown>>) => {
        const execute = () => {
          const items = Array.isArray(val) ? val : [val];
          const inserted = items.map((item) => ({
            createdAt: new Date(),
            ...item,
          }));
          if (tableName === "opportunities") state.opportunities.push(...inserted);
          if (tableName === "submissions") state.submissions.push(...inserted);
          if (tableName === "proposals") state.proposals.push(...inserted);
          if (tableName === "invoices") state.invoices.push(...inserted);
          if (tableName === "milestones") state.milestones.push(...inserted);
          return inserted;
        };

        return {
          _exec: execute,
          returning: (projection?: Record<string, unknown>) => ({
            _exec: () => projectRows(execute(), projection),
            then: (resolve: (v: unknown[]) => void) =>
              resolve(projectRows(execute(), projection)),
          }),
          then: (resolve: (v: unknown[]) => void) => resolve(execute()),
        };
      },
    };
  }

  function makeUpdateOp(table: unknown) {
    const tableName = getTableName(table);
    return {
      set: (patch: Record<string, unknown>) => ({
        where: (condition: unknown) => {
          const params = extractEqParams(condition);
          const id = params[0];
          const expectedStatus = typeof params[1] === "string" ? params[1] : undefined;
          const execute = () => {
            const targetList =
              tableName === "opportunities"
                ? state.opportunities
                : tableName === "submissions"
                  ? state.submissions
                  : tableName === "proposals"
                    ? state.proposals
                    : [];
            const row = targetList.find(
              (r) =>
                r.id === id &&
                (expectedStatus === undefined || r.status === expectedStatus)
            );
            if (row) Object.assign(row, patch);
            return row ? [row] : [];
          };
          return {
            _exec: execute,
            returning: (projection?: Record<string, unknown>) => ({
              _exec: () => projectRows(execute(), projection),
              then: (resolve: (v: unknown[]) => void) =>
                resolve(projectRows(execute(), projection)),
            }),
            then: (resolve: (v: unknown[]) => void) => resolve(execute()),
          };
        },
      }),
    };
  }

  return {
    select: (fields?: Record<string, unknown>) => makeSelectBuilder(fields),
    insert: (table: unknown) => makeInsertOp(table),
    update: (table: unknown) => makeUpdateOp(table),
    batch: async (ops: Array<{ _exec: () => unknown[] }>) =>
      ops.map((op) => op._exec()),
  };
}

vi.mock("@/db", () => ({
  getDb: () => createMockDb(),
}));

vi.mock("@/lib/auth", () => {
  class MockAuthError extends Error {
    status: number;
    constructor(message: string, status = 401) {
      super(message);
      this.status = status;
    }
  }
  return {
    AuthError: MockAuthError,
    extractAccessToken: (req: Request) => req.headers.get("authorization"),
    getOrCreateAuthenticatedUser: async () => {
      if (!state.activeUser) {
        throw new MockAuthError("Missing authentication token.", 401);
      }
      return state.activeUser;
    },
  };
});

vi.mock("@/lib/proof-of-funds", () => ({
  verifyProofOfFunds: vi.fn(async () => ({
    verified: true,
    balanceUnits: 1_000_000_000n,
    requiredUnits: 500_000_000n,
    chainId: 8453,
    tokenSymbol: "USDC",
  })),
}));

vi.mock("@/lib/url-safety", () => ({
  verifySafeUrl: vi.fn(async (url: string) => {
    if (url.includes("github.com") || url.includes("figma.com")) {
      return {
        safe: true,
        normalizedUrl: url,
        hostname: "github.com",
        scanStatus: "VERIFIED",
      };
    }
    return {
      safe: false,
      reason: "DOMAIN_NOT_ALLOWLISTED",
    };
  }),
}));

import { GET as getOpportunities, POST as postOpportunity } from "@/app/api/opportunities/route";
import { GET as getOpportunityDetail } from "@/app/api/opportunities/[id]/route";
import { POST as postSubmission } from "@/app/api/opportunities/[id]/submissions/route";
import { POST as postSelectWinner } from "@/app/api/opportunities/[id]/select-winner/route";
import { POST as postProposal } from "@/app/api/opportunities/[id]/proposals/route";
import { POST as postHire } from "@/app/api/opportunities/[id]/hire/route";
import { POST as postVerifyFunds } from "@/app/api/opportunities/[id]/verify-funds/route";

describe("Opportunities API end-to-end flows (T-18)", () => {
  const prevKey = process.env.HANDOVER_ENCRYPTION_KEY;

  beforeEach(() => {
    process.env.HANDOVER_ENCRYPTION_KEY = TEST_ENCRYPTION_KEY;
    resetState();
  });

  afterEach(() => {
    if (prevKey === undefined) {
      delete process.env.HANDOVER_ENCRYPTION_KEY;
    } else {
      process.env.HANDOVER_ENCRYPTION_KEY = prevKey;
    }
  });

  it("completes Native Bounty flow: post with Proof of Funds -> Dual-Layer submission -> sanitized detail -> select winner -> encrypted handover on invoice", async () => {
    state.activeUser = COMPANY_USER;
    const createReq = new Request("http://localhost/api/opportunities", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer company" },
      body: JSON.stringify({
        title: "Design Hira Brand Icon Set",
        companyName: "Acme Labs",
        description: "Deliver 24 monochrome SVG icons for the workspace.",
        category: "NON_TECH",
        jobType: "BOUNTY",
        tags: ["design", "svg"],
        budgetAmount: "500",
        chainId: 8453,
        tokenSymbol: "USDC",
        verifyFunds: true,
      }),
    });

    const createRes = await postOpportunity(createReq);
    expect(createRes.status).toBe(201);
    const createdJson = await createRes.json();
    expect(createdJson.fundsVerified).toBe(true);
    expect(createdJson.opportunity.budgetUnits).toBe("500000000");

    const oppId = createdJson.opportunity.id as string;

    // Feed returns reputation + opportunity
    const feedRes = await getOpportunities(new Request("http://localhost/api/opportunities"));
    expect(feedRes.status).toBe(200);
    const feedJson = await feedRes.json();
    expect(feedJson.opportunities).toHaveLength(1);
    expect(feedJson.opportunities[0].reputation).toEqual({
      paidCount: 0,
      totalBounties: 1,
    });

    // Talent attempts submission with non-allowlisted masterUrl -> rejected 400
    state.activeUser = TALENT_USER;
    const badSubRes = await postSubmission(
      new Request(`http://localhost/api/opportunities/${oppId}/submissions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer talent" },
        body: JSON.stringify({
          previewUrl: "data:image/png;base64,iVBORw0KGgo=",
          masterUrl: "https://evil-host.example/icons.zip",
        }),
      }),
      { params: Promise.resolve({ id: oppId }) }
    );
    expect(badSubRes.status).toBe(400);

    // Talent submits valid watermarked preview + allowlisted masterUrl
    const goodSubRes = await postSubmission(
      new Request(`http://localhost/api/opportunities/${oppId}/submissions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer talent" },
        body: JSON.stringify({
          previewUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==",
          previewSummary: "24 SVG icons ready",
          masterUrl: "https://github.com/raka/hira-icons",
          masterNote: "Release tag v1.0",
        }),
      }),
      { params: Promise.resolve({ id: oppId }) }
    );
    expect(goodSubRes.status).toBe(201);
    const subJson = await goodSubRes.json();
    expect(subJson.submission.proofSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(subJson.submission.masterCiphertext).toBeUndefined();

    // Detail endpoint NEVER leaks masterCiphertext/Iv/AuthTag
    const detailRes = await getOpportunityDetail(
      new Request(`http://localhost/api/opportunities/${oppId}`),
      { params: Promise.resolve({ id: oppId }) }
    );
    expect(detailRes.status).toBe(200);
    const detailJson = await detailRes.json();
    expect(detailJson.submissions).toHaveLength(1);
    expect(detailJson.submissions[0].masterCiphertext).toBeUndefined();
    expect(detailJson.submissions[0].masterIv).toBeUndefined();
    expect(detailJson.submissions[0].masterAuthTag).toBeUndefined();

    // Non-creator cannot select winner
    const forbiddenRes = await postSelectWinner(
      new Request(`http://localhost/api/opportunities/${oppId}/select-winner`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer talent" },
        body: JSON.stringify({ submissionId: subJson.submission.id }),
      }),
      { params: Promise.resolve({ id: oppId }) }
    );
    expect(forbiddenRes.status).toBe(403);

    // Creator selects winner -> creates FULL invoice & copies encrypted master handover
    state.activeUser = COMPANY_USER;
    const winRes = await postSelectWinner(
      new Request(`http://localhost/api/opportunities/${oppId}/select-winner`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer company" },
        body: JSON.stringify({ submissionId: subJson.submission.id }),
      }),
      { params: Promise.resolve({ id: oppId }) }
    );
    expect(winRes.status).toBe(201);
    const winJson = await winRes.json();
    expect(winJson.paymentUrl).toBe(`/pay/${winJson.invoiceSlug}`);
    expect(winJson.invoice.paymentType).toBe("FULL");
    expect(winJson.invoice.recipientAddress).toBe(TALENT_USER.walletAddress.toLowerCase());
    expect(winJson.submission.status).toBe("WINNER_SELECTED");

    expect(state.milestones).toHaveLength(1);
    const milestone = state.milestones[0]!;
    const decrypted = decryptHandover({
      ciphertext: milestone.handoverCiphertext as string,
      iv: milestone.handoverIv as string,
      authTag: milestone.handoverAuthTag as string,
    });
    expect(JSON.parse(decrypted)).toEqual({
      url: "https://github.com/raka/hira-icons",
      note: "Release tag v1.0",
    });
  });

  it("completes Native Contract flow: proposal -> contact hidden until HIRED -> hire creates sequential MILESTONE invoice & reveals contact", async () => {
    state.activeUser = COMPANY_USER;
    const createRes = await postOpportunity(
      new Request("http://localhost/api/opportunities", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer company" },
        body: JSON.stringify({
          title: "Build Cross-Border Payroll Dashboard",
          companyName: "Acme Labs",
          description: "Next.js 15 frontend and API integration over 4 weeks.",
          category: "TECH",
          jobType: "CONTRACT",
          budgetAmount: "1200",
          chainId: 8453,
          tokenSymbol: "USDC",
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const { opportunity } = await createRes.json();
    const oppId = opportunity.id as string;

    // Talent submits proposal with unsafe portfolioUrl -> rejected 400
    state.activeUser = TALENT_USER;
    const badPropRes = await postProposal(
      new Request(`http://localhost/api/opportunities/${oppId}/proposals`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer talent" },
        body: JSON.stringify({
          pitch: "I have built 5 production Next.js dashboards.",
          portfolioUrl: "https://random-untrusted.site/cv",
          proposedBudgetAmount: "1200",
        }),
      }),
      { params: Promise.resolve({ id: oppId }) }
    );
    expect(badPropRes.status).toBe(400);

    // Valid proposal
    const goodPropRes = await postProposal(
      new Request(`http://localhost/api/opportunities/${oppId}/proposals`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer talent" },
        body: JSON.stringify({
          pitch: "I have built 5 production Next.js dashboards with TypeScript.",
          portfolioUrl: "https://github.com/raka/portfolio",
          proposedBudgetAmount: "1200",
        }),
      }),
      { params: Promise.resolve({ id: oppId }) }
    );
    expect(goodPropRes.status).toBe(201);
    const { proposal } = await goodPropRes.json();
    expect(proposal.proposedBudgetUnits).toBe("1200000000");

    // While PENDING, contact is NOT revealed to creator
    state.activeUser = COMPANY_USER;
    const beforeHireDetail = await (
      await getOpportunityDetail(
        new Request(`http://localhost/api/opportunities/${oppId}`, {
          headers: { Authorization: "Bearer company" },
        }),
        { params: Promise.resolve({ id: oppId }) }
      )
    ).json();
    expect(beforeHireDetail.proposals).toHaveLength(1);
    expect(beforeHireDetail.proposals[0].contact).toBeNull();

    // Creator hires candidate with 2 sequential milestones
    const hireRes = await postHire(
      new Request(`http://localhost/api/opportunities/${oppId}/hire`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer company" },
        body: JSON.stringify({
          proposalId: proposal.id,
          milestones: [
            { title: "Phase 1: UI Shell", amount: "500" },
            { title: "Phase 2: API & QA", amount: "700" },
          ],
        }),
      }),
      { params: Promise.resolve({ id: oppId }) }
    );
    expect(hireRes.status).toBe(201);
    const hireJson = await hireRes.json();
    expect(hireJson.paymentUrl).toBe(`/pay/${hireJson.invoiceSlug}`);
    expect(hireJson.invoice.paymentType).toBe("MILESTONE");
    expect(hireJson.invoice.totalAmountUnits).toBe("1200000000");
    expect(hireJson.contact.email).toBe(TALENT_USER.email);
    expect(hireJson.contact.telegramHandle).toBe(TALENT_USER.telegramHandle);

    expect(state.milestones).toHaveLength(2);
    expect(state.milestones[0]!.status).toBe("AWAITING_PAYMENT");
    expect(state.milestones[1]!.status).toBe("LOCKED");

    // After HIRED: creator sees talent contact, hired talent sees company contact, other viewer sees no proposals
    state.activeUser = TALENT_USER;
    const talentDetail = await (
      await getOpportunityDetail(
        new Request(`http://localhost/api/opportunities/${oppId}`, {
          headers: { Authorization: "Bearer talent" },
        }),
        { params: Promise.resolve({ id: oppId }) }
      )
    ).json();
    expect(talentDetail.proposals).toHaveLength(1);
    expect(talentDetail.proposals[0].contact).toMatchObject({
      email: COMPANY_USER.email,
      telegramHandle: COMPANY_USER.telegramHandle,
    });

    state.activeUser = OTHER_USER;
    const otherDetail = await (
      await getOpportunityDetail(
        new Request(`http://localhost/api/opportunities/${oppId}`, {
          headers: { Authorization: "Bearer other" },
        }),
        { params: Promise.resolve({ id: oppId }) }
      )
    ).json();
    expect(otherDetail.proposals).toHaveLength(0);
  });

  it("prevents TOCTOU race conditions on parallel select-winner and hire requests (OFF-02)", async () => {
    state.activeUser = COMPANY_USER;

    // 1. Parallel select-winner on a single active bounty
    const bountyRes = await postOpportunity(
      new Request("http://localhost/api/opportunities", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer company" },
        body: JSON.stringify({
          title: "Security Icon Pack",
          companyName: "Acme Labs",
          description: "Deliver 12 crisp icons.",
          category: "NON_TECH",
          jobType: "BOUNTY",
          budgetAmount: "300",
          chainId: 8453,
          tokenSymbol: "USDC",
        }),
      })
    );
    const { opportunity: bounty } = await bountyRes.json();

    state.activeUser = TALENT_USER;
    const subRes = await postSubmission(
      new Request(`http://localhost/api/opportunities/${bounty.id}/submissions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer talent" },
        body: JSON.stringify({
          previewUrl: "data:image/png;base64,iVBORw0KGgo=",
          masterUrl: "https://github.com/raka/icons",
        }),
      }),
      { params: Promise.resolve({ id: bounty.id }) }
    );
    const { submission } = await subRes.json();

    state.activeUser = COMPANY_USER;
    const [winA, winB] = await Promise.all([
      postSelectWinner(
        new Request(`http://localhost/api/opportunities/${bounty.id}/select-winner`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer company" },
          body: JSON.stringify({ submissionId: submission.id }),
        }),
        { params: Promise.resolve({ id: bounty.id }) }
      ),
      postSelectWinner(
        new Request(`http://localhost/api/opportunities/${bounty.id}/select-winner`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer company" },
          body: JSON.stringify({ submissionId: submission.id }),
        }),
        { params: Promise.resolve({ id: bounty.id }) }
      ),
    ]);

    expect([winA.status, winB.status].sort()).toEqual([201, 409]);
    expect(state.invoices).toHaveLength(1);

    // 2. Parallel hire on a single active contract
    const contractRes = await postOpportunity(
      new Request("http://localhost/api/opportunities", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer company" },
        body: JSON.stringify({
          title: "Backend API Hardening",
          companyName: "Acme Labs",
          description: "Harden API routes and add regression tests.",
          category: "TECH",
          jobType: "CONTRACT",
          budgetAmount: "1000",
          chainId: 8453,
          tokenSymbol: "USDC",
        }),
      })
    );
    const { opportunity: contract } = await contractRes.json();

    state.activeUser = TALENT_USER;
    const propRes = await postProposal(
      new Request(`http://localhost/api/opportunities/${contract.id}/proposals`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer talent" },
        body: JSON.stringify({
          pitch: "Ready to implement full API hardening immediately.",
          portfolioUrl: "https://github.com/raka/security",
          proposedBudgetAmount: "1000",
        }),
      }),
      { params: Promise.resolve({ id: contract.id }) }
    );
    const { proposal } = await propRes.json();

    state.activeUser = COMPANY_USER;
    const [hireA, hireB] = await Promise.all([
      postHire(
        new Request(`http://localhost/api/opportunities/${contract.id}/hire`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer company" },
          body: JSON.stringify({ proposalId: proposal.id }),
        }),
        { params: Promise.resolve({ id: contract.id }) }
      ),
      postHire(
        new Request(`http://localhost/api/opportunities/${contract.id}/hire`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer company" },
          body: JSON.stringify({ proposalId: proposal.id }),
        }),
        { params: Promise.resolve({ id: contract.id }) }
      ),
    ]);

    expect([hireA.status, hireB.status].sort()).toEqual([201, 409]);
    expect(state.invoices).toHaveLength(2);
  });

  it("enforces deadlineAt on submissions & proposals (OFF-05) and supports bounty funds re-verification with timestamp (ON-04)", async () => {
    // Expired bounty and expired contract seeded directly
    state.opportunities.push(
      {
        id: "opp_expired_bounty",
        origin: "NATIVE",
        creatorId: COMPANY_USER.id,
        sourceName: "Hira",
        externalId: null,
        sourceUrl: null,
        title: "Expired Bounty",
        companyName: "Acme Labs",
        description: "Bounty past deadline.",
        category: "TECH",
        jobType: "BOUNTY",
        tags: [],
        compensationText: "500 USDC (Base)",
        budgetUnits: "500000000",
        fundsVerified: false,
        fundsVerifiedAt: null,
        deadlineAt: new Date(Date.now() - 60_000),
        publishedAt: new Date(),
        status: "ACTIVE",
        scrapedAt: new Date(),
      },
      {
        id: "opp_expired_contract",
        origin: "NATIVE",
        creatorId: COMPANY_USER.id,
        sourceName: "Hira",
        externalId: null,
        sourceUrl: null,
        title: "Expired Contract",
        companyName: "Acme Labs",
        description: "Contract past deadline.",
        category: "TECH",
        jobType: "CONTRACT",
        tags: [],
        compensationText: "1000 USDC",
        budgetUnits: "1000000000",
        fundsVerified: false,
        fundsVerifiedAt: null,
        deadlineAt: new Date(Date.now() - 60_000),
        publishedAt: new Date(),
        status: "ACTIVE",
        scrapedAt: new Date(),
      }
    );

    state.activeUser = TALENT_USER;
    const subExpiredRes = await postSubmission(
      new Request("http://localhost/api/opportunities/opp_expired_bounty/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer talent" },
        body: JSON.stringify({
          previewUrl: "data:image/png;base64,iVBORw0KGgo=",
          masterUrl: "https://github.com/raka/late-bounty",
        }),
      }),
      { params: Promise.resolve({ id: "opp_expired_bounty" }) }
    );
    expect(subExpiredRes.status).toBe(409);

    const propExpiredRes = await postProposal(
      new Request("http://localhost/api/opportunities/opp_expired_contract/proposals", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer talent" },
        body: JSON.stringify({
          pitch: "Submitting after deadline should be rejected.",
          portfolioUrl: "https://github.com/raka/late-contract",
          proposedBudgetAmount: "1000",
        }),
      }),
      { params: Promise.resolve({ id: "opp_expired_contract" }) }
    );
    expect(propExpiredRes.status).toBe(409);

    // Non-creator cannot re-verify funds -> 403
    const forbiddenVerify = await postVerifyFunds(
      new Request("http://localhost/api/opportunities/opp_expired_bounty/verify-funds", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer talent" },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: "opp_expired_bounty" }) }
    );
    expect(forbiddenVerify.status).toBe(403);

    // Creator re-verifies funds -> updates fundsVerified + fundsVerifiedAt timestamp
    state.activeUser = COMPANY_USER;
    const okVerify = await postVerifyFunds(
      new Request("http://localhost/api/opportunities/opp_expired_bounty/verify-funds", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer company" },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: "opp_expired_bounty" }) }
    );
    expect(okVerify.status).toBe(200);
    const verifyJson = await okVerify.json();
    expect(verifyJson.fundsVerified).toBe(true);
    expect(typeof verifyJson.fundsVerifiedAt).toBe("string");
    expect(state.opportunities[0]?.fundsVerified).toBe(true);
    expect(state.opportunities[0]?.fundsVerifiedAt).toBeInstanceOf(Date);
  });
});
