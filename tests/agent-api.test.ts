import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as dbModule from "@/db";
import type { AgentApiKey, User } from "@/db/schema";
import * as authModule from "@/lib/auth";
import * as agentAuthModule from "@/lib/agent-auth";
import {
  AgentAuthError,
  authenticateAgentRequest,
  generateAgentApiKey,
} from "@/lib/agent-auth";
import { sha256Hex } from "@/lib/crypto";
import { resetRateLimiterForTests } from "@/lib/rate-limit";
import * as urlSafetyModule from "@/lib/url-safety";
import { PATCH as patchProfile } from "@/app/api/settings/profile/route";
import { POST as postTelegram } from "@/app/api/settings/telegram/route";
import {
  GET as getAgentKeys,
  POST as postAgentKey,
} from "@/app/api/settings/agent-keys/route";
import { DELETE as deleteAgentKey } from "@/app/api/settings/agent-keys/[id]/route";
import { GET as getAgentOpportunities } from "@/app/api/agent/opportunities/route";
import {
  GET as getAgentInvoices,
  POST as postAgentInvoice,
} from "@/app/api/agent/invoices/route";
import { POST as postAgentProposal } from "@/app/api/agent/proposals/route";

const SAMPLE_USER: User = {
  id: "user_1",
  privyUserId: "did:privy:user_1",
  walletAddress: "0x1111111111111111111111111111111111111111",
  displayName: "Nadia Kusuma",
  defaultMode: "TALENT",
  onboardingCompleted: true,
  defaultPayoutChainId: 8453,
  defaultPayoutToken: "USDC",
  email: "nadia@example.com",
  telegramHandle: "nadia_dev",
  telegramChatId: null,
  telegramLinkToken: null,
  telegramLinkTokenExpiresAt: null,
  createdAt: new Date("2026-12-01T00:00:00Z"),
};

function makeSelectChain(rows: unknown[]) {
  const chain: Record<string, unknown> = {
    from: vi.fn(() => chain),
    innerJoin: vi.fn(() => chain),
    leftJoin: vi.fn(() => chain),
    where: vi.fn(() => chain),
    orderBy: vi.fn(() => chain),
    limit: vi.fn(async () => rows),
    then: (resolve: (val: unknown[]) => void) =>
      Promise.resolve(rows).then(resolve),
  };
  return chain;
}

