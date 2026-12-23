import { and, eq, inArray } from "drizzle-orm";
import { nanoid } from "nanoid";
import { NextResponse } from "next/server";
import { isAddress } from "viem";
import { z } from "zod";
import { isSupportedChainId } from "@/config/chains";
import { getTokenByAddress } from "@/config/tokens";
import { getDb } from "@/db";
import { invoices, milestones, paymentAttempts } from "@/db/schema";
import { HIRA_PLATFORM_FEE_BPS } from "@/lib/lifi";
import { toBigIntUnits } from "@/lib/money";
import { checkRateLimit, getClientIp, rateLimitResponse } from "@/lib/rate-limit";
import {
  TX_HASH_REGEX,
  verifySourceTransactionOnChain,
} from "@/lib/payment-verification";

const trackPaymentSchema = z.object({
  milestoneId: z.string().trim().min(1, "Milestone ID is required."),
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

export async function POST(request: Request) {
  try {
    const rate = checkRateLimit({
      key: `payments-track:${getClientIp(request)}`,
      limit: 20,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      return rateLimitResponse(rate);
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON payload." },
        { status: 400 }
      );
    }

    const parsed = trackPaymentSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid payment tracking payload.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const body = parsed.data;
    if (!isSupportedChainId(body.sourceChainId)) {
      return NextResponse.json(
        { error: "Unsupported source network." },
        { status: 400 }
      );
    }

    const sourceToken = getTokenByAddress(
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
        throw new Error("Amounts must be positive.");
      }
    } catch {
      return NextResponse.json(
        { error: "Payment amounts must be positive integer base units." },
        { status: 400 }
      );
    }

    const normalizedTxHash = body.sourceTxHash.toLowerCase();
    const db = getDb();

    // Fast path: idempotent lookup by sourceTxHash before mutating state.
    const [existing] = await db
      .select()
      .from(paymentAttempts)
      .where(eq(paymentAttempts.sourceTxHash, normalizedTxHash))
      .limit(1);

    if (existing) {
      if (existing.milestoneId !== body.milestoneId) {
        return NextResponse.json(
          {
            error: "Transaction hash is already linked to a different milestone.",
            code: "TX_HASH_CONFLICT",
          },
          { status: 409 }
        );
      }
      return NextResponse.json(
        { attempt: existing, idempotent: true },
        { status: 200 }
      );
    }

    const [milestone] = await db
      .select()
      .from(milestones)
      .where(eq(milestones.id, body.milestoneId))
      .limit(1);

    if (!milestone) {
      return NextResponse.json(
        { error: "Milestone not found." },
        { status: 404 }
      );
    }

    const [invoice] = await db
      .select()
      .from(invoices)
      .where(eq(invoices.id, milestone.invoiceId))
      .limit(1);

    if (!invoice) {
      return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
    }

    if (milestone.status === "COMPLETED" || invoice.status === "COMPLETED") {
      return NextResponse.json(
        { error: "Milestone is already completed.", code: "ALREADY_COMPLETED" },
        { status: 409 }
      );
    }
    if (milestone.status === "LOCKED") {
      return NextResponse.json(
        {
          error: "Previous milestone must be completed first.",
          code: "MILESTONE_LOCKED",
        },
        { status: 409 }
      );
    }
    if (milestone.status === "PROCESSING") {
      return NextResponse.json(
        {
          error: "A payment attempt is already being verified for this milestone.",
          code: "MILESTONE_PROCESSING",
        },
        { status: 409 }
      );
    }
    if (
      invoice.status === "EXPIRED" ||
      invoice.status === "CANCELLED" ||
      invoice.expiresAt.getTime() <= Date.now()
    ) {
      return NextResponse.json(
        {
          error: "This invoice has expired or been cancelled.",
          code: "INVOICE_EXPIRED",
        },
        { status: 409 }
      );
    }

    // Verify on-chain transaction existence, sender ownership, recency, and token transfer
    // before mutating milestone state to PROCESSING (prevents anonymous DoS locking).
    const sourceVerification = await verifySourceTransactionOnChain({
      sourceChainId: body.sourceChainId,
      sourceTxHash: normalizedTxHash as `0x${string}`,
      expectedSenderAddress: body.senderAddress,
      sourceTokenAddress: sourceToken.address,
      expectedSourceAmountUnits: sourceAmountUnits,
      invoiceCreatedAt: invoice.createdAt,
    });

    if (!sourceVerification.ok) {
      return NextResponse.json(
        {
          error: sourceVerification.message,
          code: sourceVerification.code,
        },
        { status: sourceVerification.status }
      );
    }

    const newAttemptId = nanoid();
    const [insertedAttempts] = await db.batch([
      db
        .insert(paymentAttempts)
        .values({
          id: newAttemptId,
          milestoneId: milestone.id,
          senderAddress: body.senderAddress.toLowerCase(),
          sourceChainId: body.sourceChainId,
          sourceTokenAddress: sourceToken.address,
          sourceAmountUnits: sourceAmountUnits.toString(),
          minAmountOutUnits: minAmountOutUnits.toString(),
          platformFeeBps: HIRA_PLATFORM_FEE_BPS,
          lifiTool: body.lifiTool ?? null,
          sourceTxHash: normalizedTxHash,
          status: "SUBMITTED",
        })
        .onConflictDoNothing({ target: paymentAttempts.sourceTxHash })
        .returning(),
      db
        .update(milestones)
        .set({ status: "PROCESSING" })
        .where(
          and(
            eq(milestones.id, milestone.id),
            inArray(milestones.status, ["AWAITING_PAYMENT", "FAILED"])
          )
        )
        .returning(),
    ]);

    const created = insertedAttempts[0];
    if (created) {
      return NextResponse.json(
        { attempt: created, idempotent: false },
        { status: 201 }
      );
    }

    // Concurrent request inserted the same sourceTxHash first.
    const [raced] = await db
      .select()
      .from(paymentAttempts)
      .where(eq(paymentAttempts.sourceTxHash, normalizedTxHash))
      .limit(1);

    if (!raced) {
      return NextResponse.json(
        { error: "Failed to record payment attempt." },
        { status: 500 }
      );
    }
    if (raced.milestoneId !== body.milestoneId) {
      return NextResponse.json(
        {
          error: "Transaction hash is already linked to a different milestone.",
          code: "TX_HASH_CONFLICT",
        },
        { status: 409 }
      );
    }

    return NextResponse.json(
      { attempt: raced, idempotent: true },
      { status: 200 }
    );
  } catch {
    return NextResponse.json(
      { error: "Unable to track payment." },
      { status: 500 }
    );
  }
}
