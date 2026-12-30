import { and, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { NextResponse } from "next/server";
import { z } from "zod";
import { isSupportedEscrowChainId } from "@/config/chains";
import { getEscrowDeployment } from "@/config/escrow-contracts";
import { withRlsContext } from "@/db";
import {
  escrowContracts,
  escrowEvidence,
  escrowMilestones,
} from "@/db/schema";
import { AuthError, getOrCreateAuthenticatedUser } from "@/lib/auth";
import {
  buildEscrowFinalHandoverAad,
  buildEscrowReviewDeliverableAad,
  encryptHandover,
  sha256Hex,
} from "@/lib/crypto";
import {
  computeBytes32Hash,
  encodeSubmitDeliverableCalldata,
} from "@/lib/escrow/calldata";
import { resolveEscrowViewerRole } from "@/lib/escrow/serialization";
import { checkDistributedRateLimit, rateLimitResponse } from "@/lib/rate-limit";
import { verifySafeUrl } from "@/lib/url-safety";

const deliverableSchema = z.object({
  summary: z.string().trim().min(5).max(1500),
  reviewUrl: z.string().trim().max(2048).nullable().optional(),
  reviewNote: z.string().trim().max(1000).nullable().optional(),
  finalHandoverUrl: z.string().trim().max(2048).nullable().optional(),
  finalHandoverNote: z.string().trim().max(1000).nullable().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string; milestoneId: string }> }
) {
  try {
    const user = await getOrCreateAuthenticatedUser(request);
    const rate = await checkDistributedRateLimit({
      key: `escrow-deliverable:${user.id}`,
      limit: 20,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      return rateLimitResponse(rate);
    }

    const { id, milestoneId } = await context.params;
    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = deliverableSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Please check the deliverable submission fields.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const data = parsed.data;
    let normalizedReviewUrl: string | null = null;
    if (data.reviewUrl?.trim()) {
      const scan = await verifySafeUrl(data.reviewUrl.trim());
      if (!scan.safe || !scan.normalizedUrl) {
        return NextResponse.json(
          {
            error:
              "Review deliverable link must use an allowlisted HTTPS cloud host and pass safety scanning.",
            reason: scan.reason,
          },
          {
            status:
              scan.reason === "SAFETY_SCAN_UNCONFIGURED" ||
              scan.reason === "SAFETY_SCAN_PENDING"
                ? 503
                : 400,
          }
        );
      }
      normalizedReviewUrl = scan.normalizedUrl;
    }

    let normalizedFinalUrl: string | null = null;
    if (data.finalHandoverUrl?.trim()) {
      const scan = await verifySafeUrl(data.finalHandoverUrl.trim());
      if (!scan.safe || !scan.normalizedUrl) {
        return NextResponse.json(
          {
            error:
              "Final handover link must use an allowlisted HTTPS cloud host and pass safety scanning.",
            reason: scan.reason,
          },
          {
            status:
              scan.reason === "SAFETY_SCAN_UNCONFIGURED" ||
              scan.reason === "SAFETY_SCAN_PENDING"
                ? 503
                : 400,
          }
        );
      }
      normalizedFinalUrl = scan.normalizedUrl;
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
        if (resolveEscrowViewerRole(user, escrow) !== "PAYEE") {
          return {
            kind: "error" as const,
            status: 403,
            error: "Only the assigned talent can submit milestone deliverables.",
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
              eq(escrowMilestones.id, milestoneId),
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
          milestone.status !== "REVISION_REQUESTED"
        ) {
          return {
            kind: "error" as const,
            status: 409,
            error: `Deliverables can only be submitted when milestone is funded or awaiting revision (current: ${milestone.status}).`,
          };
        }

        const reviewPayload =
          normalizedReviewUrl || data.reviewNote?.trim()
            ? encryptHandover(
                JSON.stringify({
                  url: normalizedReviewUrl,
                  ...(data.reviewNote?.trim()
                    ? { note: data.reviewNote.trim() }
                    : {}),
                }),
                { aad: buildEscrowReviewDeliverableAad(milestone.id) }
              )
            : null;

        const finalPayload =
          normalizedFinalUrl || data.finalHandoverNote?.trim()
            ? encryptHandover(
                JSON.stringify({
                  url: normalizedFinalUrl,
                  ...(data.finalHandoverNote?.trim()
                    ? { note: data.finalHandoverNote.trim() }
                    : {}),
                }),
                { aad: buildEscrowFinalHandoverAad(milestone.id) }
              )
            : null;

        const canonicalDeliverable = JSON.stringify({
          milestoneId: milestone.id,
          summary: data.summary,
          reviewUrl: normalizedReviewUrl,
          hasFinalHandover: Boolean(finalPayload),
          submittedAt: new Date().toISOString(),
        });
        const deliverableHash = computeBytes32Hash(canonicalDeliverable);
        const contentSha256 = sha256Hex(canonicalDeliverable);

        await tx
          .update(escrowMilestones)
          .set({
            deliverableSummary: data.summary,
            deliverableHash,
            ...(reviewPayload
              ? {
                  reviewDeliverableCiphertext: reviewPayload.ciphertext,
                  reviewDeliverableIv: reviewPayload.iv,
                  reviewDeliverableAuthTag: reviewPayload.authTag,
                }
              : {}),
            ...(finalPayload
              ? {
                  finalHandoverCiphertext: finalPayload.ciphertext,
                  finalHandoverIv: finalPayload.iv,
                  finalHandoverAuthTag: finalPayload.authTag,
                }
              : {}),
            updatedAt: new Date(),
          })
          .where(eq(escrowMilestones.id, milestone.id));

        await tx.insert(escrowEvidence).values({
          id: nanoid(),
          escrowId: escrow.id,
          milestoneId: milestone.id,
          authorUserId: user.id,
          authorAddress: user.walletAddress.toLowerCase(),
          authorRole: "PAYEE",
          eventType: "DELIVERABLE_SUBMITTED",
          body: data.summary,
          attachmentUrl: normalizedReviewUrl,
          contentSha256,
        });

        const vaultAddress =
          escrow.contractAddress ??
          getEscrowDeployment(escrow.chainId).vaultAddress;

        const calldata = encodeSubmitDeliverableCalldata(
          escrow.onchainEscrowId as `0x${string}`,
          milestone.milestoneIndex,
          deliverableHash
        );

        return {
          kind: "ok" as const,
          body: {
            deliverableHash,
            contentSha256,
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
    return NextResponse.json(result.body);
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: "Unable to prepare milestone deliverable." },
      { status: 500 }
    );
  }
}
