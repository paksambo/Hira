import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { NextResponse } from "next/server";
import { z } from "zod";
import { isSupportedChainId } from "@/config/chains";
import { SUPPORTED_TOKEN_SYMBOLS } from "@/config/tokens";
import { getDb } from "@/db";
import { opportunities, proposals } from "@/db/schema";
import { getOrCreateAuthenticatedUser } from "@/lib/auth";
import { verifySafeUrl } from "@/lib/url-safety";
import {
  handleOpportunityApiError,
  parsePositiveUnits,
  resolveTargetToken,
} from "../../_lib";

const createProposalSchema = z
  .object({
    pitch: z
      .string()
      .trim()
      .min(10, "Pitch must be at least 10 characters.")
      .max(3000),
    portfolioUrl: z.string().trim().min(1, "Portfolio URL is required."),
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
  try {
    const user = await getOrCreateAuthenticatedUser(request);
    const { id } = await context.params;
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
      return NextResponse.json(
        {
          error: isUnconfigured
            ? "URL safety verification service is not configured."
            : "Portfolio link must be an allowlisted, verified safe HTTPS URL.",
          reason: portfolioCheck.reason,
        },
        { status: isUnconfigured ? 503 : 400 }
      );
    }

    const tokenRes = resolveTargetToken({
      chainId: parsed.data.chainId,
      tokenSymbol: parsed.data.tokenSymbol,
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

    const [created] = await db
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

    return NextResponse.json({ proposal: created }, { status: 201 });
  } catch (error) {
    return handleOpportunityApiError(error, "Unable to submit proposal.");
  }
}
