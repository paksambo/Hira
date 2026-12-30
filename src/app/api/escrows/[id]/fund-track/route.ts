import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { NextResponse } from "next/server";
import { isAddress } from "viem";
import { z } from "zod";
import { isSupportedEscrowChainId } from "@/config/chains";
import { getEscrowTokenByAddress } from "@/config/tokens";
import { withRlsContext } from "@/db";
import {
  escrowContracts,
  escrowFundingAttempts,
  escrowMilestones,
} from "@/db/schema";
import { AuthError, getOrCreateAuthenticatedUser } from "@/lib/auth";
import { syncEscrowTransaction } from "@/lib/escrow/indexer";
import { ESCROW_DIRECT_FUND_TOOL } from "@/lib/escrow/lifi-composer";
import { resolveEscrowViewerRole } from "@/lib/escrow/serialization";
import { toBigIntUnits } from "@/lib/money";
import { TX_HASH_REGEX } from "@/lib/payment-verification";
import { checkDistributedRateLimit, rateLimitResponse } from "@/lib/rate-limit";

const fundTrackSchema = z.object({
  milestoneIndexes: z.array(z.number().int().min(0)).min(1),
  senderAddress: z
    .string()
    .trim()
    .refine((v) => isAddress(v), "Invalid sender wallet address."),
  sourceChainId: z.number().int(),
  sourceTokenAddress: z
    .string()
    .trim()
    .refine((v) => isAddress(v), "Invalid source token address."),
  sourceAmountUnits: z.string().trim().min(1),
  minAmountOutUnits: z.string().trim().min(1),
  lifiTool: z.string().trim().max(120).optional(),
  sourceTxHash: z
    .string()
    .trim()
    .refine((v) => TX_HASH_REGEX.test(v), "Invalid transaction hash."),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getOrCreateAuthenticatedUser(request);
    const rate = await checkDistributedRateLimit({
      key: `escrow-fund-track:${user.id}`,
      limit: 20,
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

    const parsed = fundTrackSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid funding tracking payload.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const body = parsed.data;
    if (!isSupportedEscrowChainId(body.sourceChainId)) {
      return NextResponse.json(
        { error: "Unsupported source network." },
        { status: 400 }
      );
    }

    const sourceToken = getEscrowTokenByAddress(
      body.sourceChainId,
      body.sourceTokenAddress
    );
    if (!sourceToken) {
      return NextResponse.json(
        { error: "Unsupported source token." },
        { status: 400 }
      );
    }

    let sourceAmountUnits: bigint;
    let minAmountOutUnits: bigint;
    try {
      sourceAmountUnits = toBigIntUnits(body.sourceAmountUnits);
      minAmountOutUnits = toBigIntUnits(body.minAmountOutUnits);
      if (sourceAmountUnits <= 0n || minAmountOutUnits <= 0n) {
        throw new Error("zero");
      }
    } catch {
      return NextResponse.json(
        { error: "Funding amounts must be positive integer base units." },
        { status: 400 }
      );
    }

    const normalizedHash = body.sourceTxHash.toLowerCase();

    const recordResult = await withRlsContext(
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
            error: "Only the escrow client can track funding deposits.",
          };
        }

        const [existing] = await tx
          .select()
          .from(escrowFundingAttempts)
          .where(eq(escrowFundingAttempts.sourceTxHash, normalizedHash))
          .limit(1);

        if (existing) {
          if (existing.escrowId !== escrow.id) {
            return {
              kind: "error" as const,
              status: 409,
              error: "Transaction hash is already linked to another escrow.",
            };
          }
          return { kind: "existing" as const, attempt: existing };
        }

        const isDirect =
          body.lifiTool === ESCROW_DIRECT_FUND_TOOL ||
          (body.sourceChainId === escrow.chainId &&
            sourceToken.address.toLowerCase() ===
              escrow.tokenAddress.toLowerCase());

        const attemptId = nanoid();
        const [created] = await tx
          .insert(escrowFundingAttempts)
          .values({
            id: attemptId,
            escrowId: escrow.id,
            milestoneIndexes: Array.from(new Set(body.milestoneIndexes)).sort(
              (a, b) => a - b
            ),
            senderAddress: body.senderAddress.toLowerCase(),
            sourceChainId: body.sourceChainId,
            sourceTokenAddress: sourceToken.address,
            sourceAmountUnits: sourceAmountUnits.toString(),
            minAmountOutUnits: minAmountOutUnits.toString(),
            lifiTool: body.lifiTool ?? null,
            sourceTxHash: normalizedHash,
            status: isDirect ? "SUBMITTED" : "BRIDGING",
          })
          .returning();

        if (!isDirect) {
          const allMs = await tx
            .select()
            .from(escrowMilestones)
            .where(eq(escrowMilestones.escrowId, escrow.id));
          const targetSet = new Set(body.milestoneIndexes);
          for (const m of allMs) {
            if (targetSet.has(m.milestoneIndex) && m.status === "UNFUNDED") {
              await tx
                .update(escrowMilestones)
                .set({ status: "FUNDING_PENDING", updatedAt: new Date() })
                .where(eq(escrowMilestones.id, m.id));
            }
          }
        }

        return {
          kind: "created" as const,
          escrowId: escrow.id,
          attempt: created!,
          isDirect,
        };
      }
    );

    if (recordResult.kind === "error") {
      return NextResponse.json(
        { error: recordResult.error },
        { status: recordResult.status }
      );
    }
    if (recordResult.kind === "existing") {
      return NextResponse.json({
        attempt: recordResult.attempt,
        idempotent: true,
      });
    }

    if (recordResult.isDirect) {
      const syncResult = await syncEscrowTransaction({
        escrowId: recordResult.escrowId,
        txHash: normalizedHash as `0x${string}`,
        actorUserId: user.id,
        actorWallet: user.walletAddress,
      });
      if (syncResult.ok && syncResult.eventNames.includes("MilestoneFunded")) {
        const confirmed = await withRlsContext(
          { userId: user.id, walletAddress: user.walletAddress },
          async (tx) => {
            const [row] = await tx
              .update(escrowFundingAttempts)
              .set({
                status: "CONFIRMED",
                destTxHash: normalizedHash,
                updatedAt: new Date(),
              })
              .where(eq(escrowFundingAttempts.id, recordResult.attempt.id))
              .returning();
            return row ?? recordResult.attempt;
          }
        );

        return NextResponse.json(
          { attempt: confirmed, synced: true, syncResult },
          { status: 201 }
        );
      }
    }

    return NextResponse.json(
      { attempt: recordResult.attempt, synced: false },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { error: "Unable to track escrow funding." },
      { status: 500 }
    );
  }
}
