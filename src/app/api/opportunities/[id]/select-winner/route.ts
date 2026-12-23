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
  submissions,
  users,
} from "@/db/schema";
import { getOrCreateAuthenticatedUser } from "@/lib/auth";
import {
  buildMilestoneHandoverAad,
  buildSubmissionMasterAad,
  reencryptHandover,
} from "@/lib/crypto";
import { checkDistributedRateLimit, rateLimitResponse } from "@/lib/rate-limit";
import {
  handleOpportunityApiError,
  resolveOpportunityPayoutUnits,
  resolveTargetToken,
} from "../../_lib";

const selectWinnerSchema = z.object({
  submissionId: z.string().trim().min(1, "submissionId is required."),
  targetChainId: z
    .number()
    .int()
    .refine((id) => isSupportedChainId(id), "Unsupported payout network.")
    .optional(),
  targetTokenSymbol: z.enum(SUPPORTED_TOKEN_SYMBOLS).optional(),
});

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const user = await getOrCreateAuthenticatedUser(request);
    const rate = await checkDistributedRateLimit({
      key: `select-winner:${user.id}`,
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
    if (opp.origin !== "NATIVE" || opp.jobType !== "BOUNTY") {
      return NextResponse.json(
        { error: "Winner selection is only available for native bounties." },
        { status: 400 }
      );
    }
    if (opp.creatorId !== user.id) {
      return NextResponse.json(
        { error: "Only the opportunity creator can select a winner." },
        { status: 403 }
      );
    }
    if (opp.status !== "ACTIVE") {
      return NextResponse.json(
        { error: "A winner has already been selected or this bounty is closed." },
        { status: 409 }
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = selectWinnerSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Please provide a valid submissionId.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const [sub] = await db
      .select()
      .from(submissions)
      .where(
        and(
          eq(submissions.id, parsed.data.submissionId),
          eq(submissions.opportunityId, opp.id)
        )
      )
      .limit(1);

    if (!sub) {
      return NextResponse.json(
        { error: "Submission not found for this bounty." },
        { status: 404 }
      );
    }
    if (sub.status !== "SUBMITTED") {
      return NextResponse.json(
        { error: "This submission has already been processed." },
        { status: 409 }
      );
    }
    if (sub.talentId === user.id) {
      return NextResponse.json(
        { error: "You cannot select your own submission as the bounty winner." },
        { status: 409 }
      );
    }

    const [winner] = await db
      .select()
      .from(users)
      .where(eq(users.id, sub.talentId))
      .limit(1);

    if (!winner || !winner.walletAddress || !isAddress(winner.walletAddress)) {
      return NextResponse.json(
        { error: "Winner does not have a valid payout wallet address." },
        { status: 400 }
      );
    }
    if (
      user.walletAddress &&
      winner.walletAddress.toLowerCase() === user.walletAddress.toLowerCase()
    ) {
      return NextResponse.json(
        { error: "You cannot select a submission linked to your own wallet address." },
        { status: 409 }
      );
    }

    const tokenRes = resolveTargetToken({
      chainId: parsed.data.targetChainId,
      tokenSymbol: parsed.data.targetTokenSymbol,
      fallbackChainId: opp.budgetChainId ?? winner.defaultPayoutChainId,
      fallbackTokenSymbol: opp.budgetTokenSymbol ?? winner.defaultPayoutToken,
      compensationText: opp.compensationText,
    });
    if (!tokenRes.ok) {
      return NextResponse.json({ error: tokenRes.error }, { status: 400 });
    }

    const unitsRes = resolveOpportunityPayoutUnits(opp, tokenRes.token);
    if (!unitsRes.ok) {
      return NextResponse.json({ error: unitsRes.error }, { status: 400 });
    }

    const invoiceId = nanoid();
    const invoiceSlug = nanoid(21);
    const milestoneId = nanoid();
    const totalAmountUnits = unitsRes.units.toString();
    const expiresAt = new Date(Date.now() + 7 * 86_400_000);

    // Re-bind the master deliverable ciphertext from submission AAD to the new milestone AAD
    // (and upgrade key version / legacy rows) before claiming the bounty.
    const milestoneHandover = reencryptHandover(
      {
        ciphertext: sub.masterCiphertext,
        iv: sub.masterIv,
        authTag: sub.masterAuthTag,
      },
      {
        aad: buildSubmissionMasterAad(sub.id),
        allowLegacyUnbound: true,
      },
      {
        aad: buildMilestoneHandoverAad(milestoneId),
      }
    );

    // Atomically claim the ACTIVE bounty before creating payout records (prevents TOCTOU double-winner).
    const claimedOpps = await db
      .update(opportunities)
      .set({ status: "CLOSED" })
      .where(and(eq(opportunities.id, opp.id), eq(opportunities.status, "ACTIVE")))
      .returning({ id: opportunities.id });

    if (claimedOpps.length === 0) {
      return NextResponse.json(
        { error: "A winner has already been selected or this bounty is closed." },
        { status: 409 }
      );
    }

    let createdInvoices: Array<typeof invoices.$inferSelect>;
    let updatedSubmissions: Array<{
      id: string;
      opportunityId: string;
      talentId: string;
      previewUrl: string;
      previewSummary: string | null;
      proofSha256: string;
      status: string;
      invoiceId: string | null;
      createdAt: Date;
    }>;

    try {
      [createdInvoices, , updatedSubmissions] = await db.batch([
        db
          .insert(invoices)
          .values({
            id: invoiceId,
            slug: invoiceSlug,
            creatorId: user.id,
            opportunityId: opp.id,
            mode: "INVOICE",
            paymentType: "FULL",
            title: `Bounty Payout: ${opp.title}`,
            description: opp.description.slice(0, 500),
            recipientAddress: winner.walletAddress.toLowerCase(),
            targetChainId: tokenRes.token.chainId,
            targetTokenAddress: tokenRes.token.address,
            targetTokenSymbol: tokenRes.token.symbol,
            targetTokenDecimals: tokenRes.token.decimals,
            totalAmountUnits,
            status: "AWAITING_PAYMENT",
            expiresAt,
          })
          .returning(),
        db.insert(milestones).values({
          id: milestoneId,
          invoiceId,
          sequenceOrder: 1,
          title: "Bounty Master Handover",
          amountUnits: totalAmountUnits,
          status: "AWAITING_PAYMENT",
          handoverCiphertext: milestoneHandover.ciphertext,
          handoverIv: milestoneHandover.iv,
          handoverAuthTag: milestoneHandover.authTag,
          unlockedAt: null,
        }),
        db
          .update(submissions)
          .set({
            status: "WINNER_SELECTED",
            invoiceId,
          })
          .where(and(eq(submissions.id, sub.id), eq(submissions.status, "SUBMITTED")))
          .returning({
            id: submissions.id,
            opportunityId: submissions.opportunityId,
            talentId: submissions.talentId,
            previewUrl: submissions.previewUrl,
            previewSummary: submissions.previewSummary,
            proofSha256: submissions.proofSha256,
            status: submissions.status,
            invoiceId: submissions.invoiceId,
            createdAt: submissions.createdAt,
          }),
      ]);
    } catch (batchError) {
      await db
        .update(opportunities)
        .set({ status: "ACTIVE" })
        .where(and(eq(opportunities.id, opp.id), eq(opportunities.status, "CLOSED")))
        .catch(() => undefined);
      throw batchError;
    }

    return NextResponse.json(
      {
        paymentUrl: `/pay/${invoiceSlug}`,
        invoiceSlug,
        invoice: createdInvoices[0],
        submission: updatedSubmissions[0],
      },
      { status: 201 }
    );
  } catch (error) {
    return handleOpportunityApiError(error, "Unable to select bounty winner.");
  }
}
