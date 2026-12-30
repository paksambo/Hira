import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { withRlsContext } from "@/db";
import { escrowContracts } from "@/db/schema";
import { AuthError, getOrCreateAuthenticatedUser } from "@/lib/auth";
import { isConfiguredArbiterWallet } from "@/lib/escrow/arbiter-auth";
import { syncEscrowTransaction } from "@/lib/escrow/indexer";
import { resolveEscrowViewerRole } from "@/lib/escrow/serialization";
import { TX_HASH_REGEX } from "@/lib/payment-verification";
import { checkDistributedRateLimit, rateLimitResponse } from "@/lib/rate-limit";

const syncTxSchema = z.object({
  txHash: z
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
      key: `escrow-sync-tx:${user.id}`,
      limit: 40,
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

    const parsed = syncTxSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Provide a valid 0x transaction hash." },
        { status: 400 }
      );
    }

    const isArbiter = isConfiguredArbiterWallet(user.walletAddress);
    const escrow = await withRlsContext(
      {
        userId: user.id,
        walletAddress: user.walletAddress,
        escrowId: id,
        accessMode: isArbiter ? "escrow_arbiter" : "standard",
      },
      async (tx) => {
        const [row] = await tx
          .select()
          .from(escrowContracts)
          .where(eq(escrowContracts.id, id))
          .limit(1);
        return row ?? null;
      }
    );

    if (!escrow) {
      return NextResponse.json({ error: "Escrow not found." }, { status: 404 });
    }

    if (resolveEscrowViewerRole(user, escrow) === "NONE") {
      return NextResponse.json(
        { error: "You are not authorized to sync this escrow contract." },
        { status: 403 }
      );
    }

    const result = await syncEscrowTransaction({
      escrowId: escrow.id,
      txHash: parsed.data.txHash.toLowerCase() as `0x${string}`,
      actorUserId: user.id,
      actorWallet: user.walletAddress,
    });

    if (!result.ok) {
      const status =
        result.code === "RPC_UNAVAILABLE" || result.code === "VAULT_NOT_CONFIGURED"
          ? 503
          : result.code === "TX_NOT_FOUND"
            ? 202
            : 422;
      return NextResponse.json(
        { error: result.error, code: result.code },
        { status }
      );
    }

    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { error: "Unable to synchronize escrow transaction." },
      { status: 500 }
    );
  }
}
