import { and, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { NextResponse } from "next/server";
import { z } from "zod";
import { isSupportedChainId } from "@/config/chains";
import { SUPPORTED_TOKEN_SYMBOLS } from "@/config/tokens";
import { getDb } from "@/db";
import { opportunities, proposals, users } from "@/db/schema";
import { getOrCreateAuthenticatedUser } from "@/lib/auth";
import { checkDistributedRateLimit, rateLimitResponse } from "@/lib/rate-limit";
import { verifySafeUrl } from "@/lib/url-safety";
import {
  handleOpportunityApiError,
  isUniqueViolationError,
  parsePositiveUnits,
  resolveTargetToken,
} from "../../_lib";

const inFlightProposals = new Set<string>();

const createProposalSchema = z
  .object({
    pitch: z
      .string()
      .trim()
      .min(10, "Pitch must be at least 10 characters.")
      .max(3000),
    portfolioUrl: z
      .string()
      .trim()
      .min(1, "Portfolio URL is required.")
      .max(2048, "Portfolio URL is too long."),
    proposedBudgetAmount: z.string().trim().optional().nullable(),
    proposedBudgetUnits: z.string().trim().optional().nullable(),
    chainId: z
      .number()
      .int()
      .refine((id) => isSupportedChainId(id), "Unsupported network.")
      .optional(),
    tokenSymbol: z.enum(SUPPORTED_TOKEN_SYMBOLS).optional(),
  })
  .refine(
    (data) => Boolean(data.proposedBudgetAmount || data.proposedBudgetUnits),
    {
      message: "Proposed budget is required.",
      path: ["proposedBudgetAmount"],
    }
  );

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  let inFlightKey: string | null = null;
  try {
    const user = await getOrCreateAuthenticatedUser(request);
    const rate = await checkDistributedRateLimit({
      key: `proposals-create:${user.id}`,
      limit: 15,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      return rateLimitResponse(rate);
    }

    const { id } = await context.params;
    const oppRate = await checkDistributedRateLimit({
      key: `proposals-opp:${id}`,
      limit: 30,
      windowMs: 60_000,
    });
    if (!oppRate.allowed) {
      return rateLimitResponse(oppRate);
    }

    const db = getDb();

    const [opp] = await db
      .select()
      .from(opportunities)
      .where(eq(opportunities.id, id))
      .limit(1);

    if (!opp) {
      return NextResponse.json({ error: "Opportunity not found." }, { status: 404 });
    }
    if (opp.origin !== "NATIVE" || opp.jobType !== "CONTRACT") {
      return NextResponse.json(
        { error: "Proposals are only supported on native contract postings." },
        { status: 400 }
      );
    }
    if (opp.creatorId === user.id) {
      return NextResponse.json(
        { error: "You cannot submit a proposal to your own contract." },
        { status: 409 }
      );
    }
    if (opp.creatorId && user.walletAddress) {
      const [creator] = await db
        .select({ walletAddress: users.walletAddress })
        .from(users)
        .where(eq(users.id, opp.creatorId))
        .limit(1);
      if (
        creator?.walletAddress &&
        creator.walletAddress.toLowerCase() === user.walletAddress.toLowerCase()
      ) {
        return NextResponse.json(
          { error: "You cannot submit a proposal to a contract created by your own wallet." },
          { status: 409 }
        );
      }
    }
    if (opp.status !== "ACTIVE") {
      return NextResponse.json(
        { error: "This contract is no longer accepting proposals." },
        { status: 409 }
      );
    }
    if (opp.deadlineAt && opp.deadlineAt.getTime() <= Date.now()) {
      return NextResponse.json(
        { error: "This contract proposal deadline has passed." },
        { status: 409 }
      );
    }

    const lockKey = `${opp.id}:${user.id}`;
    if (inFlightProposals.has(lockKey)) {
      return NextResponse.json(
        { error: "A proposal for this contract is already being processed." },
        { status: 409 }
      );
    }
    inFlightProposals.add(lockKey);
    inFlightKey = lockKey;

    const existingProposals = await db
      .select({ id: proposals.id })
      .from(proposals)
      .where(
        and(eq(proposals.opportunityId, opp.id), eq(proposals.talentId, user.id))
      )
      .limit(1);

    if (existingProposals.length > 0) {
      return NextResponse.json(
        { error: "You have already submitted a proposal to this contract." },
        { status: 409 }
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = createProposalSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Please review the proposal fields.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const portfolioCheck = await verifySafeUrl(parsed.data.portfolioUrl);
    if (!portfolioCheck.safe || !portfolioCheck.normalizedUrl) {
      const isUnconfigured =
        portfolioCheck.reason === "SAFETY_SCAN_UNCONFIGURED";
      const isPending = portfolioCheck.reason === "SAFETY_SCAN_PENDING";
      return NextResponse.json(
        {
          error: isUnconfigured
            ? "URL safety verification service is not configured."
            : isPending
              ? "Portfolio link was submitted for safety scanning and is still pending verification. Retry shortly."
              : "Portfolio link must be an allowlisted, verified safe HTTPS URL.",
          reason: portfolioCheck.reason,
        },
        { status: isUnconfigured || isPending ? 503 : 400 }
      );
    }

    const tokenRes = resolveTargetToken({
      chainId: parsed.data.chainId,
      tokenSymbol: parsed.data.tokenSymbol,
      fallbackChainId: opp.budgetChainId ?? user.defaultPayoutChainId,
      fallbackTokenSymbol: opp.budgetTokenSymbol ?? user.defaultPayoutToken,
      compensationText: opp.compensationText,
    });
    if (!tokenRes.ok) {
      return NextResponse.json({ error: tokenRes.error }, { status: 400 });
    }

    const budgetRes = parsePositiveUnits({
      amount: parsed.data.proposedBudgetAmount,
      amountUnits: parsed.data.proposedBudgetUnits,
      decimals: tokenRes.token.decimals,
    });
    if (!budgetRes.ok) {
      return NextResponse.json({ error: budgetRes.error }, { status: 400 });
    }

    // Re-check duplicate right before insert after async verifySafeUrl, plus DB unique index fallback.
    const latestExisting = await db
      .select({ id: proposals.id })
      .from(proposals)
      .where(
        and(eq(proposals.opportunityId, opp.id), eq(proposals.talentId, user.id))
      )
      .limit(1);

    if (latestExisting.length > 0) {
      return NextResponse.json(
        { error: "You have already submitted a proposal to this contract." },
        { status: 409 }
      );
    }

    let created: typeof proposals.$inferSelect | undefined;
    try {
      [created] = await db
        .insert(proposals)
        .values({
          id: nanoid(),
          opportunityId: opp.id,
          talentId: user.id,
          pitch: parsed.data.pitch,
          portfolioUrl: portfolioCheck.normalizedUrl,
          proposedBudgetUnits: budgetRes.units.toString(),
          status: "PENDING",
          invoiceId: null,
        })
        .returning();
    } catch (insertError) {
      if (isUniqueViolationError(insertError)) {
        return NextResponse.json(
          { error: "You have already submitted a proposal to this contract." },
          { status: 409 }
        );
      }
      throw insertError;
    }

    return NextResponse.json({ proposal: created }, { status: 201 });
  } catch (error) {
    return handleOpportunityApiError(error, "Unable to submit proposal.");
  } finally {
    if (inFlightKey) {
      inFlightProposals.delete(inFlightKey);
    }
  }
}
