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
import { sha256Hex } from "@/lib/crypto";
import {
  computeBytes32Hash,
  encodeRequestRevisionCalldata,
} from "@/lib/escrow/calldata";
import { resolveEscrowViewerRole } from "@/lib/escrow/serialization";
import { checkDistributedRateLimit, rateLimitResponse } from "@/lib/rate-limit";

const revisionSchema = z.object({
  notes: z
    .string()
    .trim()
    .min(10, "Describe what needs revision (min 10 chars).")
    .max(2000),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string; milestoneId: string }> }
) {
  try {
    const user = await getOrCreateAuthenticatedUser(request);
    const rate = await checkDistributedRateLimit({
      key: `escrow-revision:${user.id}`,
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

    const parsed = revisionSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Provide clear revision feedback.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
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
        if (resolveEscrowViewerRole(user, escrow) !== "PAYER") {
          return {
            kind: "error" as const,
            status: 403,
            error: "Only the contract client can request revisions.",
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
        if (milestone.status !== "DELIVERED") {
          return {
            kind: "error" as const,
            status: 409,
            error: "Revisions can only be requested while a milestone is in review.",
          };
        }
        if (milestone.revisionCount >= escrow.maxRevisions) {
          return {
            kind: "error" as const,
            status: 409,
            error: `Maximum revision limit (${escrow.maxRevisions}) has been reached. Approve the milestone or open a dispute.`,
            code: "MAX_REVISIONS_EXCEEDED",
          };
        }

        const reasonHash = computeBytes32Hash(
          JSON.stringify({
            milestoneId: milestone.id,
            revision: milestone.revisionCount + 1,
            notes: parsed.data.notes,
          })
        );

        await tx.insert(escrowEvidence).values({
          id: nanoid(),
          escrowId: escrow.id,
          milestoneId: milestone.id,
          authorUserId: user.id,
          authorAddress: user.walletAddress.toLowerCase(),
          authorRole: "PAYER",
          eventType: "REVISION_REQUESTED",
          body: parsed.data.notes,
          contentSha256: sha256Hex(parsed.data.notes),
        });

        const vaultAddress =
          escrow.contractAddress ??
          getEscrowDeployment(escrow.chainId).vaultAddress;
        const calldata = encodeRequestRevisionCalldata(
          escrow.onchainEscrowId as `0x${string}`,
          milestone.milestoneIndex,
          reasonHash
        );

        return {
          kind: "ok" as const,
          body: {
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
      return NextResponse.json(
        { error: result.error, ...(result.code ? { code: result.code } : {}) },
        { status: result.status }
      );
    }
    return NextResponse.json(result.body);
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: "Unable to prepare revision request." },
      { status: 500 }
    );
  }
}
