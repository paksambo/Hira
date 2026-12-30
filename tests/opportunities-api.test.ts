import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  invoices,
  milestones,
  opportunities,
  proposals,
  submissions,
  users,
} from "@/db/schema";
import { buildMilestoneHandoverAad, decryptHandover } from "@/lib/crypto";
import { resetRateLimiterForTests } from "@/lib/rate-limit";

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

      const matched = state.submissions.filter((s) => {
        if (params.length === 2) {
          return (
            (s.id === params[0] && s.opportunityId === params[1]) ||
            (s.opportunityId === params[0] && s.talentId === params[1])
          );
        }
        return s.opportunityId === params[0];
      });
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
      const matched = state.proposals.filter((p) => {
        if (params.length === 2) {
          return (
            (p.id === params[0] && p.opportunityId === params[1]) ||
            (p.opportunityId === params[0] && p.talentId === params[1])
          );
        }
        return p.opportunityId === params[0];
      });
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
        let limitVal: number | undefined;
        let offsetVal = 0;
        const resolveRows = () => {
          const rows = runSelect(tableName, fields, cond);
          const sliced = offsetVal > 0 ? rows.slice(offsetVal) : rows;
          return typeof limitVal === "number" ? sliced.slice(0, limitVal) : sliced;
        };
        const chain = {
          innerJoin: () => chain,
          leftJoin: () => chain,
          where: (c: unknown) => {
            cond = c;
            return chain;
          },
          groupBy: () => Promise.resolve(runSelect(tableName, fields, cond)),
          orderBy: () => chain,
          limit: (n: number) => {
            limitVal = n;
            return chain;
          },
          offset: (n: number) => {
            offsetVal = n;
            return chain;
          },
          then: (resolve: (val: unknown[]) => void) => resolve(resolveRows()),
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
  withRlsContext: async (
    _ctx: unknown,
    cb: (tx: unknown) => Promise<unknown>
  ) => cb(createMockDb()),
  queryHirerReputationRls: async (_tx: unknown, creatorIds: readonly string[]) =>
    creatorIds.map((cid) => {
      const totalBounties = state.opportunities.filter(
        (o) =>
          o.creatorId === cid && o.origin === "NATIVE" && o.jobType === "BOUNTY"
      ).length;
      const paidOppIds = new Set(
        state.submissions
          .filter((s) => {
            const opp = state.opportunities.find((o) => o.id === s.opportunityId);
            if (!opp || opp.creatorId !== cid || s.status !== "PAID") return false;
            if (s.talentId === opp.creatorId) return false;
            const creator = state.users.find((u) => u.id === opp.creatorId);
            const inv = state.invoices.find((i) => i.id === s.invoiceId);
            if (
              inv &&
              creator &&
              String(inv.recipientAddress ?? "").toLowerCase() ===
                creator.walletAddress.toLowerCase()
            ) {
              return false;
            }
            return true;
          })
          .map((s) => s.opportunityId)
      );
      return {
        creatorId: cid,
        totalBounties,
        paidCount: paidOppIds.size,
      };
    }),
  listOpportunitySubmissionsRls: async (_tx: unknown, opportunityId: string) => {
    const opp = state.opportunities.find((o) => o.id === opportunityId);
    if (!opp || opp.jobType !== "BOUNTY") return [];
    const viewerId = state.activeUser?.id ?? null;
    const isCreator = Boolean(viewerId && opp.creatorId === viewerId);
    return state.submissions
      .filter((s) => s.opportunityId === opportunityId)
      .map((s) => {
        const talent = state.users.find((u) => u.id === s.talentId);
        const inv = state.invoices.find((i) => i.id === s.invoiceId);
        const canSeePrivate = Boolean(
          isCreator || (viewerId && s.talentId === viewerId)
        );
        return {
          id: s.id,
          opportunityId: s.opportunityId,
          talentId: s.talentId,
          talentName: talent?.displayName ?? null,
          talentWalletAddress: canSeePrivate
            ? (talent?.walletAddress ?? null)
            : null,
          previewUrl: s.previewUrl,
          previewSummary: s.previewSummary ?? null,
          proofSha256: s.proofSha256,
          status: s.status,
          invoiceId: canSeePrivate ? (s.invoiceId ?? null) : null,
          invoiceSlug: canSeePrivate ? ((inv?.slug as string) ?? null) : null,
          createdAt: (s.createdAt as Date) ?? new Date(),
        };
      });
  },
  countOpportunitySubmissionsRls: async (_tx: unknown, opportunityId: string) =>
    state.submissions.filter((s) => s.opportunityId === opportunityId).length,
  countOpportunityProposalsRls: async (_tx: unknown, opportunityId: string) =>
    state.proposals.filter((p) => p.opportunityId === opportunityId).length,
  listOpportunityProposalsRls: async (_tx: unknown, opportunityId: string) => {
    const opp = state.opportunities.find((o) => o.id === opportunityId);
    const viewerId = state.activeUser?.id ?? null;
    if (!opp || !viewerId) return [];
    const isCreator = opp.creatorId === viewerId;
    const creator = state.users.find((u) => u.id === opp.creatorId);
    return state.proposals
      .filter(
        (p) =>
          p.opportunityId === opportunityId &&
          (isCreator || p.talentId === viewerId)
      )
      .map((p) => {
        const talent = state.users.find((u) => u.id === p.talentId);
        const inv = state.invoices.find((i) => i.id === p.invoiceId);
        const isHired = p.status === "HIRED";
        return {
          id: p.id,
          opportunityId: p.opportunityId,
          talentId: p.talentId,
          talentName: talent?.displayName ?? null,
          talentWalletAddress: talent?.walletAddress ?? "",
          talentEmail: isHired && isCreator ? (talent?.email ?? null) : null,
          talentTelegram:
            isHired && isCreator ? (talent?.telegramHandle ?? null) : null,
          creatorDisplayName:
            isHired && p.talentId === viewerId
              ? (creator?.displayName ?? null)
              : null,
          creatorEmail:
            isHired && p.talentId === viewerId ? (creator?.email ?? null) : null,
          creatorTelegram:
            isHired && p.talentId === viewerId
              ? (creator?.telegramHandle ?? null)
              : null,
          creatorWalletAddress:
            isHired && p.talentId === viewerId
              ? (creator?.walletAddress ?? null)
              : null,
          pitch: p.pitch,
          portfolioUrl: p.portfolioUrl,
          proposedBudgetUnits: p.proposedBudgetUnits,
          status: p.status,
          invoiceId: p.invoiceId ?? null,
          invoiceSlug: (inv?.slug as string) ?? null,
          createdAt: (p.createdAt as Date) ?? new Date(),
        };
      });
  },
  getCounterpartyPayoutProfileRls: async (
    _tx: unknown,
    opportunityId: string,
    talentId: string
  ) => {
    const opp = state.opportunities.find((o) => o.id === opportunityId);
    if (!opp || !state.activeUser || opp.creatorId !== state.activeUser.id) {
      return null;
    }
    const talent = state.users.find((u) => u.id === talentId);
    if (!talent) return null;
    const hasProposal = state.proposals.some(
      (p) => p.opportunityId === opportunityId && p.talentId === talentId
    );
    const hasSubmission = state.submissions.some(
      (s) => s.opportunityId === opportunityId && s.talentId === talentId
    );
    if (!hasProposal && !hasSubmission) return null;
    return {
      id: talent.id,
      displayName: talent.displayName,
      walletAddress: talent.walletAddress,
      defaultPayoutChainId: talent.defaultPayoutChainId,
      defaultPayoutToken: talent.defaultPayoutToken,
      email: hasProposal ? talent.email : null,
      telegramHandle: hasProposal ? talent.telegramHandle : null,
    };
  },
  isSameWalletAsOpportunityCreatorRls: async (
    _tx: unknown,
    opportunityId: string
  ) => {
    const opp = state.opportunities.find((o) => o.id === opportunityId);
    const viewerWallet = state.activeUser?.walletAddress?.toLowerCase();
    if (!opp || !opp.creatorId || !viewerWallet) return false;
    const creator = state.users.find((u) => u.id === opp.creatorId);
    return Boolean(
      creator?.walletAddress &&
        creator.walletAddress.toLowerCase() === viewerWallet
    );
  },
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

const proofOfFundsMock = vi.hoisted(() => ({
  verifyProofOfFunds: vi.fn(async (params: { requiredUnits: bigint | string; chainId: number }) => ({
    verified: true,
    balanceUnits: 1_000_000_000n,
    requiredUnits: BigInt(params.requiredUnits),
    chainId: params.chainId,
    tokenSymbol: "USDC",
  })),
}));

vi.mock("@/lib/proof-of-funds", () => ({
  verifyProofOfFunds: proofOfFundsMock.verifyProofOfFunds,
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
    resetRateLimiterForTests();
    proofOfFundsMock.verifyProofOfFunds.mockClear();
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
    const decrypted = decryptHandover(
      {
        ciphertext: milestone.handoverCiphertext as string,
        iv: milestone.handoverIv as string,
        authTag: milestone.handoverAuthTag as string,
      },
      { aad: buildMilestoneHandoverAad(milestone.id as string) }
    );
    expect(JSON.parse(decrypted)).toEqual({
      url: "https://github.com/raka/hira-icons",
      note: "Release tag v1.0",
    });

    // Cross-milestone ciphertext transplant fails AAD verification
    expect(() =>
      decryptHandover(
        {
          ciphertext: milestone.handoverCiphertext as string,
          iv: milestone.handoverIv as string,
          authTag: milestone.handoverAuthTag as string,
        },
        { aad: buildMilestoneHandoverAad("ms_other_record") }
      )
    ).toThrow();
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

  it("F-01 regression: hides bounty invoiceSlug, invoiceId, and talentWalletAddress from public and unrelated viewers", async () => {
    state.activeUser = COMPANY_USER;
    const createRes = await postOpportunity(
      new Request("http://localhost/api/opportunities", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer company" },
        body: JSON.stringify({
          title: "Private Deliverable Bounty",
          companyName: "Acme Labs",
          description: "Build a secure landing page kit.",
          category: "TECH",
          jobType: "BOUNTY",
          budgetAmount: "1000",
          chainId: 8453,
          tokenSymbol: "USDC",
        }),
      })
    );
    const { opportunity: opp } = await createRes.json();

    state.activeUser = TALENT_USER;
    const subRes = await postSubmission(
      new Request(`http://localhost/api/opportunities/${opp.id}/submissions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer talent" },
        body: JSON.stringify({
          previewUrl: "data:image/png;base64,iVBORw0KGgo=",
          masterUrl: "https://github.com/raka/secret-master",
          masterNote: "pw-1234",
        }),
      }),
      { params: Promise.resolve({ id: opp.id }) }
    );
    const { submission } = await subRes.json();

    state.activeUser = COMPANY_USER;
    const winRes = await postSelectWinner(
      new Request(`http://localhost/api/opportunities/${opp.id}/select-winner`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer company" },
        body: JSON.stringify({ submissionId: submission.id }),
      }),
      { params: Promise.resolve({ id: opp.id }) }
    );
    const { invoiceSlug } = await winRes.json();

    // Anonymous viewer -> invoiceSlug, invoiceId, talentWalletAddress MUST be null
    state.activeUser = null;
    const anonDetail = await (
      await getOpportunityDetail(
        new Request(`http://localhost/api/opportunities/${opp.id}`),
        { params: Promise.resolve({ id: opp.id }) }
      )
    ).json();
    expect(anonDetail.submissions[0].invoiceSlug).toBeNull();
    expect(anonDetail.submissions[0].invoiceId).toBeNull();
    expect(anonDetail.submissions[0].talentWalletAddress).toBeNull();

    // Unrelated third-party user -> MUST also be null
    state.activeUser = OTHER_USER;
    const otherDetail = await (
      await getOpportunityDetail(
        new Request(`http://localhost/api/opportunities/${opp.id}`, {
          headers: { Authorization: "Bearer other" },
        }),
        { params: Promise.resolve({ id: opp.id }) }
      )
    ).json();
    expect(otherDetail.submissions[0].invoiceSlug).toBeNull();
    expect(otherDetail.submissions[0].invoiceId).toBeNull();
    expect(otherDetail.submissions[0].talentWalletAddress).toBeNull();

    // Creator sees invoiceSlug
    state.activeUser = COMPANY_USER;
    const creatorDetail = await (
      await getOpportunityDetail(
        new Request(`http://localhost/api/opportunities/${opp.id}`, {
          headers: { Authorization: "Bearer company" },
        }),
        { params: Promise.resolve({ id: opp.id }) }
      )
    ).json();
    expect(creatorDetail.submissions[0].invoiceSlug).toBe(invoiceSlug);

    // Winning submission owner sees invoiceSlug
    state.activeUser = TALENT_USER;
    const winnerDetail = await (
      await getOpportunityDetail(
        new Request(`http://localhost/api/opportunities/${opp.id}`, {
          headers: { Authorization: "Bearer talent" },
        }),
        { params: Promise.resolve({ id: opp.id }) }
      )
    ).json();
    expect(winnerDetail.submissions[0].invoiceSlug).toBe(invoiceSlug);
  });

  it("F-03 regression: stores budget token/decimals, scales verify-funds and select-winner across decimals, and blocks cross-peg spoofing", async () => {
    state.activeUser = COMPANY_USER;

    // Reject mismatched compensationText ($5,000 USDC on an IDRX budget)
    const spoofLabelRes = await postOpportunity(
      new Request("http://localhost/api/opportunities", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer company" },
        body: JSON.stringify({
          title: "Misleading Label Bounty",
          companyName: "Acme Labs",
          description: "Testing cross-currency label validation.",
          category: "TECH",
          jobType: "BOUNTY",
          budgetAmount: "1000",
          chainId: 8453,
          tokenSymbol: "IDRX",
          compensationText: "$5,000 USDC",
        }),
      })
    );
    expect(spoofLabelRes.status).toBe(400);

    // Post $1,000 Base USDC bounty (6 decimals -> 1000000000)
    const createRes = await postOpportunity(
      new Request("http://localhost/api/opportunities", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer company" },
        body: JSON.stringify({
          title: "Base 1000 USDC Bounty",
          companyName: "Acme Labs",
          description: "Deliver production API security fixes.",
          category: "TECH",
          jobType: "BOUNTY",
          budgetAmount: "1000",
          chainId: 8453,
          tokenSymbol: "USDC",
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const { opportunity: opp } = await createRes.json();
    expect(opp.budgetUnits).toBe("1000000000");
    expect(opp.budgetChainId).toBe(8453);
    expect(opp.budgetTokenSymbol).toBe("USDC");
    expect(opp.budgetDecimals).toBe(6);

    // Verify funds with BSC USDC (18 decimals): requiredUnits MUST scale to 1000 * 10^18, NOT 1000000000!
    const bscVerifyRes = await postVerifyFunds(
      new Request(`http://localhost/api/opportunities/${opp.id}/verify-funds`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer company" },
        body: JSON.stringify({ chainId: 56, tokenSymbol: "USDC" }),
      }),
      { params: Promise.resolve({ id: opp.id }) }
    );
    expect(bscVerifyRes.status).toBe(200);
    expect(proofOfFundsMock.verifyProofOfFunds).toHaveBeenCalledWith(
      expect.objectContaining({
        chainId: 56,
        requiredUnits: 1_000_000_000_000_000_000_000n,
      })
    );

    // Cross-peg verify-funds (USD bounty vs IDR token IDRX) -> 400
    const idrxVerifyRes = await postVerifyFunds(
      new Request(`http://localhost/api/opportunities/${opp.id}/verify-funds`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer company" },
        body: JSON.stringify({ chainId: 8453, tokenSymbol: "IDRX" }),
      }),
      { params: Promise.resolve({ id: opp.id }) }
    );
    expect(idrxVerifyRes.status).toBe(400);

    // Submit entry as talent
    state.activeUser = TALENT_USER;
    const subRes = await postSubmission(
      new Request(`http://localhost/api/opportunities/${opp.id}/submissions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer talent" },
        body: JSON.stringify({
          previewUrl: "data:image/png;base64,iVBORw0KGgo=",
          masterUrl: "https://github.com/raka/security-fixes",
        }),
      }),
      { params: Promise.resolve({ id: opp.id }) }
    );
    const { submission } = await subRes.json();

    // Cross-peg select-winner (IDRX) -> 400
    state.activeUser = COMPANY_USER;
    const badWinRes = await postSelectWinner(
      new Request(`http://localhost/api/opportunities/${opp.id}/select-winner`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer company" },
        body: JSON.stringify({
          submissionId: submission.id,
          targetChainId: 8453,
          targetTokenSymbol: "IDRX",
        }),
      }),
      { params: Promise.resolve({ id: opp.id }) }
    );
    expect(badWinRes.status).toBe(400);

    // Same-peg select-winner to BSC USDC (18 decimals) -> scales payout to 1000 * 10^18
    const bscWinRes = await postSelectWinner(
      new Request(`http://localhost/api/opportunities/${opp.id}/select-winner`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer company" },
        body: JSON.stringify({
          submissionId: submission.id,
          targetChainId: 56,
          targetTokenSymbol: "USDC",
        }),
      }),
      { params: Promise.resolve({ id: opp.id }) }
    );
    expect(bscWinRes.status).toBe(201);
    const bscWinJson = await bscWinRes.json();
    expect(bscWinJson.invoice.targetChainId).toBe(56);
    expect(bscWinJson.invoice.targetTokenDecimals).toBe(18);
    expect(bscWinJson.invoice.totalAmountUnits).toBe("1000000000000000000000");

    // Legacy bounty row (null budgetChainId/budgetTokenSymbol/budgetDecimals) still scales Base 6 -> BSC 18
    state.opportunities.push({
      id: "opp_legacy_bounty",
      origin: "NATIVE",
      creatorId: COMPANY_USER.id,
      sourceName: "Hira",
      externalId: null,
      sourceUrl: null,
      title: "Legacy Base USDC Bounty",
      companyName: "Acme Labs",
      description: "Pre-migration bounty row without explicit denomination columns.",
      category: "TECH",
      jobType: "BOUNTY",
      tags: [],
      compensationText: "1000 USDC (Base)",
      budgetUnits: "1000000000",
      budgetChainId: null,
      budgetTokenSymbol: null,
      budgetDecimals: null,
      fundsVerified: false,
      fundsVerifiedAt: null,
      deadlineAt: null,
      publishedAt: new Date(),
      status: "ACTIVE",
      scrapedAt: new Date(),
    });
    state.activeUser = TALENT_USER;
    const legacySubRes = await postSubmission(
      new Request("http://localhost/api/opportunities/opp_legacy_bounty/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer talent" },
        body: JSON.stringify({
          previewUrl: "data:image/png;base64,iVBORw0KGgo=",
          masterUrl: "https://github.com/raka/legacy-fix",
        }),
      }),
      { params: Promise.resolve({ id: "opp_legacy_bounty" }) }
    );
    const { submission: legacySub } = await legacySubRes.json();

    state.activeUser = COMPANY_USER;
    const legacyWinRes = await postSelectWinner(
      new Request("http://localhost/api/opportunities/opp_legacy_bounty/select-winner", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer company" },
        body: JSON.stringify({
          submissionId: legacySub.id,
          targetChainId: 56,
          targetTokenSymbol: "USDC",
        }),
      }),
      { params: Promise.resolve({ id: "opp_legacy_bounty" }) }
    );
    expect(legacyWinRes.status).toBe(201);
    const legacyWinJson = await legacyWinRes.json();
    expect(legacyWinJson.invoice.totalAmountUnits).toBe("1000000000000000000000");

    // F-03 Bagian 2: Bounty compensationText cannot advertise a larger amount than budgetAmount ($5,000 USDC vs 1 USDC)
    const spoofAmountRes = await postOpportunity(
      new Request("http://localhost/api/opportunities", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer company" },
        body: JSON.stringify({
          title: "Misleading Amount Bounty",
          companyName: "Acme Labs",
          description: "Testing bounty amount label spoofing rejection.",
          category: "TECH",
          jobType: "BOUNTY",
          budgetAmount: "1",
          chainId: 8453,
          tokenSymbol: "USDC",
          compensationText: "$5,000 USDC",
        }),
      })
    );
    expect(spoofAmountRes.status).toBe(400);

    // F-03 Bagian 2: Legacy verify-funds ignores mutable user.defaultPayoutChainId (56) and scales from Base 6 -> BSC 18
    state.opportunities.push({
      id: "opp_legacy_verify",
      origin: "NATIVE",
      creatorId: COMPANY_USER.id,
      sourceName: "Hira",
      externalId: null,
      sourceUrl: null,
      title: "Legacy Verify Bounty",
      companyName: "Acme Labs",
      description: "Legacy bounty without chain in compensationText.",
      category: "TECH",
      jobType: "BOUNTY",
      tags: [],
      compensationText: "$1,000 USDC",
      budgetUnits: "1000000000",
      budgetChainId: null,
      budgetTokenSymbol: null,
      budgetDecimals: null,
      fundsVerified: false,
      fundsVerifiedAt: null,
      deadlineAt: null,
      publishedAt: new Date(),
      status: "ACTIVE",
      scrapedAt: new Date(),
    });
    state.activeUser = { ...COMPANY_USER, defaultPayoutChainId: 56 };
    const legacyVerifyRes = await postVerifyFunds(
      new Request("http://localhost/api/opportunities/opp_legacy_verify/verify-funds", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer company" },
        body: JSON.stringify({ chainId: 56, tokenSymbol: "USDC" }),
      }),
      { params: Promise.resolve({ id: "opp_legacy_verify" }) }
    );
    expect(legacyVerifyRes.status).toBe(200);
    expect(proofOfFundsMock.verifyProofOfFunds).toHaveBeenLastCalledWith(
      expect.objectContaining({
        chainId: 56,
        requiredUnits: 1_000_000_000_000_000_000_000n,
      })
    );
  });

  it("F-07 regression: blocks self-submission, self-proposal, duplicate proposals, and excessive bounty submissions", async () => {
    state.activeUser = COMPANY_USER;
    const bountyRes = await postOpportunity(
      new Request("http://localhost/api/opportunities", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer company" },
        body: JSON.stringify({
          title: "Integrity Test Bounty",
          companyName: "Acme Labs",
          description: "Testing self-submit and spam guards.",
          category: "TECH",
          jobType: "BOUNTY",
          budgetAmount: "200",
          chainId: 8453,
          tokenSymbol: "USDC",
        }),
      })
    );
    const { opportunity: bounty } = await bountyRes.json();

    // Creator self-submission -> 409
    const selfSubRes = await postSubmission(
      new Request(`http://localhost/api/opportunities/${bounty.id}/submissions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer company" },
        body: JSON.stringify({
          previewUrl: "data:image/png;base64,iVBORw0KGgo=",
          masterUrl: "https://github.com/acme/self-entry",
        }),
      }),
      { params: Promise.resolve({ id: bounty.id }) }
    );
    expect(selfSubRes.status).toBe(409);

    // Talent max 3 submissions per bounty; 4th -> 409
    state.activeUser = TALENT_USER;
    for (let i = 0; i < 3; i += 1) {
      const okSub = await postSubmission(
        new Request(`http://localhost/api/opportunities/${bounty.id}/submissions`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer talent" },
          body: JSON.stringify({
            previewUrl: "data:image/png;base64,iVBORw0KGgo=",
            masterUrl: `https://github.com/raka/entry-${i}`,
          }),
        }),
        { params: Promise.resolve({ id: bounty.id }) }
      );
      expect(okSub.status).toBe(201);
    }
    const fourthSub = await postSubmission(
      new Request(`http://localhost/api/opportunities/${bounty.id}/submissions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer talent" },
        body: JSON.stringify({
          previewUrl: "data:image/png;base64,iVBORw0KGgo=",
          masterUrl: "https://github.com/raka/entry-4",
        }),
      }),
      { params: Promise.resolve({ id: bounty.id }) }
    );
    expect(fourthSub.status).toBe(409);

    // Contract self-proposal & duplicate proposal -> 409
    state.activeUser = COMPANY_USER;
    const contractRes = await postOpportunity(
      new Request("http://localhost/api/opportunities", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer company" },
        body: JSON.stringify({
          title: "Integrity Test Contract",
          companyName: "Acme Labs",
          description: "Testing self-proposal and duplicate guards.",
          category: "TECH",
          jobType: "CONTRACT",
          budgetAmount: "800",
          chainId: 8453,
          tokenSymbol: "USDC",
        }),
      })
    );
    const { opportunity: contract } = await contractRes.json();

    const selfPropRes = await postProposal(
      new Request(`http://localhost/api/opportunities/${contract.id}/proposals`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer company" },
        body: JSON.stringify({
          pitch: "Trying to submit proposal to my own contract.",
          portfolioUrl: "https://github.com/acme/self",
          proposedBudgetAmount: "800",
        }),
      }),
      { params: Promise.resolve({ id: contract.id }) }
    );
    expect(selfPropRes.status).toBe(409);

    state.activeUser = TALENT_USER;
    const firstProp = await postProposal(
      new Request(`http://localhost/api/opportunities/${contract.id}/proposals`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer talent" },
        body: JSON.stringify({
          pitch: "First valid proposal for this contract.",
          portfolioUrl: "https://github.com/raka/first",
          proposedBudgetAmount: "800",
        }),
      }),
      { params: Promise.resolve({ id: contract.id }) }
    );
    expect(firstProp.status).toBe(201);

    const dupProp = await postProposal(
      new Request(`http://localhost/api/opportunities/${contract.id}/proposals`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer talent" },
        body: JSON.stringify({
          pitch: "Duplicate proposal for the same contract.",
          portfolioUrl: "https://github.com/raka/second",
          proposedBudgetAmount: "800",
        }),
      }),
      { params: Promise.resolve({ id: contract.id }) }
    );
    expect(dupProp.status).toBe(409);
  });

  it("F-07 deep hardening: blocks same-wallet sybil submit/propose/select/hire, per-bounty cap (50), concurrent races, and rate limits", async () => {
    const SAME_WALLET_ALT = {
      ...TALENT_USER,
      id: "user_company_alt",
      privyUserId: "did:privy:company_alt",
      walletAddress: COMPANY_USER.walletAddress,
      displayName: "Company Alt Account",
    };
    state.users.push(SAME_WALLET_ALT);

    state.activeUser = COMPANY_USER;
    const bountyRes = await postOpportunity(
      new Request("http://localhost/api/opportunities", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer company" },
        body: JSON.stringify({
          title: "Deep F-07 Bounty",
          companyName: "Acme Labs",
          description: "Testing same-wallet sybil, per-bounty cap, and concurrent race guards.",
          category: "TECH",
          jobType: "BOUNTY",
          budgetAmount: "400",
          chainId: 8453,
          tokenSymbol: "USDC",
        }),
      })
    );
    const { opportunity: bounty } = await bountyRes.json();

    // Same-wallet alternate account cannot submit to creator's bounty -> 409
    state.activeUser = SAME_WALLET_ALT;
    const sameWalletSub = await postSubmission(
      new Request(`http://localhost/api/opportunities/${bounty.id}/submissions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer alt" },
        body: JSON.stringify({
          previewUrl: "data:image/png;base64,iVBORw0KGgo=",
          masterUrl: "https://github.com/acme/sybil-entry",
        }),
      }),
      { params: Promise.resolve({ id: bounty.id }) }
    );
    expect(sameWalletSub.status).toBe(409);

    // Defensive check: even if a same-wallet submission exists, select-winner rejects -> 409
    state.submissions.push({
      id: "sub_sybil_seeded",
      opportunityId: bounty.id,
      talentId: SAME_WALLET_ALT.id,
      previewUrl: "data:image/png;base64,iVBORw0KGgo=",
      previewSummary: null,
      masterCiphertext: "c",
      masterIv: "i",
      masterAuthTag: "t",
      proofSha256: "a".repeat(64),
      status: "SUBMITTED",
      invoiceId: null,
      createdAt: new Date(),
    });
    state.activeUser = COMPANY_USER;
    const sybilWin = await postSelectWinner(
      new Request(`http://localhost/api/opportunities/${bounty.id}/select-winner`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer company" },
        body: JSON.stringify({ submissionId: "sub_sybil_seeded" }),
      }),
      { params: Promise.resolve({ id: bounty.id }) }
    );
    expect(sybilWin.status).toBe(409);

    // Parallel submissions from same user serialize via in-flight guard -> [201, 409]
    state.activeUser = TALENT_USER;
    const [raceSubA, raceSubB] = await Promise.all([
      postSubmission(
        new Request(`http://localhost/api/opportunities/${bounty.id}/submissions`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer talent" },
          body: JSON.stringify({
            previewUrl: "data:image/png;base64,iVBORw0KGgo=",
            masterUrl: "https://github.com/raka/race-a",
          }),
        }),
        { params: Promise.resolve({ id: bounty.id }) }
      ),
      postSubmission(
        new Request(`http://localhost/api/opportunities/${bounty.id}/submissions`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer talent" },
          body: JSON.stringify({
            previewUrl: "data:image/png;base64,iVBORw0KGgo=",
            masterUrl: "https://github.com/raka/race-b",
          }),
        }),
        { params: Promise.resolve({ id: bounty.id }) }
      ),
    ]);
    expect([raceSubA.status, raceSubB.status].sort()).toEqual([201, 409]);

    // Per-bounty total cap (50 submissions across users) -> 51st rejected with 409
    while (state.submissions.filter((s) => s.opportunityId === bounty.id).length < 50) {
      state.submissions.push({
        id: `sub_fill_${state.submissions.length}`,
        opportunityId: bounty.id,
        talentId: `user_other_${state.submissions.length}`,
        previewUrl: "data:image/png;base64,iVBORw0KGgo=",
        previewSummary: null,
        masterCiphertext: "c",
        masterIv: "i",
        masterAuthTag: "t",
        proofSha256: "b".repeat(64),
        status: "SUBMITTED",
        invoiceId: null,
        createdAt: new Date(),
      });
    }
    state.activeUser = OTHER_USER;
    const capExceededSub = await postSubmission(
      new Request(`http://localhost/api/opportunities/${bounty.id}/submissions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer other" },
        body: JSON.stringify({
          previewUrl: "data:image/png;base64,iVBORw0KGgo=",
          masterUrl: "https://github.com/other/entry-51",
        }),
      }),
      { params: Promise.resolve({ id: bounty.id }) }
    );
    expect(capExceededSub.status).toBe(409);

    // Contract: same-wallet self-proposal, same-wallet hire, and parallel duplicate proposal race
    state.activeUser = COMPANY_USER;
    const contractRes = await postOpportunity(
      new Request("http://localhost/api/opportunities", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer company" },
        body: JSON.stringify({
          title: "Deep F-07 Contract",
          companyName: "Acme Labs",
          description: "Testing same-wallet proposal/hire and concurrent proposal race.",
          category: "TECH",
          jobType: "CONTRACT",
          budgetAmount: "900",
          chainId: 8453,
          tokenSymbol: "USDC",
        }),
      })
    );
    const { opportunity: contract } = await contractRes.json();

    state.activeUser = SAME_WALLET_ALT;
    const sybilProp = await postProposal(
      new Request(`http://localhost/api/opportunities/${contract.id}/proposals`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer alt" },
        body: JSON.stringify({
          pitch: "Same wallet alternate account trying to propose.",
          portfolioUrl: "https://github.com/acme/alt-portfolio",
          proposedBudgetAmount: "900",
        }),
      }),
      { params: Promise.resolve({ id: contract.id }) }
    );
    expect(sybilProp.status).toBe(409);

    // Defensive check: seeded same-wallet proposal cannot be hired -> 409
    state.proposals.push({
      id: "prop_sybil_seeded",
      opportunityId: contract.id,
      talentId: SAME_WALLET_ALT.id,
      pitch: "Seeded sybil proposal.",
      portfolioUrl: "https://github.com/acme/alt",
      proposedBudgetUnits: "900000000",
      status: "PENDING",
      invoiceId: null,
      createdAt: new Date(),
    });
    state.activeUser = COMPANY_USER;
    const sybilHire = await postHire(
      new Request(`http://localhost/api/opportunities/${contract.id}/hire`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer company" },
        body: JSON.stringify({ proposalId: "prop_sybil_seeded" }),
      }),
      { params: Promise.resolve({ id: contract.id }) }
    );
    expect(sybilHire.status).toBe(409);

    // Parallel duplicate proposals from the same talent -> [201, 409]
    state.activeUser = TALENT_USER;
    const [racePropA, racePropB] = await Promise.all([
      postProposal(
        new Request(`http://localhost/api/opportunities/${contract.id}/proposals`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer talent" },
          body: JSON.stringify({
            pitch: "Concurrent proposal attempt A for contract.",
            portfolioUrl: "https://github.com/raka/race-prop-a",
            proposedBudgetAmount: "900",
          }),
        }),
        { params: Promise.resolve({ id: contract.id }) }
      ),
      postProposal(
        new Request(`http://localhost/api/opportunities/${contract.id}/proposals`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer talent" },
          body: JSON.stringify({
            pitch: "Concurrent proposal attempt B for contract.",
            portfolioUrl: "https://github.com/raka/race-prop-b",
            proposedBudgetAmount: "900",
          }),
        }),
        { params: Promise.resolve({ id: contract.id }) }
      ),
    ]);
    expect([racePropA.status, racePropB.status].sort()).toEqual([201, 409]);

    // Per-user rate limit on POST /api/opportunities (10/min -> 11th returns 429)
    resetRateLimiterForTests();
    state.activeUser = COMPANY_USER;
    let lastStatus = 201;
    for (let i = 0; i < 11; i += 1) {
      const res = await postOpportunity(
        new Request("http://localhost/api/opportunities", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer company" },
          body: JSON.stringify({
            title: `Rate Limit Test Bounty ${i}`,
            companyName: "Acme Labs",
            description: "Checking authenticated write rate limit.",
            category: "TECH",
            jobType: "BOUNTY",
            budgetAmount: "100",
            chainId: 8453,
            tokenSymbol: "USDC",
          }),
        })
      );
      lastStatus = res.status;
    }
    expect(lastStatus).toBe(429);
  });

  it("paginates GET /api/opportunities with limit, offset, hasMore, and nextOffset", async () => {
    for (let i = 1; i <= 5; i += 1) {
      state.opportunities.push({
        id: `opp_page_${i}`,
        origin: "EXTERNAL",
        creatorId: null,
        sourceName: "RemoteOK",
        sourceUrl: `https://remoteok.com/jobs/${i}`,
        title: `Remote Role ${i}`,
        companyName: `Company ${i}`,
        description: "Paginated listing test.",
        category: "TECH",
        jobType: "REMOTE",
        tags: ["TypeScript"],
        compensationText: "$100k",
        budgetUnits: null,
        fundsVerified: false,
        deadlineAt: null,
        publishedAt: new Date(`2026-12-0${i}T00:00:00Z`),
        status: "ACTIVE",
        scrapedAt: new Date(`2026-12-0${i}T00:00:00Z`),
      });
    }

    const page1Res = await getOpportunities(
      new Request("http://localhost/api/opportunities?limit=2&offset=0")
    );
    expect(page1Res.status).toBe(200);
    const page1 = await page1Res.json();
    expect(page1.opportunities).toHaveLength(2);
    expect(page1.hasMore).toBe(true);
    expect(page1.nextOffset).toBe(2);

    const page2Res = await getOpportunities(
      new Request("http://localhost/api/opportunities?limit=2&offset=2")
    );
    expect(page2Res.status).toBe(200);
    const page2 = await page2Res.json();
    expect(page2.opportunities).toHaveLength(2);
    expect(page2.hasMore).toBe(true);
    expect(page2.nextOffset).toBe(4);

    const page3Res = await getOpportunities(
      new Request("http://localhost/api/opportunities?limit=2&offset=4")
    );
    expect(page3Res.status).toBe(200);
    const page3 = await page3Res.json();
    expect(page3.opportunities).toHaveLength(1);
    expect(page3.hasMore).toBe(false);
    expect(page3.nextOffset).toBeNull();
  });
});
