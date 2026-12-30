import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import {
  countOpportunityProposalsRls,
  listOpportunityProposalsRls,
  listOpportunitySubmissionsRls,
  withRlsContext,
} from "@/db";
import { opportunities } from "@/db/schema";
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
    const viewer = await getOptionalUser(request);

    const detail = await withRlsContext(
      { userId: viewer?.id ?? null, walletAddress: viewer?.walletAddress ?? null },
      async (tx) => {
        const [opp] = await tx
          .select()
          .from(opportunities)
          .where(eq(opportunities.id, id))
          .limit(1);

        if (!opp) {
          return null;
        }

        const isCreator = Boolean(viewer && opp.creatorId === viewer.id);
        const repMap =
          opp.origin === "NATIVE" && opp.creatorId
            ? await getReputationMap(tx, [opp.creatorId])
            : new Map();
        const reputation =
          (opp.creatorId ? repMap.get(opp.creatorId) : undefined) ??
          EMPTY_REPUTATION;

        // Never select or expose masterCiphertext, masterIv, or masterAuthTag.
        const submissionRows =
          opp.jobType === "BOUNTY"
            ? await listOpportunitySubmissionsRls(tx, opp.id)
            : [];

        const proposalCount =
          opp.jobType === "CONTRACT"
            ? await countOpportunityProposalsRls(tx, opp.id)
            : 0;

        const proposalRows =
          opp.jobType === "CONTRACT" && viewer
            ? await listOpportunityProposalsRls(tx, opp.id)
            : [];

        return {
          opp,
          isCreator,
          reputation,
          submissionRows,
          proposalRows,
          proposalCount,
        };
      }
    );

    if (!detail) {
      return NextResponse.json({ error: "Opportunity not found." }, { status: 404 });
    }

    const {
      opp,
      isCreator,
      reputation,
      submissionRows,
      proposalRows,
      proposalCount,
    } = detail;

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
            : row.creatorWalletAddress
              ? {
                  displayName: row.creatorDisplayName,
                  email: row.creatorEmail,
                  telegramHandle: row.creatorTelegram,
                  walletAddress: row.creatorWalletAddress,
                }
              : null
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
          proposals: Math.max(proposalCount, visibleProposals.length),
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    return handleOpportunityApiError(error, "Unable to load opportunity details.");
  }
}
