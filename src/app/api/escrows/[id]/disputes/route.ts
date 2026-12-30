import { and, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { NextResponse } from "next/server";
import { z } from "zod";
import { isSupportedEscrowChainId } from "@/config/chains";
import { getEscrowDeployment } from "@/config/escrow-contracts";
import { withRlsContext } from "@/db";
import {
  ESCROW_DISPUTE_REASONS,
  escrowContracts,
  escrowDisputes,
  escrowEvidence,
  escrowMilestones,
} from "@/db/schema";
import { AuthError, getOrCreateAuthenticatedUser } from "@/lib/auth";
import { sha256Hex } from "@/lib/crypto";
import {
  computeBytes32Hash,
  encodeOpenDisputeCalldata,
} from "@/lib/escrow/calldata";
import { resolveEscrowViewerRole } from "@/lib/escrow/serialization";
import { checkDistributedRateLimit, rateLimitResponse } from "@/lib/rate-limit";
import { verifySafeUrl } from "@/lib/url-safety";

const openDisputeSchema = z.object({
  milestoneId: z.string().trim().min(1),
  reasonCategory: z.enum(ESCROW_DISPUTE_REASONS).default("OTHER"),
  reasonSummary: z
    .string()
    .trim()
    .min(15, "Provide a clear dispute summary (at least 15 characters).")
    .max(2000),
  evidenceUrl: z.string().trim().max(2048).nullable().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getOrCreateAuthenticatedUser(request);
    const rate = await checkDistributedRateLimit({
      key: `escrow-dispute-open:${user.id}`,
      limit: 10,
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

    const parsed = openDisputeSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Please check the dispute details.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    let safeEvidenceUrl: string | null = null;
    if (parsed.data.evidenceUrl?.trim()) {
      const scan = await verifySafeUrl(parsed.data.evidenceUrl.trim());
      if (!scan.safe || !scan.normalizedUrl) {
        return NextResponse.json(
          {
            error:
              "Evidence link must use an allowlisted HTTPS cloud host and pass safety scanning.",
            reason: scan.reason,
          },
          { status: 400 }
        );
      }
      safeEvidenceUrl = scan.normalizedUrl;
    }

    const result = await withRlsContext(
      { userId: user.id, walletAddress: user.walletAddress },
      async (tx) => {
        const [escrow] = await tx
          .select()
          .from(escrowContracts)
          .where(eq(escrowContracts.id, id))
          .limit(1);
        if (!escrow) {
          return { kind: "error" as const, status: 404, error: "Escrow not found." };
        }

        const viewerRole = resolveEscrowViewerRole(user, escrow);
        if (viewerRole !== "PAYER" && viewerRole !== "PAYEE") {
          return {
            kind: "error" as const,
            status: 403,
            error: "Only the client or talent can open a dispute.",
          };
        }

        if (!escrow.onchainEscrowId || !isSupportedEscrowChainId(escrow.chainId)) {
          return {
            kind: "error" as const,
            status: 409,
            error: "Escrow contract is not deployed on-chain yet.",
          };
        }

        const [milestone] = await tx
          .select()
          .from(escrowMilestones)
          .where(
            and(
              eq(escrowMilestones.id, parsed.data.milestoneId),
              eq(escrowMilestones.escrowId, escrow.id)
            )
          )
          .limit(1);
        if (!milestone) {
          return {
            kind: "error" as const,
            status: 404,
            error: "Escrow milestone not found.",
          };
        }

        if (
          milestone.status !== "FUNDED" &&
          milestone.status !== "DELIVERED" &&
          milestone.status !== "REVISION_REQUESTED"
        ) {
          return {
            kind: "error" as const,
            status: 409,
            error: `Milestone cannot be disputed while in ${milestone.status} state.`,
          };
        }

        const canonicalReason = JSON.stringify({
          milestoneId: milestone.id,
          category: parsed.data.reasonCategory,
          summary: parsed.data.reasonSummary,
          evidenceUrl: safeEvidenceUrl,
        });
        const reasonHash = computeBytes32Hash(canonicalReason);
        const disputeId = nanoid();

        const [upsertedDispute] = await tx
          .insert(escrowDisputes)
          .values({
            id: disputeId,
            escrowId: escrow.id,
            milestoneId: milestone.id,
            openedByUserId: user.id,
            openedByAddress: user.walletAddress.toLowerCase(),
            status: "OPEN_NEGOTIATION",
            reasonCategory: parsed.data.reasonCategory,
            reasonSummary: parsed.data.reasonSummary,
            reasonHash,
          })
          .onConflictDoUpdate({
            target: escrowDisputes.milestoneId,
            set: {
              reasonCategory: parsed.data.reasonCategory,
              reasonSummary: parsed.data.reasonSummary,
              reasonHash,
              updatedAt: new Date(),
            },
          })
          .returning();

        await tx.insert(escrowEvidence).values({
          id: nanoid(),
          escrowId: escrow.id,
          milestoneId: milestone.id,
          disputeId: upsertedDispute?.id ?? disputeId,
          authorUserId: user.id,
          authorAddress: user.walletAddress.toLowerCase(),
          authorRole: viewerRole,
          eventType: "DISPUTE_OPENED",
          body: `[${parsed.data.reasonCategory}] ${parsed.data.reasonSummary}`,
          attachmentUrl: safeEvidenceUrl,
          contentSha256: sha256Hex(canonicalReason),
        });

        const vaultAddress =
          escrow.contractAddress ??
          getEscrowDeployment(escrow.chainId).vaultAddress;
        const calldata = encodeOpenDisputeCalldata(
          escrow.onchainEscrowId as `0x${string}`,
          milestone.milestoneIndex,
          reasonHash
        );

        return {
          kind: "ok" as const,
          body: {
            dispute: upsertedDispute,
            reasonHash,
            txRequest: vaultAddress
              ? {
                  to: vaultAddress,
                  data: calldata,
                  chainId: escrow.chainId,
                }
              : null,
          },
        };
      }
    );

    if (result.kind === "error") {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json(result.body, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: "Unable to open dispute." },
      { status: 500 }
    );
  }
}
