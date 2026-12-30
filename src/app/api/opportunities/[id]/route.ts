import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import {
  invoices,
  opportunities,
  proposals,
  submissions,
  users,
} from "@/db/schema";
import {
  EMPTY_REPUTATION,
  getOptionalUser,
  getReputationMap,
  handleOpportunityApiError,
  resolveStoredBudgetDecimals,
} from "../_lib";
import {
  checkDistributedRateLimit,
  getClientIp,
  rateLimitResponse,
} from "@/lib/rate-limit";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const rate = await checkDistributedRateLimit({
      key: `opportunities-detail-get:${getClientIp(request)}`,
      limit: 120,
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

    const viewer = await getOptionalUser(request);
    const isCreator = Boolean(viewer && opp.creatorId === viewer.id);

    const repMap =
      opp.origin === "NATIVE" && opp.creatorId
        ? await getReputationMap(db, [opp.creatorId])
        : new Map();
    const reputation =
      (opp.creatorId ? repMap.get(opp.creatorId) : undefined) ?? EMPTY_REPUTATION;

    // Never select or expose masterCiphertext, masterIv, or masterAuthTag.
    const submissionRows =
      opp.jobType === "BOUNTY"
        ? await db
            .select({
              id: submissions.id,
              opportunityId: submissions.opportunityId,
              talentId: submissions.talentId,
              talentName: users.displayName,
              talentWalletAddress: users.walletAddress,
              previewUrl: submissions.previewUrl,
              previewSummary: submissions.previewSummary,
              proofSha256: submissions.proofSha256,
              status: submissions.status,
              invoiceId: submissions.invoiceId,
              invoiceSlug: invoices.slug,
              createdAt: submissions.createdAt,
            })
            .from(submissions)
            .innerJoin(users, eq(submissions.talentId, users.id))
            .leftJoin(invoices, eq(submissions.invoiceId, invoices.id))
            .where(eq(submissions.opportunityId, opp.id))
            .orderBy(desc(submissions.createdAt))
            .limit(100)
        : [];

    const sanitizedSubmissions = submissionRows.map((row) => {
      const isMine = Boolean(viewer && row.talentId === viewer.id);
      const canViewPrivateFields = isCreator || isMine;

      return {
        id: row.id,
        opportunityId: row.opportunityId,
        talentId: row.talentId,
        talentName: row.talentName,
        talentWalletAddress: canViewPrivateFields ? row.talentWalletAddress : null,
        previewUrl: row.previewUrl,
        previewSummary: row.previewSummary,
        proofSha256: row.proofSha256,
        status: row.status,
        invoiceId: canViewPrivateFields ? row.invoiceId : null,
        invoiceSlug: canViewPrivateFields ? row.invoiceSlug : null,
        createdAt: row.createdAt,
        isMine,
      };
    });

    const proposalRows =
      opp.jobType === "CONTRACT"
        ? await db
            .select({
              id: proposals.id,
              opportunityId: proposals.opportunityId,
              talentId: proposals.talentId,
              talentName: users.displayName,
              talentWalletAddress: users.walletAddress,
              talentEmail: users.email,
              talentTelegram: users.telegramHandle,
              pitch: proposals.pitch,
              portfolioUrl: proposals.portfolioUrl,
              proposedBudgetUnits: proposals.proposedBudgetUnits,
              status: proposals.status,
              invoiceId: proposals.invoiceId,
              invoiceSlug: invoices.slug,
              createdAt: proposals.createdAt,
            })
            .from(proposals)
            .innerJoin(users, eq(proposals.talentId, users.id))
            .leftJoin(invoices, eq(proposals.invoiceId, invoices.id))
            .where(eq(proposals.opportunityId, opp.id))
            .orderBy(desc(proposals.createdAt))
        : [];

    let creatorContact: {
      displayName: string | null;
      email: string | null;
      telegramHandle: string | null;
      walletAddress: string;
    } | null = null;

    if (
      opp.creatorId &&
      viewer &&
      !isCreator &&
      proposalRows.some((p) => p.talentId === viewer.id && p.status === "HIRED")
    ) {
      const [creator] = await db
        .select({
          displayName: users.displayName,
          email: users.email,
          telegramHandle: users.telegramHandle,
          walletAddress: users.walletAddress,
        })
        .from(users)
        .where(eq(users.id, opp.creatorId))
        .limit(1);
      if (creator) creatorContact = creator;
    }

    const visibleProposals = proposalRows
      .filter((row) => isCreator || (viewer && row.talentId === viewer.id))
      .map((row) => {
        const isMine = Boolean(viewer && row.talentId === viewer.id);
        const isHiredParticipant = row.status === "HIRED" && (isCreator || isMine);

        const contact = isHiredParticipant
          ? isCreator
            ? {
                displayName: row.talentName,
                email: row.talentEmail,
                telegramHandle: row.talentTelegram,
                walletAddress: row.talentWalletAddress,
              }
            : creatorContact
          : null;

        return {
          id: row.id,
          opportunityId: row.opportunityId,
          talentId: row.talentId,
          talentName: row.talentName,
          talentWalletAddress: row.talentWalletAddress,
          pitch: row.pitch,
          portfolioUrl: row.portfolioUrl,
          proposedBudgetUnits: row.proposedBudgetUnits,
          status: row.status,
          invoiceId: row.invoiceId,
          invoiceSlug: row.invoiceSlug,
          isMine,
          contact,
          createdAt: row.createdAt,
        };
      });

    return NextResponse.json(
      {
        opportunity: {
          ...opp,
          updatedAt: opp.scrapedAt,
          budgetDecimals: resolveStoredBudgetDecimals(opp),
          reputation,
        },
        viewer: { userId: viewer?.id ?? null, isCreator },
        submissions: sanitizedSubmissions,
        proposals: visibleProposals,
        counts: {
          submissions: sanitizedSubmissions.length,
          proposals: proposalRows.length,
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    return handleOpportunityApiError(error, "Unable to load opportunity details.");
  }
}
