import { and, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { NextResponse } from "next/server";
import { isAddress } from "viem";
import { z } from "zod";
import { isSupportedChainId } from "@/config/chains";
import { SUPPORTED_TOKEN_SYMBOLS } from "@/config/tokens";
import { getDb } from "@/db";
import {
  invoices,
  milestones,
  opportunities,
  proposals,
  users,
} from "@/db/schema";
import { getOrCreateAuthenticatedUser } from "@/lib/auth";
import { sumMilestoneUnits, toBigIntUnits } from "@/lib/money";
import { checkDistributedRateLimit, rateLimitResponse } from "@/lib/rate-limit";
import {
  handleOpportunityApiError,
  parsePositiveUnits,
  resolveTargetToken,
} from "../../_lib";

const hireMilestoneSchema = z
  .object({
    title: z.string().trim().min(2).max(120),
    amount: z.string().trim().optional().nullable(),
    amountUnits: z.string().trim().optional().nullable(),
  })
  .refine((m) => Boolean(m.amount || m.amountUnits), {
    message: "Each milestone requires a positive amount.",
  });

const hireSchema = z.object({
  proposalId: z.string().trim().min(1, "proposalId is required."),
  targetChainId: z
    .number()
    .int()
    .refine((id) => isSupportedChainId(id), "Unsupported payout network.")
    .optional(),
  targetTokenSymbol: z.enum(SUPPORTED_TOKEN_SYMBOLS).optional(),
  milestones: z.array(hireMilestoneSchema).min(2).max(5).optional(),
});

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const user = await getOrCreateAuthenticatedUser(request);
    const rate = await checkDistributedRateLimit({
      key: `hire:${user.id}`,
      limit: 10,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      return rateLimitResponse(rate);
    }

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
        { error: "Contract hiring is only available on native contract postings." },
        { status: 400 }
      );
    }
    if (opp.creatorId !== user.id) {
      return NextResponse.json(
        { error: "Only the contract creator can hire a candidate." },
        { status: 403 }
      );
    }
    if (opp.status !== "ACTIVE") {
      return NextResponse.json(
        { error: "This contract has already hired a candidate or is closed." },
        { status: 409 }
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = hireSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Please review the hire and milestone fields.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const [prop] = await db
      .select()
      .from(proposals)
      .where(
        and(
          eq(proposals.id, parsed.data.proposalId),
          eq(proposals.opportunityId, opp.id)
        )
      )
      .limit(1);

    if (!prop) {
      return NextResponse.json(
        { error: "Proposal not found for this contract." },
        { status: 404 }
      );
    }
    if (prop.status !== "PENDING") {
      return NextResponse.json(
        { error: "This proposal has already been processed." },
        { status: 409 }
      );
    }
    if (prop.talentId === user.id) {
      return NextResponse.json(
        { error: "You cannot hire yourself for your own contract." },
        { status: 409 }
      );
    }

    const [talent] = await db
      .select()
      .from(users)
      .where(eq(users.id, prop.talentId))
      .limit(1);

    if (!talent || !talent.walletAddress || !isAddress(talent.walletAddress)) {
      return NextResponse.json(
        { error: "Candidate does not have a valid payout wallet address." },
        { status: 400 }
      );
    }
    if (
      user.walletAddress &&
      talent.walletAddress.toLowerCase() === user.walletAddress.toLowerCase()
    ) {
      return NextResponse.json(
        { error: "You cannot hire a candidate linked to your own wallet address." },
        { status: 409 }
      );
    }

    const tokenRes = resolveTargetToken({
      chainId: parsed.data.targetChainId,
      tokenSymbol: parsed.data.targetTokenSymbol,
      fallbackChainId: opp.budgetChainId ?? talent.defaultPayoutChainId,
      fallbackTokenSymbol: opp.budgetTokenSymbol ?? talent.defaultPayoutToken,
      compensationText: opp.compensationText,
    });
    if (!tokenRes.ok) {
      return NextResponse.json({ error: tokenRes.error }, { status: 400 });
    }

    const milestoneSpecs: Array<{ title: string; amountUnits: string }> = [];
    if (parsed.data.milestones && parsed.data.milestones.length >= 2) {
      for (const item of parsed.data.milestones) {
        const res = parsePositiveUnits({
          amount: item.amount,
          amountUnits: item.amountUnits,
          decimals: tokenRes.token.decimals,
        });
        if (!res.ok) {
          return NextResponse.json({ error: res.error }, { status: 400 });
        }
        milestoneSpecs.push({
          title: item.title,
          amountUnits: res.units.toString(),
        });
      }
    } else {
      const total = toBigIntUnits(prop.proposedBudgetUnits);
      if (total < 2n) {
        return NextResponse.json(
          { error: "Proposed budget is too small to split into 2 milestones." },
          { status: 400 }
        );
      }
      const firstHalf = total / 2n;
      const secondHalf = total - firstHalf;
      milestoneSpecs.push(
        { title: "Milestone 1: Kickoff & Architecture", amountUnits: firstHalf.toString() },
        { title: "Milestone 2: Final Delivery", amountUnits: secondHalf.toString() }
      );
    }

    const totalAmountUnits = sumMilestoneUnits(
      milestoneSpecs.map((m) => m.amountUnits)
    ).toString();
    const invoiceId = nanoid();
    const invoiceSlug = nanoid(21);
    const expiresAt = new Date(Date.now() + 7 * 86_400_000);

    // Atomically claim the ACTIVE contract before creating invoice/milestones (prevents TOCTOU double-hire).
    const claimedOpps = await db
      .update(opportunities)
      .set({ status: "CLOSED" })
      .where(and(eq(opportunities.id, opp.id), eq(opportunities.status, "ACTIVE")))
      .returning({ id: opportunities.id });

    if (claimedOpps.length === 0) {
      return NextResponse.json(
        { error: "This contract has already hired a candidate or is closed." },
        { status: 409 }
      );
    }

    let createdInvoices: Array<typeof invoices.$inferSelect>;
    let updatedProposals: Array<typeof proposals.$inferSelect>;

    try {
      [createdInvoices, , updatedProposals] = await db.batch([
        db
          .insert(invoices)
          .values({
            id: invoiceId,
            slug: invoiceSlug,
            creatorId: user.id,
            opportunityId: opp.id,
            mode: "INVOICE",
            paymentType: "MILESTONE",
            title: `Contract: ${opp.title}`,
            description: opp.description.slice(0, 500),
            recipientAddress: talent.walletAddress.toLowerCase(),
            targetChainId: tokenRes.token.chainId,
            targetTokenAddress: tokenRes.token.address,
            targetTokenSymbol: tokenRes.token.symbol,
            targetTokenDecimals: tokenRes.token.decimals,
            totalAmountUnits,
            status: "AWAITING_PAYMENT",
            expiresAt,
          })
          .returning(),
        db.insert(milestones).values(
          milestoneSpecs.map((m, idx) => ({
            id: nanoid(),
            invoiceId,
            sequenceOrder: idx + 1,
            title: m.title,
            amountUnits: m.amountUnits,
            status: idx === 0 ? ("AWAITING_PAYMENT" as const) : ("LOCKED" as const),
            handoverCiphertext: null,
            handoverIv: null,
            handoverAuthTag: null,
            unlockedAt: null,
          }))
        ),
        db
          .update(proposals)
          .set({
            status: "HIRED",
            invoiceId,
          })
          .where(and(eq(proposals.id, prop.id), eq(proposals.status, "PENDING")))
          .returning(),
      ]);
    } catch (batchError) {
      await db
        .update(opportunities)
        .set({ status: "ACTIVE" })
        .where(and(eq(opportunities.id, opp.id), eq(opportunities.status, "CLOSED")))
        .catch(() => undefined);
      throw batchError;
    }

    const talentContact = {
      displayName: talent.displayName,
      email: talent.email,
      telegramHandle: talent.telegramHandle,
      walletAddress: talent.walletAddress,
    };
    const companyContact = {
      displayName: user.displayName,
      email: user.email,
      telegramHandle: user.telegramHandle,
      walletAddress: user.walletAddress,
    };

    return NextResponse.json(
      {
        paymentUrl: `/pay/${invoiceSlug}`,
        invoiceSlug,
        invoice: createdInvoices[0],
        proposal: updatedProposals[0],
        contact: {
          ...talentContact,
          talent: talentContact,
          company: companyContact,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    return handleOpportunityApiError(error, "Unable to hire candidate.");
  }
}
