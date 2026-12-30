import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { isSupportedChainId } from "@/config/chains";
import { SUPPORTED_TOKEN_SYMBOLS } from "@/config/tokens";
import { withRlsContext } from "@/db";
import { opportunities } from "@/db/schema";
import { getOrCreateAuthenticatedUser } from "@/lib/auth";
import { toBigIntUnits } from "@/lib/money";
import { verifyProofOfFunds } from "@/lib/proof-of-funds";
import { checkDistributedRateLimit, rateLimitResponse } from "@/lib/rate-limit";
import {
  convertSamePegUnits,
  handleOpportunityApiError,
  resolveOpportunityBudgetToken,
  resolveTargetToken,
} from "../../_lib";

const verifyFundsSchema = z
  .object({
    chainId: z
      .number()
      .int()
      .refine((id) => isSupportedChainId(id), "Unsupported network.")
      .optional(),
    tokenSymbol: z.enum(SUPPORTED_TOKEN_SYMBOLS).optional(),
  })
  .optional();

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const user = await getOrCreateAuthenticatedUser(request);
    const rate = await checkDistributedRateLimit({
      key: `verify-funds:${user.id}`,
      limit: 10,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      return rateLimitResponse(rate);
    }

    const { id } = await context.params;
    const opp = await withRlsContext(
      { userId: user.id, walletAddress: user.walletAddress },
      async (tx) => {
        const [row] = await tx
          .select()
          .from(opportunities)
          .where(eq(opportunities.id, id))
          .limit(1);
        return row;
      }
    );

    if (!opp) {
      return NextResponse.json({ error: "Opportunity not found." }, { status: 404 });
    }
    if (opp.creatorId !== user.id) {
      return NextResponse.json(
        { error: "Only the bounty creator can re-verify funds." },
        { status: 403 }
      );
    }
    if (opp.origin !== "NATIVE" || opp.jobType !== "BOUNTY") {
      return NextResponse.json(
        { error: "Fund verification is only available for native bounties." },
        { status: 400 }
      );
    }
    if (opp.status !== "ACTIVE") {
      return NextResponse.json(
        { error: "Only active bounties can be re-verified." },
        { status: 409 }
      );
    }
    if (!opp.budgetUnits) {
      return NextResponse.json(
        { error: "This bounty has no budget amount configured." },
        { status: 400 }
      );
    }

    let rawBody: unknown = undefined;
    try {
      const text = await request.text();
      if (text.trim().length > 0) {
        rawBody = JSON.parse(text);
      }
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = verifyFundsSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid verification parameters.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    // Never trust mutable user profile preferences for legacy rows; default to Base USDC (6 decimals).
    const budgetTokenRes = resolveOpportunityBudgetToken(opp, {
      chainId: 8453,
      tokenSymbol: "USDC",
    });
    if (!budgetTokenRes.ok) {
      return NextResponse.json({ error: budgetTokenRes.error }, { status: 400 });
    }

    const verifyTokenRes = resolveTargetToken({
      chainId: parsed.data?.chainId ?? budgetTokenRes.token.chainId,
      tokenSymbol: parsed.data?.tokenSymbol ?? budgetTokenRes.token.symbol,
      fallbackChainId: budgetTokenRes.token.chainId,
      fallbackTokenSymbol: budgetTokenRes.token.symbol,
      compensationText: opp.compensationText,
    });
    if (!verifyTokenRes.ok) {
      return NextResponse.json({ error: verifyTokenRes.error }, { status: 400 });
    }

    let rawBudgetUnits: bigint;
    try {
      rawBudgetUnits = toBigIntUnits(opp.budgetUnits);
      if (rawBudgetUnits <= 0n) {
        throw new Error("Budget units must be positive.");
      }
    } catch {
      return NextResponse.json(
        { error: "This bounty has an invalid budget amount." },
        { status: 400 }
      );
    }

    // Scale required balance to the verification token's decimals and reject cross-peg mismatches.
    const scaledRequiredRes = convertSamePegUnits({
      units: rawBudgetUnits,
      fromToken: budgetTokenRes.token,
      toToken: verifyTokenRes.token,
      fromDecimals: budgetTokenRes.decimals,
    });
    if (!scaledRequiredRes.ok) {
      return NextResponse.json(
        { error: scaledRequiredRes.error },
        { status: 400 }
      );
    }

    const proof = await verifyProofOfFunds({
      walletAddress: user.walletAddress,
      chainId: verifyTokenRes.token.chainId,
      tokenAddress: verifyTokenRes.token.address,
      requiredUnits: scaledRequiredRes.units,
    });

    const verifiedAt = proof.verified ? new Date() : null;

    await withRlsContext(
      { userId: user.id, walletAddress: user.walletAddress },
      async (tx) => {
        await tx
          .update(opportunities)
          .set({
            fundsVerified: proof.verified,
            fundsVerifiedAt: verifiedAt,
          })
          .where(eq(opportunities.id, opp.id));
      }
    );

    return NextResponse.json(
      {
        fundsVerified: proof.verified,
        fundsVerifiedAt: verifiedAt ? verifiedAt.toISOString() : null,
        proofOfFunds: {
          verified: proof.verified,
          reason: proof.reason,
          chainId: proof.chainId,
          tokenSymbol: proof.tokenSymbol,
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    return handleOpportunityApiError(error, "Unable to verify bounty funds.");
  }
}
