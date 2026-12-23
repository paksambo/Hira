import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { isSupportedChainId } from "@/config/chains";
import { SUPPORTED_TOKEN_SYMBOLS } from "@/config/tokens";
import { getDb } from "@/db";
import { opportunities } from "@/db/schema";
import { getOrCreateAuthenticatedUser } from "@/lib/auth";
import { verifyProofOfFunds } from "@/lib/proof-of-funds";
import { handleOpportunityApiError, resolveTargetToken } from "../../_lib";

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

    const tokenRes = resolveTargetToken({
      chainId: parsed.data?.chainId,
      tokenSymbol: parsed.data?.tokenSymbol,
      fallbackChainId: user.defaultPayoutChainId ?? 8453,
      fallbackTokenSymbol: user.defaultPayoutToken ?? null,
      compensationText: opp.compensationText,
    });
    if (!tokenRes.ok) {
      return NextResponse.json({ error: tokenRes.error }, { status: 400 });
    }

    const proof = await verifyProofOfFunds({
      walletAddress: user.walletAddress,
      chainId: tokenRes.token.chainId,
      tokenAddress: tokenRes.token.address,
      requiredUnits: opp.budgetUnits,
    });

    const verifiedAt = proof.verified ? new Date() : null;

    await db
      .update(opportunities)
      .set({
        fundsVerified: proof.verified,
        fundsVerifiedAt: verifiedAt,
      })
      .where(eq(opportunities.id, opp.id));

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
