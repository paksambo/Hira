import { and, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { NextResponse } from "next/server";
import { z } from "zod";
import { isSupportedChainId } from "@/config/chains";
import { SUPPORTED_TOKEN_SYMBOLS } from "@/config/tokens";
import { getDb } from "@/db";
import { opportunities, proposals, users } from "@/db/schema";
import {
  isUniqueViolationError,
  resolveTargetToken,
} from "@/app/api/opportunities/_lib";
import { AgentAuthError, authenticateAgentRequest } from "@/lib/agent-auth";
import { parseTokenAmount, toBigIntUnits } from "@/lib/money";
import { checkDistributedRateLimit, rateLimitResponse } from "@/lib/rate-limit";
import { verifySafeUrl } from "@/lib/url-safety";

const inFlightAgentProposals = new Set<string>();

const agentProposalSchema = z
  .object({
    opportunityId: z.string().trim().min(1, "Opportunity ID is required."),
    pitch: z
      .string()
      .trim()
      .min(10, "Proposal pitch must be at least 10 characters.")
      .max(4000, "Proposal pitch must be 4000 characters or fewer."),
    portfolioUrl: z
      .string()
      .trim()
      .min(1, "Portfolio URL is required.")
      .max(2048, "Portfolio URL is too long."),
    proposedBudgetUnits: z.string().trim().optional(),
    proposedBudget: z.string().trim().optional(),
    chainId: z
      .number()
      .int()
      .refine((id) => isSupportedChainId(id), "Unsupported network.")
      .optional(),
    tokenSymbol: z.enum(SUPPORTED_TOKEN_SYMBOLS).optional(),
  })
  .refine(
    (data) => Boolean(data.proposedBudgetUnits || data.proposedBudget),
    {
      message: "Provide proposedBudgetUnits or proposedBudget.",
      path: ["proposedBudget"],
    }
  );

export async function POST(request: Request) {
  let inFlightKey: string | null = null;
  try {
    const { user, apiKey } = await authenticateAgentRequest(
      request,
      "proposals:write"
    );
    const rate = await checkDistributedRateLimit({
      key: `agent-proposals-write:${apiKey.id}`,
      limit: 30,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      return rateLimitResponse(rate);
    }

    // Secondary per-user limit prevents bypassing rate limits by rotating multiple API keys.
    const userRate = await checkDistributedRateLimit({
      key: `proposals-create:${user.id}`,
      limit: 15,
      windowMs: 60_000,
    });
    if (!userRate.allowed) {
      return rateLimitResponse(userRate);
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON payload." },
        { status: 400 }
      );
    }

    const parsed = agentProposalSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid proposal payload.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const data = parsed.data;

    const oppRate = await checkDistributedRateLimit({
      key: `proposals-opp:${data.opportunityId}`,
      limit: 30,
      windowMs: 60_000,
    });
    if (!oppRate.allowed) {
      return rateLimitResponse(oppRate);
    }

    const lockKey = `${data.opportunityId}:${user.id}`;
    if (inFlightAgentProposals.has(lockKey)) {
      return NextResponse.json(
        { error: "A proposal for this contract is already being processed." },
        { status: 409, headers: { "Cache-Control": "no-store" } }
      );
    }
    inFlightAgentProposals.add(lockKey);
    inFlightKey = lockKey;

    const safety = await verifySafeUrl(data.portfolioUrl);
    if (!safety.safe || !safety.normalizedUrl) {
      const isUnconfigured = safety.reason === "SAFETY_SCAN_UNCONFIGURED";
      const isPending = safety.reason === "SAFETY_SCAN_PENDING";
      return NextResponse.json(
        {
          error: isUnconfigured
            ? "URL safety verification service is not configured."
            : isPending
              ? "Portfolio URL was submitted for safety scanning and is still pending verification. Retry shortly."
              : "Portfolio URL failed allowlist or safety verification.",
          reason: safety.reason,
        },
        { status: isUnconfigured || isPending ? 503 : 400 }
      );
    }

    const db = getDb();
    const [opportunity] = await db
      .select({
        id: opportunities.id,
        origin: opportunities.origin,
        jobType: opportunities.jobType,
        status: opportunities.status,
        creatorId: opportunities.creatorId,
        creatorWalletAddress: users.walletAddress,
        budgetChainId: opportunities.budgetChainId,
        budgetTokenSymbol: opportunities.budgetTokenSymbol,
        compensationText: opportunities.compensationText,
        deadlineAt: opportunities.deadlineAt,
      })
      .from(opportunities)
      .leftJoin(users, eq(opportunities.creatorId, users.id))
      .where(eq(opportunities.id, data.opportunityId))
      .limit(1);

    if (!opportunity) {
      return NextResponse.json(
        { error: "Opportunity not found." },
        { status: 404 }
      );
    }

    if (
      opportunity.origin !== "NATIVE" ||
      opportunity.jobType !== "CONTRACT" ||
      opportunity.status !== "ACTIVE"
    ) {
      return NextResponse.json(
        {
          error:
            "Proposals can only be submitted to active Native Contract opportunities.",
        },
        { status: 409, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (
      opportunity.deadlineAt &&
      opportunity.deadlineAt.getTime() <= Date.now()
    ) {
      return NextResponse.json(
        { error: "This contract proposal deadline has passed." },
        { status: 409, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (
      opportunity.creatorId === user.id ||
      (opportunity.creatorWalletAddress &&
        user.walletAddress &&
        opportunity.creatorWalletAddress.toLowerCase() ===
          user.walletAddress.toLowerCase())
    ) {
      return NextResponse.json(
        { error: "You cannot submit a proposal to your own opportunity." },
        { status: 409 }
      );
    }

    const existingProposals = await db
      .select({ id: proposals.id })
      .from(proposals)
      .where(
        and(
          eq(proposals.opportunityId, opportunity.id),
          eq(proposals.talentId, user.id)
        )
      )
      .limit(1);

    if (existingProposals.length > 0) {
      return NextResponse.json(
        { error: "You have already submitted a proposal to this contract." },
        { status: 409, headers: { "Cache-Control": "no-store" } }
      );
    }

    const tokenRes = resolveTargetToken({
      chainId: data.chainId,
      tokenSymbol: data.tokenSymbol,
      fallbackChainId: opportunity.budgetChainId ?? user.defaultPayoutChainId,
      fallbackTokenSymbol:
        opportunity.budgetTokenSymbol ?? user.defaultPayoutToken,
      compensationText: opportunity.compensationText,
    });
    if (!tokenRes.ok) {
      return NextResponse.json({ error: tokenRes.error }, { status: 400 });
    }

    let budgetUnits: bigint;
    try {
      if (data.proposedBudgetUnits) {
        budgetUnits = toBigIntUnits(data.proposedBudgetUnits);
      } else if (data.proposedBudget) {
        budgetUnits = parseTokenAmount(
          data.proposedBudget,
          tokenRes.token.decimals
        );
      } else {
        return NextResponse.json(
          { error: "Provide proposedBudgetUnits or proposedBudget." },
          { status: 400 }
        );
      }
      if (budgetUnits <= 0n) {
        return NextResponse.json(
          { error: "Proposed budget must be greater than zero." },
          { status: 400 }
        );
      }
    } catch (err) {
      return NextResponse.json(
        {
          error:
            err instanceof Error ? err.message : "Invalid proposed budget.",
        },
        { status: 400 }
      );
    }

    let created:
      | {
          id: string;
          opportunityId: string;
          talentId: string;
          pitch: string;
          portfolioUrl: string;
          proposedBudgetUnits: string;
          status: string;
          createdAt: Date;
        }
      | undefined;

    try {
      [created] = await db
        .insert(proposals)
        .values({
          id: nanoid(),
          opportunityId: opportunity.id,
          talentId: user.id,
          pitch: data.pitch,
          portfolioUrl: safety.normalizedUrl,
          proposedBudgetUnits: budgetUnits.toString(),
          status: "PENDING",
        })
        .returning({
          id: proposals.id,
          opportunityId: proposals.opportunityId,
          talentId: proposals.talentId,
          pitch: proposals.pitch,
          portfolioUrl: proposals.portfolioUrl,
          proposedBudgetUnits: proposals.proposedBudgetUnits,
          status: proposals.status,
          createdAt: proposals.createdAt,
        });
    } catch (insertError) {
      if (isUniqueViolationError(insertError)) {
        return NextResponse.json(
          { error: "You have already submitted a proposal to this contract." },
          { status: 409, headers: { "Cache-Control": "no-store" } }
        );
      }
      throw insertError;
    }

    return NextResponse.json(
      { proposal: created },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    if (error instanceof AgentAuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status, headers: { "Cache-Control": "no-store" } }
      );
    }
    return NextResponse.json(
      { error: "Unable to submit proposal." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  } finally {
    if (inFlightKey) {
      inFlightAgentProposals.delete(inFlightKey);
    }
  }
}
