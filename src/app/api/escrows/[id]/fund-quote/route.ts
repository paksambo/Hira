import { asc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { isAddress } from "viem";
import { z } from "zod";
import { isSupportedEscrowChainId } from "@/config/chains";
import { getEscrowDeployment } from "@/config/escrow-contracts";
import { withRlsContext } from "@/db";
import { escrowContracts, escrowMilestones } from "@/db/schema";
import { AuthError, getOrCreateAuthenticatedUser } from "@/lib/auth";
import { getEscrowFundingQuote } from "@/lib/escrow/lifi-composer";
import { resolveEscrowViewerRole } from "@/lib/escrow/serialization";
import { sumMilestoneUnits } from "@/lib/money";
import { checkDistributedRateLimit, rateLimitResponse } from "@/lib/rate-limit";
import { checkSanctions } from "@/lib/sanctions";

const fundQuoteSchema = z.object({
  fromAddress: z
    .string()
    .trim()
    .refine((v) => isAddress(v), "Invalid sender wallet address."),
  fromChainId: z.number().int(),
  fromTokenAddress: z
    .string()
    .trim()
    .refine((v) => isAddress(v), "Invalid source token address."),
  milestoneIndexes: z.array(z.number().int().min(0)).min(1),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getOrCreateAuthenticatedUser(request);
    const rate = await checkDistributedRateLimit({
      key: `escrow-fund-quote:${user.id}`,
      limit: 30,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      return rateLimitResponse(rate);
    }

    const { id } = await context.params;
    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = fundQuoteSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid escrow funding quote parameters.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const loaded = await withRlsContext(
      { userId: user.id, walletAddress: user.walletAddress },
      async (tx) => {
        const [escrow] = await tx
          .select()
          .from(escrowContracts)
          .where(eq(escrowContracts.id, id))
          .limit(1);
        if (!escrow) return null;
        const allMilestones = await tx
          .select()
          .from(escrowMilestones)
          .where(eq(escrowMilestones.escrowId, escrow.id))
          .orderBy(asc(escrowMilestones.milestoneIndex));
        return { escrow, allMilestones };
      }
    );

    if (!loaded) {
      return NextResponse.json({ error: "Escrow not found." }, { status: 404 });
    }

    const { escrow, allMilestones } = loaded;
    const role = resolveEscrowViewerRole(user, escrow);
    if (role !== "PAYER") {
      return NextResponse.json(
        { error: "Only the contract client can request funding quotes." },
        { status: 403 }
      );
    }

    if (escrow.status !== "CREATED" && escrow.status !== "ACTIVE") {
      return NextResponse.json(
        {
          error:
            escrow.status === "AWAITING_DEPLOYMENT"
              ? "Deploy the escrow contract on-chain before funding."
              : `Escrow cannot be funded while in ${escrow.status} state.`,
          code: "ESCROW_NOT_FUNDABLE",
        },
        { status: 409 }
      );
    }

    if (!escrow.onchainEscrowId || !isSupportedEscrowChainId(escrow.chainId)) {
      return NextResponse.json(
        { error: "Escrow is missing on-chain deployment metadata." },
        { status: 409 }
      );
    }

    const deployment = getEscrowDeployment(escrow.chainId);
    const vaultAddress = (escrow.contractAddress ??
      deployment.vaultAddress) as `0x${string}` | null;
    if (!vaultAddress) {
      return NextResponse.json(
        { error: "Escrow vault contract is not configured on this network." },
        { status: 503 }
      );
    }

    const uniqueIndexes = Array.from(new Set(parsed.data.milestoneIndexes)).sort(
      (a, b) => a - b
    );
    if (
      escrow.fundingMode === "UPFRONT_FULL" &&
      uniqueIndexes.length !== allMilestones.length
    ) {
      return NextResponse.json(
        {
          error: "Upfront-full escrows require funding all milestones together.",
          code: "UPFRONT_FULL_REQUIRED",
        },
        { status: 400 }
      );
    }

    const selected = [];
    for (const idx of uniqueIndexes) {
      const m = allMilestones.find((row) => row.milestoneIndex === idx);
      if (!m) {
        return NextResponse.json(
          { error: `Milestone index ${idx} not found.` },
          { status: 404 }
        );
      }
      if (m.status !== "UNFUNDED") {
        return NextResponse.json(
          {
            error: `Milestone "${m.title}" is already ${m.status.toLowerCase()}.`,
            code: "MILESTONE_NOT_UNFUNDED",
          },
          { status: 409 }
        );
      }
      selected.push(m);
    }

    const sanctions = await checkSanctions([
      parsed.data.fromAddress,
      escrow.payerAddress,
      escrow.payeeAddress,
    ]);
    if (!sanctions.allowed) {
      const status =
        sanctions.reason === "ORACLE_UNAVAILABLE"
          ? 503
          : sanctions.reason === "INVALID_ADDRESS"
            ? 400
            : 403;
      return NextResponse.json(
        { error: "Funding blocked by compliance screening.", code: sanctions.reason },
        { status }
      );
    }

    const requiredAmountUnits = sumMilestoneUnits(
      selected.map((m) => m.amountUnits)
    );

    const quote = await getEscrowFundingQuote({
      escrowId: escrow.onchainEscrowId as `0x${string}`,
      vaultAddress,
      lifiReceiverAddress: deployment.lifiReceiverAddress,
      milestoneIndexes: uniqueIndexes,
      requiredAmountUnits,
      payerAddress: escrow.payerAddress,
      fromAddress: parsed.data.fromAddress,
      fromChainId: parsed.data.fromChainId,
      fromTokenAddress: parsed.data.fromTokenAddress,
      toChainId: escrow.chainId,
      toTokenAddress: escrow.tokenAddress,
    });

    if (!quote.ok) {
      const status =
        quote.code === "NO_ROUTE" ||
        quote.code === "HIGH_PRICE_IMPACT" ||
        quote.code === "UNVERIFIED_PRICE_IMPACT" ||
        quote.code === "TESTNET_CROSS_CHAIN_UNSUPPORTED"
          ? 422
          : quote.code === "RECEIVER_NOT_DEPLOYED"
            ? 503
            : 400;
      return NextResponse.json(
        {
          error: quote.message,
          code: quote.code,
          ...(quote.priceImpactPct !== undefined
            ? { priceImpactPct: quote.priceImpactPct }
            : {}),
        },
        { status }
      );
    }

    return NextResponse.json(
      {
        quote,
        milestoneIndexes: uniqueIndexes,
        requiredAmountUnits: requiredAmountUnits.toString(),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { error: "Unable to generate escrow funding quote." },
      { status: 500 }
    );
  }
}
