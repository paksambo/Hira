import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { isSupportedChainId } from "@/config/chains";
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
import { getTransferStatus } from "@/lib/lifi";
import {
  NOT_FOUND_GRACE_MS,
  STALE_PROCESSING_TTL_MS,
} from "@/lib/payment-verification";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string; attemptId: string }> }
) {
  try {
    const user = await getOrCreateAuthenticatedUser(request);
    const { id, attemptId } = await context.params;

    const loaded = await withRlsContext(
      { userId: user.id, walletAddress: user.walletAddress },
      async (tx) => {
        const [escrow] = await tx
          .select()
          .from(escrowContracts)
          .where(eq(escrowContracts.id, id))
          .limit(1);
        if (!escrow) return { kind: "not_found" as const };
        if (resolveEscrowViewerRole(user, escrow) === "NONE") {
          return { kind: "forbidden" as const };
        }
        const [attempt] = await tx
          .select()
          .from(escrowFundingAttempts)
          .where(
            and(
              eq(escrowFundingAttempts.id, attemptId),
              eq(escrowFundingAttempts.escrowId, escrow.id)
            )
          )
          .limit(1);
        if (!attempt) return { kind: "attempt_not_found" as const };
        return { kind: "ok" as const, escrow, attempt };
      }
    );

    if (loaded.kind === "not_found") {
      return NextResponse.json({ error: "Escrow not found." }, { status: 404 });
    }
    if (loaded.kind === "forbidden") {
      return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    }
    if (loaded.kind === "attempt_not_found") {
      return NextResponse.json(
        { error: "Funding attempt not found." },
        { status: 404 }
      );
    }

    const { escrow, attempt } = loaded;
    if (
      attempt.status === "CONFIRMED" ||
      attempt.status === "FAILED" ||
      attempt.status === "REFUNDED"
    ) {
      return NextResponse.json(
        { attempt },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    const now = new Date();
    const ageMs = now.getTime() - attempt.createdAt.getTime();
    const isDirect =
      attempt.lifiTool === ESCROW_DIRECT_FUND_TOOL ||
      (attempt.sourceChainId === escrow.chainId &&
        attempt.sourceTokenAddress.toLowerCase() ===
          escrow.tokenAddress.toLowerCase());

    if (isDirect) {
      const sync = await syncEscrowTransaction({
        escrowId: escrow.id,
        txHash: attempt.sourceTxHash as `0x${string}`,
        actorUserId: user.id,
        actorWallet: user.walletAddress,
      });
      if (sync.ok && sync.eventNames.includes("MilestoneFunded")) {
        const updated = await withRlsContext(
          { userId: user.id, walletAddress: user.walletAddress },
          async (tx) => {
            const [row] = await tx
              .update(escrowFundingAttempts)
              .set({
                status: "CONFIRMED",
                destTxHash: attempt.sourceTxHash,
                updatedAt: now,
              })
              .where(eq(escrowFundingAttempts.id, attempt.id))
              .returning();
            return row ?? attempt;
          }
        );
        return NextResponse.json({ attempt: updated, sync });
      }
      if (sync.code === "TX_REVERTED") {
        const failed = await withRlsContext(
          { userId: user.id, walletAddress: user.walletAddress },
          async (tx) => {
            const [row] = await tx
              .update(escrowFundingAttempts)
              .set({
                status: "FAILED",
                failureReason: sync.error ?? "Transaction reverted on-chain.",
                updatedAt: now,
              })
              .where(eq(escrowFundingAttempts.id, attempt.id))
              .returning();
            return row ?? attempt;
          }
        );
        return NextResponse.json({ attempt: failed, sync });
      }
      return NextResponse.json({ attempt, sync });
    }

    if (
      !isSupportedChainId(attempt.sourceChainId) ||
      !isSupportedChainId(escrow.chainId)
    ) {
      return NextResponse.json(
        { error: "Unsupported cross-chain route configuration." },
        { status: 400 }
      );
    }

    const lifiStatus = await getTransferStatus({
      txHash: attempt.sourceTxHash,
      fromChainId: attempt.sourceChainId,
      toChainId: escrow.chainId,
      tool: attempt.lifiTool ?? undefined,
    });

    async function failAttemptAndResetMilestones(
      status: "FAILED" | "REFUNDED",
      reason: string | null,
      destTxHash?: string | null
    ) {
      return withRlsContext(
        { userId: user.id, walletAddress: user.walletAddress },
        async (tx) => {
          const allMs = await tx
            .select()
            .from(escrowMilestones)
            .where(eq(escrowMilestones.escrowId, escrow.id));
          const set = new Set(attempt.milestoneIndexes);
          for (const m of allMs) {
            if (set.has(m.milestoneIndex) && m.status === "FUNDING_PENDING") {
              await tx
                .update(escrowMilestones)
                .set({ status: "UNFUNDED", updatedAt: now })
                .where(eq(escrowMilestones.id, m.id));
            }
          }
          const [row] = await tx
            .update(escrowFundingAttempts)
            .set({
              status,
              failureReason: reason,
              ...(destTxHash ? { destTxHash: destTxHash.toLowerCase() } : {}),
              updatedAt: now,
            })
            .where(eq(escrowFundingAttempts.id, attempt.id))
            .returning();
          return row ?? attempt;
        }
      );
    }

    if (lifiStatus.status === "FAILED" || lifiStatus.status === "REFUNDED") {
      const updated = await failAttemptAndResetMilestones(
        lifiStatus.status,
        lifiStatus.message ?? null
      );
      return NextResponse.json({ attempt: updated, lifi: lifiStatus });
    }

    if (lifiStatus.status === "NOT_FOUND" && ageMs >= NOT_FOUND_GRACE_MS) {
      const updated = await failAttemptAndResetMilestones(
        "FAILED",
        "Bridge transfer was not indexed within the grace window."
      );
      return NextResponse.json({ attempt: updated, lifi: lifiStatus });
    }

    if (
      (lifiStatus.status === "SUBMITTED" || lifiStatus.status === "BRIDGING") &&
      ageMs >= STALE_PROCESSING_TTL_MS
    ) {
      const updated = await failAttemptAndResetMilestones(
        "FAILED",
        "Cross-chain funding timed out before confirmation."
      );
      return NextResponse.json({ attempt: updated, lifi: lifiStatus });
    }

    if (lifiStatus.status === "COMPLETED" && lifiStatus.destTxHash) {
      const sync = await syncEscrowTransaction({
        escrowId: escrow.id,
        txHash: lifiStatus.destTxHash as `0x${string}`,
        actorUserId: user.id,
        actorWallet: user.walletAddress,
      });

      if (sync.ok && sync.eventNames.includes("MilestoneFunded")) {
        const updated = await withRlsContext(
          { userId: user.id, walletAddress: user.walletAddress },
          async (tx) => {
            const [row] = await tx
              .update(escrowFundingAttempts)
              .set({
                status: "CONFIRMED",
                destTxHash: lifiStatus.destTxHash!.toLowerCase(),
                failureReason: null,
                updatedAt: now,
              })
              .where(eq(escrowFundingAttempts.id, attempt.id))
              .returning();
            return row ?? attempt;
          }
        );
        return NextResponse.json({ attempt: updated, lifi: lifiStatus, sync });
      }

      if (sync.ok && sync.eventNames.includes("BridgeDepositRefunded")) {
        const updated = await failAttemptAndResetMilestones(
          "REFUNDED",
          "Escrow state changed in transit; bridged tokens were automatically refunded to payer.",
          lifiStatus.destTxHash
        );
        return NextResponse.json({ attempt: updated, lifi: lifiStatus, sync });
      }

      return NextResponse.json({ attempt, lifi: lifiStatus, sync });
    }

    return NextResponse.json(
      { attempt, lifi: lifiStatus },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: "Unable to check escrow funding status." },
      { status: 500 }
    );
  }
}
