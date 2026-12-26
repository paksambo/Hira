import { and, eq, inArray } from "drizzle-orm";
import { nanoid } from "nanoid";
import { NextResponse } from "next/server";
import { isAddress, verifyMessage } from "viem";
import { z } from "zod";
import { getOptionalUser } from "@/app/api/opportunities/_lib";
import { isSupportedChainId } from "@/config/chains";
import { getTokenByAddress } from "@/config/tokens";
import { getDb } from "@/db";
import { invoices, milestones, paymentAttempts } from "@/db/schema";
import { tryCreateHandoverProofToken } from "@/lib/crypto";
import { HIRA_PLATFORM_FEE_BPS } from "@/lib/lifi";
import { scaleTokenUnits, toBigIntUnits } from "@/lib/money";
import {
  checkDistributedRateLimit,
  getClientIp,
  rateLimitResponse,
} from "@/lib/rate-limit";
import {
  buildPaymentTrackingMessage,
  TX_HASH_REGEX,
  verifySourceTransactionOnChain,
} from "@/lib/payment-verification";

const SIGNATURE_HEX_REGEX = /^0x[0-9a-fA-F]{130,}$/;

const trackPaymentSchema = z.object({
  milestoneId: z.string().trim().min(1, "Milestone ID is required."),
  invoiceSlug: z.string().trim().min(1, "Invoice slug is required."),
  senderAddress: z
    .string()
    .trim()
    .refine((v) => isAddress(v), "Invalid sender wallet address."),
  senderSignature: z
    .string()
    .trim()
    .refine((v) => SIGNATURE_HEX_REGEX.test(v), "Invalid sender signature.")
    .optional(),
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

async function verifySenderOwnership(params: {
  request: Request;
  senderAddress: string;
  milestoneId: string;
  sourceTxHash: string;
  senderSignature?: string;
}): Promise<boolean> {
  const normalizedSender = params.senderAddress.toLowerCase();

  // Path 1: Authenticated session whose linked wallet matches senderAddress.
  const viewer = await getOptionalUser(params.request);
  if (viewer && viewer.walletAddress.toLowerCase() === normalizedSender) {
    return true;
  }

  // Path 2: EIP-191 signature from senderAddress binding (milestoneId, sourceTxHash).
  if (params.senderSignature) {
    try {
      const valid = await verifyMessage({
        address: params.senderAddress as `0x${string}`,
        message: buildPaymentTrackingMessage(
          params.milestoneId,
          params.sourceTxHash
        ),
        signature: params.senderSignature as `0x${string}`,
      });
      if (valid) return true;
    } catch {
      return false;
    }
  }

  return false;
}

export async function POST(request: Request) {
  try {
    const rate = await checkDistributedRateLimit({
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

    // Secondary rate limit keyed on milestoneId to resist IP rotation.
    const milestoneRate = await checkDistributedRateLimit({
      key: `payments-track-ms:${body.milestoneId}`,
      limit: 12,
      windowMs: 60_000,
    });
    if (!milestoneRate.allowed) {
      return rateLimitResponse(milestoneRate);
    }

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

    // Require cryptographic proof of sender ownership before mutating or claiming sourceTxHash.
    const isVerifiedSender = await verifySenderOwnership({
      request,
      senderAddress: body.senderAddress,
      milestoneId: body.milestoneId,
      sourceTxHash: normalizedTxHash,
      senderSignature: body.senderSignature,
    });
    if (!isVerifiedSender) {
      return NextResponse.json(
        {
          error:
            "Sender wallet ownership proof (authenticated session or EIP-191 signature) is required to track this payment.",
          code: "SENDER_AUTH_REQUIRED",
        },
        { status: 401 }
      );
    }

    const db = getDb();
    const normalizedSender = body.senderAddress.toLowerCase();

    // Load milestone & invoice and verify invoiceSlug BEFORE any attempt lookup or mutation.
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

    if (body.invoiceSlug !== invoice.slug) {
      return NextResponse.json(
        { error: "Milestone does not match invoice." },
        { status: 404 }
      );
    }

    // Idempotent lookup by sourceTxHash after verifying invoiceSlug & sender ownership.
    const [existing] = await db
      .select()
      .from(paymentAttempts)
      .where(eq(paymentAttempts.sourceTxHash, normalizedTxHash))
      .limit(1);

    let reclaimFailedAttemptId: string | null = null;
    if (existing) {
      if (existing.milestoneId === body.milestoneId) {
        if (existing.senderAddress.toLowerCase() !== normalizedSender) {
          return NextResponse.json(
            {
              error:
                "Transaction hash is already tracked by a different sender.",
              code: "TX_HASH_CONFLICT",
            },
            { status: 409 }
          );
        }
        const handoverProof = tryCreateHandoverProofToken({
          slug: invoice.slug,
          milestoneId: milestone.id,
          senderAddress: existing.senderAddress,
          sourceTxHash: existing.sourceTxHash,
        });
        return NextResponse.json(
          {
            attempt: existing,
            idempotent: true,
            ...(handoverProof ? { handoverProof } : {}),
          },
          { status: 200 }
        );
      }
      if (existing.status !== "FAILED") {
        return NextResponse.json(
          {
            error: "Transaction hash is already linked to a different milestone.",
            code: "TX_HASH_CONFLICT",
          },
          { status: 409 }
        );
      }
      // Allow legitimate verified sender to recover a sourceTxHash that was only
      // recorded on a previously FAILED / unverified attempt on another milestone.
      reclaimFailedAttemptId = existing.id;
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

    // Validate quoted payout and source amounts against milestone.amountUnits.
    const requiredTargetUnits = toBigIntUnits(milestone.amountUnits);
    if (minAmountOutUnits < requiredTargetUnits) {
      return NextResponse.json(
        {
          error:
            "Minimum output amount is below the required milestone payout amount.",
          code: "AMOUNT_BELOW_MILESTONE",
        },
        { status: 422 }
      );
    }

    const targetToken = getTokenByAddress(
      invoice.targetChainId,
      invoice.targetTokenAddress
    );
    let minRequiredSourceUnits = 1n;
    if (targetToken) {
      if (sourceToken.peggedCurrency === targetToken.peggedCurrency) {
        minRequiredSourceUnits = scaleTokenUnits(
          requiredTargetUnits,
          targetToken.decimals,
          sourceToken.decimals,
          "ceil"
        );
      } else if (
        targetToken.peggedCurrency === "USD" &&
        sourceToken.peggedCurrency === "IDR"
      ) {
        // Conservative lower bound (1 USD >= 1,000 IDR) blocks 1-unit dust DoS.
        minRequiredSourceUnits = scaleTokenUnits(
          requiredTargetUnits * 1000n,
          targetToken.decimals,
          sourceToken.decimals,
          "ceil"
        );
      } else if (
        targetToken.peggedCurrency === "IDR" &&
        sourceToken.peggedCurrency === "USD"
      ) {
        // Conservative lower bound (100,000 IDR >= 1 USD) blocks 1-unit dust DoS.
        const scaled = scaleTokenUnits(
          requiredTargetUnits,
          targetToken.decimals,
          sourceToken.decimals,
          "floor"
        );
        const floorUsd = scaled / 100_000n;
        minRequiredSourceUnits = floorUsd > 0n ? floorUsd : 1n;
      }
    }

    if (sourceAmountUnits < minRequiredSourceUnits) {
      return NextResponse.json(
        {
          error:
            "Source payment amount is below the required milestone amount.",
          code: "SOURCE_AMOUNT_BELOW_MILESTONE",
        },
        { status: 422 }
      );
    }

    // Verify on-chain transaction existence, sender ownership, recency, and token transfer
    // before mutating milestone state to PROCESSING (prevents DoS locking).
    const sourceVerification = await verifySourceTransactionOnChain({
      sourceChainId: body.sourceChainId,
      sourceTxHash: normalizedTxHash as `0x${string}`,
      expectedSenderAddress: body.senderAddress,
      sourceTokenAddress: sourceToken.address,
      expectedSourceAmountUnits: sourceAmountUnits,
      expectedRecipientAddress: invoice.recipientAddress,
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

    const previousMilestoneStatus = milestone.status;
    const claimedMilestones = await db
      .update(milestones)
      .set({ status: "PROCESSING" })
      .where(
        and(
          eq(milestones.id, milestone.id),
          inArray(milestones.status, ["AWAITING_PAYMENT", "FAILED"])
        )
      )
      .returning({ id: milestones.id });

    if (claimedMilestones.length === 0) {
      return NextResponse.json(
        {
          error: "A payment attempt is already being verified for this milestone.",
          code: "MILESTONE_PROCESSING",
        },
        { status: 409 }
      );
    }

    const releaseMilestoneLock = async () => {
      await db
        .update(milestones)
        .set({ status: previousMilestoneStatus })
        .where(
          and(
            eq(milestones.id, milestone.id),
            eq(milestones.status, "PROCESSING")
          )
        )
        .catch(() => undefined);
    };

    const isDirectTransfer =
      body.sourceChainId === invoice.targetChainId &&
      sourceToken.address.toLowerCase() ===
        invoice.targetTokenAddress.toLowerCase();
    const effectivePlatformFeeBps = isDirectTransfer ? 0 : HIRA_PLATFORM_FEE_BPS;

    const now = new Date();
    if (reclaimFailedAttemptId) {
      let reclaimedAttempts: Array<typeof paymentAttempts.$inferSelect>;
      try {
        reclaimedAttempts = await db
          .update(paymentAttempts)
          .set({
            milestoneId: milestone.id,
            senderAddress: normalizedSender,
            sourceChainId: body.sourceChainId,
            sourceTokenAddress: sourceToken.address,
            sourceAmountUnits: sourceAmountUnits.toString(),
            minAmountOutUnits: minAmountOutUnits.toString(),
            platformFeeBps: effectivePlatformFeeBps,
            lifiTool: body.lifiTool ?? null,
            destTxHash: null,
            status: "SUBMITTED",
            failureReason: null,
            createdAt: now,
            updatedAt: now,
          })
          .where(
            and(
              eq(paymentAttempts.id, reclaimFailedAttemptId),
              eq(paymentAttempts.status, "FAILED")
            )
          )
          .returning();
      } catch (err) {
        await releaseMilestoneLock();
        throw err;
      }

      const reclaimed = reclaimedAttempts[0];
      if (reclaimed) {
        const handoverProof = tryCreateHandoverProofToken({
          slug: invoice.slug,
          milestoneId: milestone.id,
          senderAddress: reclaimed.senderAddress,
          sourceTxHash: reclaimed.sourceTxHash,
        });
        return NextResponse.json(
          {
            attempt: reclaimed,
            idempotent: false,
            recovered: true,
            ...(handoverProof ? { handoverProof } : {}),
          },
          { status: 201 }
        );
      }

      await releaseMilestoneLock();
      return NextResponse.json(
        {
          error: "Transaction hash is already linked to a different milestone.",
          code: "TX_HASH_CONFLICT",
        },
        { status: 409 }
      );
    }

    const newAttemptId = nanoid();
    let insertedAttempts: Array<typeof paymentAttempts.$inferSelect>;
    try {
      insertedAttempts = await db
        .insert(paymentAttempts)
        .values({
          id: newAttemptId,
          milestoneId: milestone.id,
          senderAddress: normalizedSender,
          sourceChainId: body.sourceChainId,
          sourceTokenAddress: sourceToken.address,
          sourceAmountUnits: sourceAmountUnits.toString(),
          minAmountOutUnits: minAmountOutUnits.toString(),
          platformFeeBps: effectivePlatformFeeBps,
          lifiTool: body.lifiTool ?? null,
          sourceTxHash: normalizedTxHash,
          status: "SUBMITTED",
        })
        .onConflictDoNothing({ target: paymentAttempts.sourceTxHash })
        .returning();
    } catch (err) {
      await releaseMilestoneLock();
      throw err;
    }

    const created = insertedAttempts[0];
    if (created) {
      const handoverProof = tryCreateHandoverProofToken({
        slug: invoice.slug,
        milestoneId: milestone.id,
        senderAddress: created.senderAddress,
        sourceTxHash: created.sourceTxHash,
      });
      return NextResponse.json(
        {
          attempt: created,
          idempotent: false,
          ...(handoverProof ? { handoverProof } : {}),
        },
        { status: 201 }
      );
    }

    // Concurrent request inserted the same sourceTxHash first; release our PROCESSING claim.
    await releaseMilestoneLock();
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
    if (
      raced.milestoneId !== body.milestoneId ||
      raced.senderAddress.toLowerCase() !== normalizedSender
    ) {
      return NextResponse.json(
        {
          error: "Transaction hash is already linked to a different milestone.",
          code: "TX_HASH_CONFLICT",
        },
        { status: 409 }
      );
    }

    const handoverProof = tryCreateHandoverProofToken({
      slug: invoice.slug,
      milestoneId: milestone.id,
      senderAddress: raced.senderAddress,
      sourceTxHash: raced.sourceTxHash,
    });
    return NextResponse.json(
      {
        attempt: raced,
        idempotent: true,
        ...(handoverProof ? { handoverProof } : {}),
      },
      { status: 200 }
    );
  } catch {
    return NextResponse.json(
      { error: "Unable to track payment." },
      { status: 500 }
    );
  }
}
