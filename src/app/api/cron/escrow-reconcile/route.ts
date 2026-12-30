import { timingSafeEqual } from "node:crypto";
import { and, eq, lte } from "drizzle-orm";
import { NextResponse } from "next/server";
import { withRlsContext } from "@/db";
import { escrowMilestones } from "@/db/schema";
import { sha256Hex } from "@/lib/crypto";
import { reconcileEscrowFromChain } from "@/lib/escrow/indexer";

function isAuthorizedCron(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const authHeader = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  const provided = match?.[1]?.trim();
  if (!provided) return false;
  return timingSafeEqual(
    Buffer.from(sha256Hex(provided), "hex"),
    Buffer.from(sha256Hex(secret), "hex")
  );
}

/**
 * Scheduled reconciliation endpoint for deployed escrows whose DELIVERED
 * milestones have passed their reviewDeadline. Executes strictly via RLS.
 */
export async function GET(request: Request) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const now = new Date();
    const dueMilestones = await withRlsContext(
      { accessMode: "checkout_settlement" },
      async (tx) =>
        tx
          .select({
            milestoneId: escrowMilestones.id,
            escrowId: escrowMilestones.escrowId,
          })
          .from(escrowMilestones)
          .where(
            and(
              eq(escrowMilestones.status, "DELIVERED"),
              lte(escrowMilestones.reviewDeadline, now)
            )
          )
          .limit(50)
    );

    const uniqueEscrowIds = Array.from(
      new Set(dueMilestones.map((m) => m.escrowId))
    );

    let reconciledCount = 0;
    for (const escrowId of uniqueEscrowIds) {
      const res = await reconcileEscrowFromChain(escrowId);
      if (res.reconciled) reconciledCount += 1;
    }

    return NextResponse.json({
      ok: true,
      checkedDueMilestones: dueMilestones.length,
      reconciledCount,
    });
  } catch {
    return NextResponse.json(
      { error: "Escrow reconciliation failed." },
      { status: 500 }
    );
  }
}
