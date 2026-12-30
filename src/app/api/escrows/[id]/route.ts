import { asc, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { isSupportedEscrowChainId } from "@/config/chains";
import { getEscrowDeployment } from "@/config/escrow-contracts";
import { withRlsContext } from "@/db";
import {
  escrowContracts,
  escrowDisputes,
  escrowEvidence,
  escrowFundingAttempts,
  escrowMilestones,
} from "@/db/schema";
import { AuthError, getOrCreateAuthenticatedUser } from "@/lib/auth";
import { isConfiguredArbiterWallet } from "@/lib/escrow/arbiter-auth";
import { encodeCreateEscrowCalldata } from "@/lib/escrow/calldata";
import { reconcileEscrowFromChain } from "@/lib/escrow/indexer";
import {
  resolveEscrowViewerRole,
  sanitizeEscrowBundle,
} from "@/lib/escrow/serialization";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getOrCreateAuthenticatedUser(request);
    const { id } = await context.params;
    const cleanId = id?.trim();
    if (!cleanId) {
      return NextResponse.json({ error: "Escrow not found." }, { status: 404 });
    }

    const isArbiter = isConfiguredArbiterWallet(user.walletAddress);
    const shouldReconcile =
      new URL(request.url).searchParams.get("reconcile") === "true";

    const initialEscrow = await withRlsContext(
      {
        userId: user.id,
        walletAddress: user.walletAddress,
        escrowId: cleanId,
        accessMode: isArbiter ? "escrow_arbiter" : "standard",
      },
      async (tx) => {
        const [row] = await tx
          .select()
          .from(escrowContracts)
          .where(eq(escrowContracts.id, cleanId))
          .limit(1);
        return row ?? null;
      }
    );

    if (!initialEscrow) {
      return NextResponse.json({ error: "Escrow not found." }, { status: 404 });
    }

    const viewerRole = resolveEscrowViewerRole(user, initialEscrow);
    if (viewerRole === "NONE") {
      return NextResponse.json(
        { error: "You do not have access to this escrow contract." },
        { status: 403 }
      );
    }

    if (shouldReconcile && initialEscrow.status !== "AWAITING_DEPLOYMENT") {
      await reconcileEscrowFromChain(initialEscrow.id);
    }

    const detail = await withRlsContext(
      {
        userId: user.id,
        walletAddress: user.walletAddress,
        escrowId: cleanId,
        accessMode: viewerRole === "ARBITER" ? "escrow_arbiter" : "standard",
      },
      async (tx) => {
        const [escrow] = await tx
          .select()
          .from(escrowContracts)
          .where(eq(escrowContracts.id, cleanId))
          .limit(1);
        if (!escrow) return null;

        const [milestones, disputes, evidence, fundingAttempts] =
          await Promise.all([
            tx
              .select()
              .from(escrowMilestones)
              .where(eq(escrowMilestones.escrowId, escrow.id))
              .orderBy(asc(escrowMilestones.milestoneIndex)),
            tx
              .select()
              .from(escrowDisputes)
              .where(eq(escrowDisputes.escrowId, escrow.id)),
            tx
              .select()
              .from(escrowEvidence)
              .where(eq(escrowEvidence.escrowId, escrow.id))
              .orderBy(desc(escrowEvidence.createdAt)),
            tx
              .select()
              .from(escrowFundingAttempts)
              .where(eq(escrowFundingAttempts.escrowId, escrow.id))
              .orderBy(desc(escrowFundingAttempts.createdAt)),
          ]);

        return { escrow, milestones, disputes, evidence, fundingAttempts };
      }
    );

    if (!detail) {
      return NextResponse.json({ error: "Escrow not found." }, { status: 404 });
    }

    const { escrow, milestones, disputes, evidence, fundingAttempts } = detail;
    const deployment = isSupportedEscrowChainId(escrow.chainId)
      ? getEscrowDeployment(escrow.chainId)
      : null;
    const vaultAddress =
      escrow.contractAddress ?? deployment?.vaultAddress ?? null;

    let onchainCreateTx: {
      to: string;
      data: `0x${string}`;
      chainId: number;
    } | null = null;

    if (escrow.status === "AWAITING_DEPLOYMENT" && vaultAddress) {
      onchainCreateTx = {
        to: vaultAddress,
        chainId: escrow.chainId,
        data: encodeCreateEscrowCalldata({
          salt: escrow.salt as `0x${string}`,
          payeeAddress: escrow.payeeAddress,
          tokenAddress: escrow.tokenAddress,
          fundingMode: escrow.fundingMode,
          reviewWindowSeconds: escrow.reviewWindowSeconds,
          disputeResponseWindowSeconds: escrow.disputeResponseWindowSeconds,
          maxRevisions: escrow.maxRevisions,
          contractSpecHash: escrow.contractSpecHash as `0x${string}`,
          milestoneAmounts: milestones.map((m) => BigInt(m.amountUnits)),
          milestoneDueDates: milestones.map((m) =>
            m.dueAt ? BigInt(Math.floor(m.dueAt.getTime() / 1000)) : 0n
          ),
        }),
      };
    }

    const bundle = sanitizeEscrowBundle({
      escrow,
      milestones,
      disputes,
      evidence,
      fundingAttempts,
      viewerRole,
    });

    return NextResponse.json(
      {
        ...bundle,
        vaultAddress,
        lifiReceiverAddress: deployment?.lifiReceiverAddress ?? null,
        onchainCreateTx,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status, headers: { "Cache-Control": "no-store" } }
      );
    }
    return NextResponse.json(
      { error: "Unable to load escrow contract details." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