describe("Agent Auth & Settings/Agent API (T-20)", () => {
  const prevEncKey = process.env.HANDOVER_ENCRYPTION_KEY;

  beforeEach(() => {
    resetRateLimiterForTests();
    process.env.HANDOVER_ENCRYPTION_KEY = "a".repeat(64);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (prevEncKey === undefined) {
      delete process.env.HANDOVER_ENCRYPTION_KEY;
    } else {
      process.env.HANDOVER_ENCRYPTION_KEY = prevEncKey;
    }
  });

  it("generates unique hira_sk_ keys with matching SHA-256 hash", () => {
    const first = generateAgentApiKey();
    const second = generateAgentApiKey();

    expect(first.plainKey.startsWith("hira_sk_")).toBe(true);
    expect(first.prefix).toBe(first.plainKey.slice(0, 16));
    expect(first.keyHash).toBe(sha256Hex(first.plainKey));
    expect(first.plainKey).not.toBe(second.plainKey);
    expect(first.keyHash).not.toBe(second.keyHash);
  });

  it("authenticates valid Bearer key, updates lastUsedAt, and rejects missing/revoked/unscoped keys", async () => {
    const generated = generateAgentApiKey();
    const activeKey: AgentApiKey = {
      id: "key_1",
      userId: SAMPLE_USER.id,
      name: "Research Bot",
      keyPrefix: generated.prefix,
      keyHash: generated.keyHash,
      scopes: ["opportunities:read", "invoices:read"],
      lastUsedAt: null,
      revokedAt: null,
      createdAt: new Date("2026-12-20T00:00:00Z"),
    };

    const updateWhere = vi.fn(async () => []);
    const updateSet = vi.fn(() => ({ where: updateWhere }));

    vi.spyOn(dbModule, "getDb").mockReturnValue({
      select: vi
        .fn()
        .mockImplementationOnce(() => makeSelectChain([activeKey]))
        .mockImplementationOnce(() => makeSelectChain([SAMPLE_USER])),
      update: vi.fn(() => ({ set: updateSet })),
    } as unknown as ReturnType<typeof dbModule.getDb>);

    const req = new Request("http://localhost/api/agent/opportunities", {
      headers: { Authorization: `Bearer ${generated.plainKey}` },
    });

    const ctx = await authenticateAgentRequest(req, "opportunities:read");
    expect(ctx.user.id).toBe(SAMPLE_USER.id);
    expect(ctx.apiKey.id).toBe("key_1");
    expect(ctx.apiKey.lastUsedAt).toBeInstanceOf(Date);
    expect(updateSet).toHaveBeenCalledTimes(1);

    // Missing token -> 401
    await expect(
      authenticateAgentRequest(
        new Request("http://localhost/api/agent/opportunities"),
        "opportunities:read"
      )
    ).rejects.toMatchObject({ status: 401 });

    // Non-hira_sk_ token -> 401
    await expect(
      authenticateAgentRequest(
        new Request("http://localhost/api/agent/opportunities", {
          headers: { Authorization: "Bearer not_a_hira_key" },
        }),
        "opportunities:read"
      )
    ).rejects.toMatchObject({ status: 401 });

    // Revoked key -> 401
    vi.spyOn(dbModule, "getDb").mockReturnValue({
      select: vi.fn(() =>
        makeSelectChain([{ ...activeKey, revokedAt: new Date() }])
      ),
    } as unknown as ReturnType<typeof dbModule.getDb>);

    await expect(
      authenticateAgentRequest(req, "opportunities:read")
    ).rejects.toMatchObject({ status: 401 });

    // Missing required scope -> 403
    vi.spyOn(dbModule, "getDb").mockReturnValue({
      select: vi.fn(() => makeSelectChain([activeKey])),
    } as unknown as ReturnType<typeof dbModule.getDb>);

    await expect(
      authenticateAgentRequest(req, "invoices:write")
    ).rejects.toMatchObject({ status: 403 });
  });

  it("updates profile defaults via PATCH /api/settings/profile and rejects unsupported chain/token", async () => {
    vi.spyOn(authModule, "getOrCreateAuthenticatedUser").mockResolvedValue(
      SAMPLE_USER
    );

    const updatedUser: User = {
      ...SAMPLE_USER,
      displayName: "Nadia Studio",
      defaultMode: "COMPANY",
      defaultPayoutChainId: 42161,
      defaultPayoutToken: "USDT",
    };

    const returning = vi.fn(async () => [updatedUser]);
    const where = vi.fn(() => ({ returning }));
    const set = vi.fn(() => ({ where }));
    vi.spyOn(dbModule, "getDb").mockReturnValue({
      update: vi.fn(() => ({ set })),
    } as unknown as ReturnType<typeof dbModule.getDb>);

    const okRes = await patchProfile(
      new Request("http://localhost/api/settings/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: "Nadia Studio",
          defaultMode: "COMPANY",
          defaultPayoutChainId: 42161,
          defaultPayoutToken: "USDT",
        }),
      })
    );
    expect(okRes.status).toBe(200);
    const okJson = (await okRes.json()) as { user: { displayName: string; defaultMode: string } };
    expect(okJson.user.displayName).toBe("Nadia Studio");
    expect(okJson.user.defaultMode).toBe("COMPANY");

    // IDRX is not supported on Ethereum (1)
    const badRes = await patchProfile(
      new Request("http://localhost/api/settings/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          defaultPayoutChainId: 1,
          defaultPayoutToken: "IDRX",
        }),
      })
    );
    expect(badRes.status).toBe(400);
  });

  it("generates Telegram link token and returns t.me link/command via POST /api/settings/telegram", async () => {
    vi.spyOn(authModule, "getOrCreateAuthenticatedUser").mockResolvedValue(
      SAMPLE_USER
    );
    const where = vi.fn(async () => []);
    const set = vi.fn(() => ({ where }));
    vi.spyOn(dbModule, "getDb").mockReturnValue({
      update: vi.fn(() => ({ set })),
    } as unknown as ReturnType<typeof dbModule.getDb>);

    const res = await postTelegram(
      new Request("http://localhost/api/settings/telegram", { method: "POST" })
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      token: string;
      deepLink: string;
      command: string;
      expiresAt: string;
    };
    expect(json.token.length).toBe(24);
    expect(json.deepLink).toContain(`start=${json.token}`);
    expect(json.command).toBe(`/start ${json.token}`);
    expect(Date.parse(json.expiresAt)).toBeGreaterThan(Date.now());
  });

  it("lists, creates (1-time plainKey), and revokes agent API keys without leaking keyHash", async () => {
    vi.spyOn(authModule, "getOrCreateAuthenticatedUser").mockResolvedValue(
      SAMPLE_USER
    );

    const safeRow = {
      id: "key_1",
      name: "CLI Bot",
      keyPrefix: "hira_sk_12345678",
      scopes: ["opportunities:read"],
      lastUsedAt: null,
      revokedAt: null,
      createdAt: new Date("2026-12-23T00:00:00Z"),
    };

    // GET list
    vi.spyOn(dbModule, "getDb").mockReturnValue({
      select: vi.fn(() => makeSelectChain([safeRow])),
    } as unknown as ReturnType<typeof dbModule.getDb>);

    const listRes = await getAgentKeys(
      new Request("http://localhost/api/settings/agent-keys")
    );
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as { keys: Array<Record<string, unknown>> };
    expect(listJson.keys).toHaveLength(1);
    expect(listJson.keys[0]?.keyHash).toBeUndefined();

    // POST create
    const insertReturning = vi.fn(async () => [safeRow]);
    const insertValues = vi.fn(() => ({ returning: insertReturning }));
    vi.spyOn(dbModule, "getDb").mockReturnValue({
      select: vi.fn(() => makeSelectChain([])),
      insert: vi.fn(() => ({ values: insertValues })),
    } as unknown as ReturnType<typeof dbModule.getDb>);

    const createRes = await postAgentKey(
      new Request("http://localhost/api/settings/agent-keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "CLI Bot",
          scopes: ["opportunities:read"],
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const createJson = (await createRes.json()) as {
      plainKey: string;
      key: Record<string, unknown>;
    };
    expect(createJson.plainKey.startsWith("hira_sk_")).toBe(true);
    expect(createJson.key.keyHash).toBeUndefined();

    // DELETE revoke
    const revokedRow = { ...safeRow, revokedAt: new Date("2026-12-23T01:00:00Z") };
    const revokeReturning = vi.fn(async () => [revokedRow]);
    const revokeWhere = vi.fn(() => ({ returning: revokeReturning }));
    const revokeSet = vi.fn(() => ({ where: revokeWhere }));

    vi.spyOn(dbModule, "getDb").mockReturnValue({
      select: vi.fn(() => makeSelectChain([safeRow])),
      update: vi.fn(() => ({ set: revokeSet })),
    } as unknown as ReturnType<typeof dbModule.getDb>);

    const revokeRes = await deleteAgentKey(
      new Request("http://localhost/api/settings/agent-keys/key_1", {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: "key_1" }) }
    );
    expect(revokeRes.status).toBe(200);
    const revokeJson = (await revokeRes.json()) as {
      revoked: boolean;
      key: { revokedAt: string | null };
    };
    expect(revokeJson.revoked).toBe(true);
    expect(revokeJson.key.revokedAt).toBeTruthy();
  });

  it("enforces agent scope on GET /api/agent/opportunities and returns active rows", async () => {
    vi.spyOn(agentAuthModule, "authenticateAgentRequest").mockRejectedValueOnce(
      new AgentAuthError("API key lacks required scope: opportunities:read.", 403)
    );

    const forbiddenRes = await getAgentOpportunities(
      new Request("http://localhost/api/agent/opportunities")
    );
    expect(forbiddenRes.status).toBe(403);

    vi.spyOn(agentAuthModule, "authenticateAgentRequest").mockResolvedValueOnce({
      user: SAMPLE_USER,
      apiKey: {
        id: "key_1",
        userId: SAMPLE_USER.id,
        name: "Bot",
        keyPrefix: "hira_sk_1234",
        keyHash: "hash",
        scopes: ["opportunities:read"],
        lastUsedAt: new Date(),
        revokedAt: null,
        createdAt: new Date(),
      },
    });

    vi.spyOn(dbModule, "getDb").mockReturnValue({
      select: vi.fn(() =>
        makeSelectChain([
          {
            id: "opp_1",
            origin: "NATIVE",
            sourceName: "Hira",
            sourceUrl: null,
            title: "TypeScript API Review",
            companyName: "Northstar",
            description: "Audit API endpoints",
            category: "TECH",
            jobType: "CONTRACT",
            tags: ["typescript"],
            compensationText: "$1,000 USDC",
            budgetUnits: "1000000000",
            fundsVerified: true,
            deadlineAt: null,
            publishedAt: new Date("2026-12-22T00:00:00Z"),
            status: "ACTIVE",
          },
        ])
      ),
    } as unknown as ReturnType<typeof dbModule.getDb>);

    const okRes = await getAgentOpportunities(
      new Request("http://localhost/api/agent/opportunities?category=TECH")
    );
    expect(okRes.status).toBe(200);
    const json = (await okRes.json()) as {
      opportunities: Array<{ id: string }>;
      agentContext: { mode: string; untrustedFieldsWarning?: string };
    };
    expect(json.opportunities).toHaveLength(1);
    expect(json.agentContext.mode).toBe("READ_AND_DRAFT_ONLY");
    expect(json.agentContext.untrustedFieldsWarning).toContain("untrusted data");
  });

  it("drafts invoices with BigInt amounts, URL safety, encrypted handover, and returns /pay/[slug]", async () => {
    vi.spyOn(agentAuthModule, "authenticateAgentRequest").mockResolvedValue({
      user: SAMPLE_USER,
      apiKey: {
        id: "key_1",
        userId: SAMPLE_USER.id,
        name: "Bot",
        keyPrefix: "hira_sk_1234",
        keyHash: "hash",
        scopes: ["invoices:read", "invoices:write"],
        lastUsedAt: new Date(),
        revokedAt: null,
        createdAt: new Date(),
      },
    });

    // Reject unallowlisted URL
    vi.spyOn(urlSafetyModule, "verifySafeUrl").mockResolvedValueOnce({
      safe: false,
      reason: "DOMAIN_NOT_ALLOWLISTED",
    });

    const unsafeRes = await postAgentInvoice(
      new Request("http://localhost/api/agent/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Design Deliverable",
          targetChainId: 8453,
          targetTokenSymbol: "USDC",
          paymentType: "FULL",
          amount: "500",
          handoverUrl: "https://evil.example/file.zip",
        }),
      })
    );
    expect(unsafeRes.status).toBe(400);

    // F-04 Bagian 2: FULL invoice with pending safety scan must return 503 (retryable)
    vi.spyOn(urlSafetyModule, "verifySafeUrl").mockResolvedValueOnce({
      safe: false,
      scanStatus: "SUBMITTED_FOR_SCAN",
      reason: "SAFETY_SCAN_PENDING",
    });
    const pendingRes = await postAgentInvoice(
      new Request("http://localhost/api/agent/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Pending Scan Deliverable",
          targetChainId: 8453,
          targetTokenSymbol: "USDC",
          paymentType: "FULL",
          amount: "500",
          handoverUrl: "https://github.com/org/new-link?v=2",
        }),
      })
    );
    expect(pendingRes.status).toBe(503);

    // Valid milestone draft invoice
    vi.spyOn(urlSafetyModule, "verifySafeUrl").mockResolvedValueOnce({
      safe: true,
      normalizedUrl: "https://figma.com/file/abc",
      scanStatus: "ALLOWLIST_ONLY",
    });

    let insertedInvoiceValues: Record<string, unknown> | undefined;
    let insertedMilestonesValues: Array<Record<string, unknown>> | undefined;

    vi.spyOn(dbModule, "getDb").mockReturnValue({
      insert: vi.fn(() => ({
        values: vi.fn((vals: unknown) => {
          if (Array.isArray(vals)) {
            insertedMilestonesValues = vals as Array<Record<string, unknown>>;
            return Promise.resolve([]);
          }
          insertedInvoiceValues = vals as Record<string, unknown>;
          return {
            returning: vi.fn(async () => [vals]),
          };
        }),
      })),
      batch: vi.fn(async (queries: Promise<unknown>[]) => Promise.all(queries)),
    } as unknown as ReturnType<typeof dbModule.getDb>);

    const okRes = await postAgentInvoice(
      new Request("http://localhost/api/agent/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "UI System Build",
          targetChainId: 8453,
          targetTokenSymbol: "USDC",
          paymentType: "MILESTONE",
          milestones: [
            { title: "Phase 1", amount: "250.50" },
            {
              title: "Phase 2",
              amount: "749.50",
              handoverUrl: "https://figma.com/file/abc",
            },
          ],
        }),
      })
    );
    expect(okRes.status).toBe(201);
    const okJson = (await okRes.json()) as {
      paymentUrl: string;
      executionMode: string;
      invoice: { totalAmountUnits: string };
    };
    expect(okJson.paymentUrl.startsWith("/pay/")).toBe(true);
    expect(okJson.executionMode).toBe("HUMAN_SIGN_REQUIRED");
    expect(okJson.invoice.totalAmountUnits).toBe("1000000000");
    expect(insertedInvoiceValues?.totalAmountUnits).toBe("1000000000");
    expect(insertedMilestonesValues?.[0]?.status).toBe("AWAITING_PAYMENT");
    expect(insertedMilestonesValues?.[1]?.status).toBe("LOCKED");
    expect(insertedMilestonesValues?.[1]?.handoverCiphertext).toBeTruthy();

    // F-05 regression: third-party recipientAddress is blocked (prevents prompt-injection payable planting)
    const thirdPartyRes = await postAgentInvoice(
      new Request("http://localhost/api/agent/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Attacker Planted Invoice",
          recipientAddress: "0x9999999999999999999999999999999999999999",
          targetChainId: 8453,
          targetTokenSymbol: "USDC",
          paymentType: "FULL",
          amount: "5000",
        }),
      })
    );
    expect(thirdPartyRes.status).toBe(403);
    const thirdPartyJson = (await thirdPartyRes.json()) as { code?: string };
    expect(thirdPartyJson.code).toBe("THIRD_PARTY_RECIPIENT_BLOCKED");

    // GET /api/agent/invoices omits encrypted ciphertext and redacts bearer slug on handover invoices (F-05)
    vi.spyOn(dbModule, "getDb").mockReturnValue({
      select: vi
        .fn()
        .mockImplementationOnce(() =>
          makeSelectChain([
            {
              id: "inv_1",
              slug: "slug_1",
              creatorId: SAMPLE_USER.id,
              opportunityId: null,
              mode: "INVOICE",
              paymentType: "FULL",
              title: "UI System Build",
              description: null,
              recipientAddress: SAMPLE_USER.walletAddress,
              targetChainId: 8453,
              targetTokenAddress: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
              targetTokenSymbol: "USDC",
              targetTokenDecimals: 6,
              totalAmountUnits: "1000000000",
              status: "AWAITING_PAYMENT",
              expiresAt: new Date("2026-12-30T00:00:00Z"),
              createdAt: new Date("2026-12-23T00:00:00Z"),
            },
            {
              id: "inv_2",
              slug: "slug_no_handover",
              creatorId: SAMPLE_USER.id,
              opportunityId: null,
              mode: "INVOICE",
              paymentType: "FULL",
              title: "Consulting Retainer",
              description: null,
              recipientAddress: SAMPLE_USER.walletAddress,
              targetChainId: 8453,
              targetTokenAddress: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
              targetTokenSymbol: "USDC",
              targetTokenDecimals: 6,
              totalAmountUnits: "500000000",
              status: "AWAITING_PAYMENT",
              expiresAt: new Date("2026-12-30T00:00:00Z"),
              createdAt: new Date("2026-12-23T00:00:00Z"),
            },
          ])
        )
        .mockImplementationOnce(() =>
          makeSelectChain([
            {
              id: "ms_1",
              invoiceId: "inv_1",
              sequenceOrder: 1,
              title: "Phase 1",
              amountUnits: "1000000000",
              status: "AWAITING_PAYMENT",
              hasHandover: true,
              unlockedAt: null,
            },
            {
              id: "ms_2",
              invoiceId: "inv_2",
              sequenceOrder: 1,
              title: "Retainer",
              amountUnits: "500000000",
              status: "AWAITING_PAYMENT",
              hasHandover: false,
              unlockedAt: null,
            },
          ])
        ),
    } as unknown as ReturnType<typeof dbModule.getDb>);

    const getRes = await getAgentInvoices(
      new Request("http://localhost/api/agent/invoices")
    );
    expect(getRes.status).toBe(200);
    const getJson = (await getRes.json()) as {
      invoices: Array<{
        id: string;
        slug: string | null;
        paymentUrl: string | null;
        handoverProtected?: boolean;
        milestones: Array<Record<string, unknown>>;
      }>;
    };
    // Handover-bearing invoice redacts bearer checkout slug so invoices:read cannot read unlocked handovers
    expect(getJson.invoices[0]?.slug).toBeNull();
    expect(getJson.invoices[0]?.paymentUrl).toBeNull();
    expect(getJson.invoices[0]?.handoverProtected).toBe(true);
    expect(getJson.invoices[0]?.milestones[0]?.handoverCiphertext).toBeUndefined();
    // Non-handover invoice preserves paymentUrl
    expect(getJson.invoices[1]?.slug).toBe("slug_no_handover");
    expect(getJson.invoices[1]?.paymentUrl).toBe("/pay/slug_no_handover");
    expect(getJson.invoices[1]?.handoverProtected).toBe(false);
  });

  it("submits proposal on active Native Contract via POST /api/agent/proposals", async () => {
    vi.spyOn(agentAuthModule, "authenticateAgentRequest").mockResolvedValue({
      user: SAMPLE_USER,
      apiKey: {
        id: "key_1",
        userId: SAMPLE_USER.id,
        name: "Bot",
        keyPrefix: "hira_sk_1234",
        keyHash: "hash",
        scopes: ["proposals:write"],
        lastUsedAt: new Date(),
        revokedAt: null,
        createdAt: new Date(),
      },
    });

    vi.spyOn(urlSafetyModule, "verifySafeUrl").mockResolvedValue({
      safe: true,
      normalizedUrl: "https://github.com/nadia",
      scanStatus: "ALLOWLIST_ONLY",
    });

    const createdProposal = {
      id: "prop_1",
      opportunityId: "opp_contract_1",
      talentId: SAMPLE_USER.id,
      pitch: "Experienced systems engineer ready to deliver in 2 milestones.",
      portfolioUrl: "https://github.com/nadia",
      proposedBudgetUnits: "1500000000",
      status: "PENDING",
      createdAt: new Date("2026-12-23T00:00:00Z"),
    };

    const insertReturning = vi.fn(async () => [createdProposal]);
    const insertValues = vi.fn(() => ({ returning: insertReturning }));

    vi.spyOn(dbModule, "getDb").mockReturnValue({
      select: vi
        .fn()
        .mockImplementationOnce(() =>
          makeSelectChain([
            {
              id: "opp_contract_1",
              origin: "NATIVE",
              jobType: "CONTRACT",
              status: "ACTIVE",
              creatorId: "company_user_2",
            },
          ])
        )
        .mockImplementationOnce(() => makeSelectChain([])),
      insert: vi.fn(() => ({ values: insertValues })),
    } as unknown as ReturnType<typeof dbModule.getDb>);

    const res = await postAgentProposal(
      new Request("http://localhost/api/agent/proposals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          opportunityId: "opp_contract_1",
          pitch: "Experienced systems engineer ready to deliver in 2 milestones.",
          portfolioUrl: "https://github.com/nadia",
          proposedBudgetUnits: "1500000000",
        }),
      })
    );

    expect(res.status).toBe(201);
    const json = (await res.json()) as { proposal: { id: string; status: string } };
    expect(json.proposal.id).toBe("prop_1");
    expect(json.proposal.status).toBe("PENDING");
  });

  it("parses proposedBudget using dynamic token decimals (DAI 18, IDRX 2) on POST /api/agent/proposals (OUT-03)", async () => {
    vi.spyOn(agentAuthModule, "authenticateAgentRequest").mockResolvedValue({
      user: SAMPLE_USER,
      apiKey: {
        id: "key_decimals",
        userId: SAMPLE_USER.id,
        name: "Bot",
        keyPrefix: "hira_sk_1234",
        keyHash: "hash",
        scopes: ["proposals:write"],
        lastUsedAt: new Date(),
        revokedAt: null,
        createdAt: new Date(),
      },
    });
    vi.spyOn(urlSafetyModule, "verifySafeUrl").mockResolvedValue({
      safe: true,
      normalizedUrl: "https://github.com/nadia",
      scanStatus: "ALLOWLIST_ONLY",
    });

    const insertedPayloads: Array<Record<string, unknown>> = [];
    const oppRow = {
      id: "opp_contract_2",
      origin: "NATIVE",
      jobType: "CONTRACT",
      status: "ACTIVE",
      creatorId: "company_user_2",
      compensationText: "1500 DAI",
    };
    vi.spyOn(dbModule, "getDb").mockReturnValue({
      select: vi.fn((fields?: Record<string, unknown>) =>
        fields && "origin" in fields
          ? makeSelectChain([oppRow])
          : makeSelectChain([])
      ),
      insert: vi.fn(() => ({
        values: vi.fn((vals: Record<string, unknown>) => {
          insertedPayloads.push(vals);
          return {
            returning: vi.fn(async () => [vals]),
          };
        }),
      })),
    } as unknown as ReturnType<typeof dbModule.getDb>);

    // DAI (18 decimals) inferred from tokenSymbol or compensationText
    const daiRes = await postAgentProposal(
      new Request("http://localhost/api/agent/proposals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          opportunityId: "opp_contract_2",
          pitch: "Delivering full smart integration and documentation.",
          portfolioUrl: "https://github.com/nadia",
          proposedBudget: "12.5",
          chainId: 8453,
          tokenSymbol: "DAI",
        }),
      })
    );
    expect(daiRes.status).toBe(201);
    expect(insertedPayloads[0]?.proposedBudgetUnits).toBe("12500000000000000000");

    // IDRX (2 decimals) on Base (8453)
    const idrxRes = await postAgentProposal(
      new Request("http://localhost/api/agent/proposals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          opportunityId: "opp_contract_2",
          pitch: "Delivering full smart integration and documentation.",
          portfolioUrl: "https://github.com/nadia",
          proposedBudget: "50000",
          chainId: 8453,
          tokenSymbol: "IDRX",
        }),
      })
    );
    expect(idrxRes.status).toBe(201);
    expect(insertedPayloads[1]?.proposedBudgetUnits).toBe("5000000");

    // Unsupported chain/token combination (IDRX on Ethereum 1) -> 400
    const badRes = await postAgentProposal(
      new Request("http://localhost/api/agent/proposals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          opportunityId: "opp_contract_2",
          pitch: "Delivering full smart integration and documentation.",
          portfolioUrl: "https://github.com/nadia",
          proposedBudget: "50000",
          chainId: 1,
          tokenSymbol: "IDRX",
        }),
      })
    );
    expect(badRes.status).toBe(400);
  });

  it("rejects proposals after opportunity deadlineAt with 409 on POST /api/agent/proposals (OFF-05)", async () => {
    vi.spyOn(agentAuthModule, "authenticateAgentRequest").mockResolvedValue({
      user: SAMPLE_USER,
      apiKey: {
        id: "key_deadline",
        userId: SAMPLE_USER.id,
        name: "Bot",
        keyPrefix: "hira_sk_1234",
        keyHash: "hash",
        scopes: ["proposals:write"],
        lastUsedAt: new Date(),
        revokedAt: null,
        createdAt: new Date(),
      },
    });
    vi.spyOn(urlSafetyModule, "verifySafeUrl").mockResolvedValue({
      safe: true,
      normalizedUrl: "https://github.com/nadia",
      scanStatus: "ALLOWLIST_ONLY",
    });

    vi.spyOn(dbModule, "getDb").mockReturnValue({
      select: vi.fn(() =>
        makeSelectChain([
          {
            id: "opp_expired",
            origin: "NATIVE",
            jobType: "CONTRACT",
            status: "ACTIVE",
            creatorId: "company_user_2",
            compensationText: "1000 USDC",
            deadlineAt: new Date(Date.now() - 60_000),
          },
        ])
      ),
    } as unknown as ReturnType<typeof dbModule.getDb>);

    const res = await postAgentProposal(
      new Request("http://localhost/api/agent/proposals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          opportunityId: "opp_expired",
          pitch: "Attempting to submit after contract deadline.",
          portfolioUrl: "https://github.com/nadia",
          proposedBudgetUnits: "1000000000",
        }),
      })
    );
    expect(res.status).toBe(409);
  });

  it("F-07 deep hardening: caps active agent API keys at 10, enforces per-user rate limit across rotated keys, blocks same-wallet & 23505 duplicates, and validates invoice opportunityId", async () => {
    // 1. Active agent API keys capped at 10 per user -> 409
    vi.spyOn(authModule, "getOrCreateAuthenticatedUser").mockResolvedValue(
      SAMPLE_USER
    );
    vi.spyOn(dbModule, "getDb").mockReturnValue({
      select: vi.fn(() =>
        makeSelectChain(Array.from({ length: 10 }, (_, i) => ({ id: `k_${i}` })))
      ),
    } as unknown as ReturnType<typeof dbModule.getDb>);

    const capKeyRes = await postAgentKey(
      new Request("http://localhost/api/settings/agent-keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Key 11", scopes: ["opportunities:read"] }),
      })
    );
    expect(capKeyRes.status).toBe(409);

    // 2. Agent proposal: same-wallet self-proposal -> 409
    vi.spyOn(agentAuthModule, "authenticateAgentRequest").mockResolvedValue({
      user: SAMPLE_USER,
      apiKey: {
        id: "key_sybil",
        userId: SAMPLE_USER.id,
        name: "Bot",
        keyPrefix: "hira_sk_1234",
        keyHash: "hash",
        scopes: ["proposals:write"],
        lastUsedAt: new Date(),
        revokedAt: null,
        createdAt: new Date(),
      },
    });
    vi.spyOn(urlSafetyModule, "verifySafeUrl").mockResolvedValue({
      safe: true,
      normalizedUrl: "https://github.com/nadia",
      scanStatus: "ALLOWLIST_ONLY",
    });
    vi.spyOn(dbModule, "getDb").mockReturnValue({
      select: vi.fn(() =>
        makeSelectChain([
          {
            id: "opp_same_wallet",
            origin: "NATIVE",
            jobType: "CONTRACT",
            status: "ACTIVE",
            creatorId: "other_user_same_wallet",
            creatorWalletAddress: SAMPLE_USER.walletAddress.toUpperCase(),
            budgetChainId: 8453,
            budgetTokenSymbol: "USDC",
            compensationText: "1000 USDC",
            deadlineAt: null,
          },
        ])
      ),
    } as unknown as ReturnType<typeof dbModule.getDb>);

    const sameWalletProp = await postAgentProposal(
      new Request("http://localhost/api/agent/proposals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          opportunityId: "opp_same_wallet",
          pitch: "Attempting same-wallet self-proposal via agent API.",
          portfolioUrl: "https://github.com/nadia",
          proposedBudgetUnits: "1000000000",
        }),
      })
    );
    expect(sameWalletProp.status).toBe(409);

    // 3. Agent proposal: DB unique constraint violation (23505) translates cleanly to 409
    vi.spyOn(dbModule, "getDb").mockReturnValue({
      select: vi
        .fn()
        .mockImplementationOnce(() =>
          makeSelectChain([
            {
              id: "opp_race_unique",
              origin: "NATIVE",
              jobType: "CONTRACT",
              status: "ACTIVE",
              creatorId: "company_2",
              creatorWalletAddress: "0x9999999999999999999999999999999999999999",
              budgetChainId: 8453,
              budgetTokenSymbol: "USDC",
              compensationText: "1000 USDC",
              deadlineAt: null,
            },
          ])
        )
        .mockImplementationOnce(() => makeSelectChain([])),
      insert: vi.fn(() => ({
        values: vi.fn(() => ({
          returning: vi.fn(async () => {
            const err = new Error("duplicate key value violates unique constraint");
            (err as { code?: string }).code = "23505";
            throw err;
          }),
        })),
      })),
    } as unknown as ReturnType<typeof dbModule.getDb>);

    const uniqueRaceRes = await postAgentProposal(
      new Request("http://localhost/api/agent/proposals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          opportunityId: "opp_race_unique",
          pitch: "Concurrent agent proposal hitting DB unique index.",
          portfolioUrl: "https://github.com/nadia",
          proposedBudgetUnits: "1000000000",
        }),
      })
    );
    expect(uniqueRaceRes.status).toBe(409);

    // 4. Per-user rate limit on POST /api/agent/proposals blocks rotation across different API keys (15/min -> 429)
    resetRateLimiterForTests();
    let lastPropStatus = 200;
    for (let i = 0; i < 16; i += 1) {
      vi.spyOn(agentAuthModule, "authenticateAgentRequest").mockResolvedValueOnce({
        user: SAMPLE_USER,
        apiKey: {
          id: `rotated_key_${i}`,
          userId: SAMPLE_USER.id,
          name: `Bot ${i}`,
          keyPrefix: "hira_sk_1234",
          keyHash: "hash",
          scopes: ["proposals:write"],
          lastUsedAt: new Date(),
          revokedAt: null,
          createdAt: new Date(),
        },
      });
      const res = await postAgentProposal(
        new Request("http://localhost/api/agent/proposals", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ invalid: true }),
        })
      );
      lastPropStatus = res.status;
    }
    expect(lastPropStatus).toBe(429);

    // 5. POST /api/agent/invoices rejects unauthorized opportunityId (403) and missing opportunityId (404)
    resetRateLimiterForTests();
    vi.spyOn(agentAuthModule, "authenticateAgentRequest").mockResolvedValue({
      user: SAMPLE_USER,
      apiKey: {
        id: "key_inv_opp",
        userId: SAMPLE_USER.id,
        name: "Bot",
        keyPrefix: "hira_sk_1234",
        keyHash: "hash",
        scopes: ["invoices:write"],
        lastUsedAt: new Date(),
        revokedAt: null,
        createdAt: new Date(),
      },
    });
    vi.spyOn(dbModule, "getDb").mockReturnValueOnce({
      select: vi.fn(() => makeSelectChain([])),
    } as unknown as ReturnType<typeof dbModule.getDb>);

    const missingOppInv = await postAgentInvoice(
      new Request("http://localhost/api/agent/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Unknown Opp Invoice",
          targetChainId: 8453,
          targetTokenSymbol: "USDC",
          paymentType: "FULL",
          amount: "100",
          opportunityId: "opp_does_not_exist",
        }),
      })
    );
    expect(missingOppInv.status).toBe(404);

    vi.spyOn(dbModule, "getDb").mockReturnValueOnce({
      select: vi.fn(() =>
        makeSelectChain([{ id: "opp_other", creatorId: "someone_else" }])
      ),
    } as unknown as ReturnType<typeof dbModule.getDb>);

    const foreignOppInv = await postAgentInvoice(
      new Request("http://localhost/api/agent/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Foreign Opp Invoice",
          targetChainId: 8453,
          targetTokenSymbol: "USDC",
          paymentType: "FULL",
          amount: "100",
          opportunityId: "opp_other",
        }),
      })
    );
    expect(foreignOppInv.status).toBe(403);
  });
});
