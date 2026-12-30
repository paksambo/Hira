import { and, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { NextResponse } from "next/server";
import { z } from "zod";
import { isSupportedEscrowChainId } from "@/config/chains";
import { getEscrowDeployment } from "@/config/escrow-contracts";
import { withRlsContext } from "@/db";
import {
  escrowContracts,
  escrowDisputes,
  escrowEvidence,
  escrowMilestones,
} from "@/db/schema";
import { AuthError, getOrCreateAuthenticatedUser } from "@/lib/auth";
import { sha256Hex } from "@/lib/crypto";
import { isConfiguredArbiterWallet } from "@/lib/escrow/arbiter-auth";
import {
  computeBytes32Hash,
  encodeResolveDisputeCalldata,
} from "@/lib/escrow/calldata";
import { resolveEscrowViewerRole } from "@/lib/escrow/serialization";
import { checkDistributedRateLimit, rateLimitResponse } from "@/lib/rate-limit";
import { verifySafeUrl } from "@/lib/url-safety";

const evidenceSchema = z.object({
  body: z.string().trim().min(5).max(3000),
  attachmentUrl: z.string().trim().max(2048).nullable().optional(),
  prepareArbiterRuling: z.boolean().optional(),
  payeeBps: z.number().int().min(0).max(10_000).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string; disputeId: string }> }
) {
  try {
    const user = await getOrCreateAuthenticatedUser(request);
    const rate = await checkDistributedRateLimit({
      key: `escrow-evidence:${user.id}`,
      limit: 30,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      return rateLimitResponse(rate);
    }

    const { id, disputeId } = await context.params;
    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = evidenceSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid evidence submission.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    let safeAttachmentUrl: string | null = null;
    if (parsed.data.attachmentUrl?.trim()) {
      const scan = await verifySafeUrl(parsed.data.attachmentUrl.trim());
      if (!scan.safe || !scan.normalizedUrl) {
        return NextResponse.json(
          {
            error:
              "Attachment URL must use an allowlisted HTTPS cloud host and pass safety scanning.",
            reason: scan.reason,
          },
          { status: 400 }
        );
      }
      safeAttachmentUrl = scan.normalizedUrl;
    }

    const isArbiter = isConfiguredArbiterWallet(user.walletAddress);

    const result = await withRlsContext(
      {
        userId: user.id,
        walletAddress: user.walletAddress,
        escrowId: id,
        accessMode: isArbiter ? "escrow_arbiter" : "standard",
      },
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
        if (viewerRole === "NONE") {
          return { kind: "error" as const, status: 403, error: "Forbidden." };
        }

        const [dispute] = await tx
          .select()
          .from(escrowDisputes)
          .where(
            and(
              eq(escrowDisputes.id, disputeId),
              eq(escrowDisputes.escrowId, escrow.id)
            )
          )
          .limit(1);
        if (!dispute) {
          return {
            kind: "error" as const,
            status: 404,
            error: "Dispute not found.",
          };
        }

        const canonical = JSON.stringify({
          disputeId: dispute.id,
          role: viewerRole,
          body: parsed.data.body,
          attachmentUrl: safeAttachmentUrl,
        });
        const contentSha256 = sha256Hex(canonical);

        const [entry] = await tx
          .insert(escrowEvidence)
          .values({
            id: nanoid(),
            escrowId: escrow.id,
            milestoneId: dispute.milestoneId,
            disputeId: dispute.id,
            authorUserId: user.id,
            authorAddress: user.walletAddress.toLowerCase(),
            authorRole: viewerRole,
            eventType: "EVIDENCE_ADDED",
            body: parsed.data.body,
            attachmentUrl: safeAttachmentUrl,
            contentSha256,
          })
          .returning();

        let arbiterRulingTx: {
          to: string;
          data: `0x${string}`;
          chainId: number;
          rulingHash: `0x${string}`;
        } | null = null;

        if (
          parsed.data.prepareArbiterRuling &&
          viewerRole === "ARBITER" &&
          parsed.data.payeeBps !== undefined &&
          escrow.onchainEscrowId &&
          isSupportedEscrowChainId(escrow.chainId)
        ) {
          const [milestone] = await tx
            .select()
            .from(escrowMilestones)
            .where(eq(escrowMilestones.id, dispute.milestoneId))
            .limit(1);

          const vaultAddress =
            escrow.contractAddress ??
            getEscrowDeployment(escrow.chainId).vaultAddress;

          if (milestone && vaultAddress) {
            const rulingHash = computeBytes32Hash(
              JSON.stringify({
                disputeId: dispute.id,
                payeeBps: parsed.data.payeeBps,
                rulingNotes: parsed.data.body,
              })
            );

            await tx
              .update(escrowDisputes)
              .set({
                arbiterRulingNotes: parsed.data.body,
                arbiterRulingHash: rulingHash,
                updatedAt: new Date(),
              })
              .where(eq(escrowDisputes.id, dispute.id));

            arbiterRulingTx = {
              to: vaultAddress,
              chainId: escrow.chainId,
              rulingHash,
              data: encodeResolveDisputeCalldata(
                escrow.onchainEscrowId as `0x${string}`,
                milestone.milestoneIndex,
                parsed.data.payeeBps,
                rulingHash
              ),
            };
          }
        }

        return {
          kind: "ok" as const,
          body: { evidence: entry, arbiterRulingTx },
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
      { error: "Unable to append dispute evidence." },
      { status: 500 }
    );
  }
}
