import { and, asc, eq, ne } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getOptionalUser } from "@/app/api/opportunities/_lib";
import { isSupportedChainId } from "@/config/chains";
import { getDb } from "@/db";
import {
  invoices,
  milestones,
  paymentAttempts,
  submissions,
  users,
  type Milestone,
} from "@/db/schema";
import {
  buildMilestoneHandoverAad,
  decryptHandover,
  HANDOVER_PROOF_HEADER,
  verifyHandoverProofToken,
} from "@/lib/crypto";
import {
  DIRECT_TRANSFER_TOOL,
  getTransferStatus,
  type TransferStatusResult,
} from "@/lib/lifi";
import { formatTokenAmount } from "@/lib/money";
import {
  NOT_FOUND_GRACE_MS,
  STALE_PROCESSING_TTL_MS,
  sumMatchingErc20Transfers,
  verifySettlementOutcome,
} from "@/lib/payment-verification";
import { getPublicClient } from "@/lib/rpc";
import {
  checkDistributedRateLimit,
  getClientIp,
  rateLimitResponse,
} from "@/lib/rate-limit";
import { sendTelegramMessage } from "@/lib/telegram";

function sanitizeMilestoneResponse(
  m: Milestone,
  allowHandoverDecryption: boolean
) {
  const hasHandover = Boolean(
    m.handoverCiphertext && m.handoverIv && m.handoverAuthTag
  );
  let handover: { url: string | null; note?: string | null } | null = null;
  const handoverRequiresAuth = Boolean(
    m.status === "COMPLETED" && hasHandover && !allowHandoverDecryption
  );

  if (m.status === "COMPLETED" && hasHandover && allowHandoverDecryption) {
    try {
      const plaintext = decryptHandover(
        {
          ciphertext: m.handoverCiphertext!,
          iv: m.handoverIv!,
          authTag: m.handoverAuthTag!,
        },
        {
          aad: buildMilestoneHandoverAad(m.id),
          allowLegacyUnbound: true,
        }
      );
      handover = JSON.parse(plaintext) as {
        url: string | null;
        note?: string | null;
      };
    } catch {
      handover = null;
    }
  }

  return {
    id: m.id,
    invoiceId: m.invoiceId,
    sequenceOrder: m.sequenceOrder,
    title: m.title,
    amountUnits: m.amountUnits,
    status: m.status,
    unlockedAt: m.unlockedAt,
    hasHandover,
    handoverRequiresAuth,
    handover,
  };
}

function sanitizeInvoiceResponse(invoice: typeof invoices.$inferSelect) {
  return {
    id: invoice.id,
    slug: invoice.slug,
    mode: invoice.mode,
    paymentType: invoice.paymentType,
    title: invoice.title,
    description: invoice.description,
    recipientAddress: invoice.recipientAddress,
    targetChainId: invoice.targetChainId,
    targetTokenAddress: invoice.targetTokenAddress,
    targetTokenSymbol: invoice.targetTokenSymbol,
    targetTokenDecimals: invoice.targetTokenDecimals,
    totalAmountUnits: invoice.totalAmountUnits,
    status: invoice.status,
    expiresAt: invoice.expiresAt,
    createdAt: invoice.createdAt,
  };
}

const PRIVATE_BEARER_HEADERS = {
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer",
} as const;

export async function GET(
  request: Request,
  context: { params: Promise<{ attemptId: string }> }
) {
  try {
    const { attemptId } = await context.params;
    const cleanId = attemptId?.trim();
    if (!cleanId) {
      return NextResponse.json(
        { error: "Payment attempt not found." },
        { status: 404, headers: PRIVATE_BEARER_HEADERS }
      );
    }

    const expectedSlug = new URL(request.url).searchParams.get("slug")?.trim();
    if (!expectedSlug) {
      return NextResponse.json(
        {
          error: "Invoice slug query parameter is required.",
          code: "MISSING_SLUG",
        },
        { status: 400, headers: PRIVATE_BEARER_HEADERS }
      );
    }

    const ipRate = await checkDistributedRateLimit({
      key: `payments-status-ip:${getClientIp(request)}`,
      limit: 60,
      windowMs: 60_000,
    });
    if (!ipRate.allowed) {
      return rateLimitResponse(ipRate);
    }

    const attemptRate = await checkDistributedRateLimit({
      key: `payments-status-attempt:${cleanId}`,
      limit: 30,
      windowMs: 60_000,
    });
    if (!attemptRate.allowed) {
      return rateLimitResponse(attemptRate);
    }

    const db = getDb();
    const [attempt] = await db
      .select()
      .from(paymentAttempts)
      .where(eq(paymentAttempts.id, cleanId))
      .limit(1);

    if (!attempt) {
      return NextResponse.json(
        { error: "Payment attempt not found." },
        { status: 404, headers: PRIVATE_BEARER_HEADERS }
      );
    }

    const [milestone] = await db
      .select()
      .from(milestones)
      .where(eq(milestones.id, attempt.milestoneId))
      .limit(1);

    if (!milestone) {
      return NextResponse.json(
        { error: "Milestone not found." },
        { status: 404, headers: PRIVATE_BEARER_HEADERS }
      );
    }

    const [invoice] = await db
      .select()
      .from(invoices)
      .where(eq(invoices.id, milestone.invoiceId))
      .limit(1);

    if (!invoice) {
      return NextResponse.json(
        { error: "Invoice not found." },
        { status: 404, headers: PRIVATE_BEARER_HEADERS }
      );
    }

    if (expectedSlug !== invoice.slug) {
      return NextResponse.json(
        { error: "Payment attempt not found." },
        { status: 404, headers: PRIVATE_BEARER_HEADERS }
      );
    }

    const viewer = invoice.opportunityId
      ? await getOptionalUser(request)
      : null;
    const viewerWallet = viewer?.walletAddress?.toLowerCase() ?? "";
    const handoverProofHeader = request.headers.get(HANDOVER_PROOF_HEADER);
    const handoverProofTokens = handoverProofHeader
      ? handoverProofHeader
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean)
          .slice(0, 10)
      : [];
    const hasVerifiedGuestProof = Boolean(
      handoverProofTokens.length > 0 &&
        handoverProofTokens.some((token) =>
          verifyHandoverProofToken(token, {
            slug: invoice.slug,
            milestoneId: milestone.id,
            senderAddress: attempt.senderAddress,
            sourceTxHash: attempt.sourceTxHash,
          })
        )
    );
    const allowHandoverDecryption = !invoice.opportunityId
      ? true
      : hasVerifiedGuestProof ||
        Boolean(
          viewer &&
            (viewer.id === invoice.creatorId ||
              (viewerWallet !== "" &&
                (viewerWallet === invoice.recipientAddress.toLowerCase() ||
                  viewerWallet === attempt.senderAddress.toLowerCase())))
        );

    const invoiceMilestones = await db
      .select()
      .from(milestones)
      .where(eq(milestones.invoiceId, invoice.id))
      .orderBy(asc(milestones.sequenceOrder));

    const nextMilestoneRow = invoiceMilestones.find(
      (m) => m.sequenceOrder === milestone.sequenceOrder + 1
    );

    // Short-circuit if already settled to keep polling strictly idempotent.
    if (attempt.status === "COMPLETED") {
      return NextResponse.json(
        {
          attempt,
          milestone: sanitizeMilestoneResponse(
            milestone,
            allowHandoverDecryption
          ),
          invoice: sanitizeInvoiceResponse(invoice),
          nextMilestone: nextMilestoneRow
            ? sanitizeMilestoneResponse(
                nextMilestoneRow,
                allowHandoverDecryption
              )
            : null,
          lifi: {
            status: "COMPLETED" as const,
            destTxHash: attempt.destTxHash ?? undefined,
          },
        },
        { headers: PRIVATE_BEARER_HEADERS }
      );
    }

    if (
      !isSupportedChainId(attempt.sourceChainId) ||
      !isSupportedChainId(invoice.targetChainId)
    ) {
      return NextResponse.json(
        { error: "Unsupported network configuration on payment attempt." },
        { status: 400, headers: PRIVATE_BEARER_HEADERS }
      );
    }

    const isDirectTransfer =
      attempt.lifiTool === DIRECT_TRANSFER_TOOL ||
      (attempt.sourceChainId === invoice.targetChainId &&
        attempt.sourceTokenAddress.toLowerCase() ===
          invoice.targetTokenAddress.toLowerCase());

    let lifiStatus: TransferStatusResult;
    if (isDirectTransfer) {
      const client = getPublicClient(invoice.targetChainId);
      try {
        const receipt = await client.getTransactionReceipt({
          hash: attempt.sourceTxHash as `0x${string}`,
        });
        if (receipt.status !== "success") {
          lifiStatus = {
            status: "FAILED",
            message: "Direct transfer transaction reverted on-chain.",
          };
        } else {
          const delivered = sumMatchingErc20Transfers(
            receipt.logs,
            invoice.targetTokenAddress,
            { to: invoice.recipientAddress }
          );
          lifiStatus = {
            status: "COMPLETED",
            destTxHash: attempt.sourceTxHash,
            sending: {
              chainId: attempt.sourceChainId,
              txHash: attempt.sourceTxHash,
              tokenAddress: attempt.sourceTokenAddress,
              address: attempt.senderAddress,
              amount: attempt.sourceAmountUnits,
            },
            receiving: {
              chainId: invoice.targetChainId,
              txHash: attempt.sourceTxHash,
              tokenAddress: invoice.targetTokenAddress,
              address: invoice.recipientAddress,
              amount: delivered.total.toString(),
            },
          };
        }
      } catch (err) {
        const name =
          err && typeof err === "object" && "name" in err
            ? String(err.name)
            : "";
        const msg =
          err && typeof err === "object" && "message" in err
            ? String(err.message).toLowerCase()
            : "";
        if (
          name === "TransactionReceiptNotFoundError" ||
          msg.includes("could not be found") ||
          msg.includes("not found")
        ) {
          lifiStatus = {
            status: "SUBMITTED",
            message: "Waiting for on-chain block confirmation.",
          };
        } else {
          return NextResponse.json(
            {
              error: "Unable to verify direct transfer receipt on RPC right now.",
              code: "RPC_UNAVAILABLE",
            },
            { status: 503, headers: PRIVATE_BEARER_HEADERS }
          );
        }
      }
    } else {
      lifiStatus = await getTransferStatus({
        txHash: attempt.sourceTxHash,
        fromChainId: attempt.sourceChainId,
        toChainId: invoice.targetChainId,
        tool: attempt.lifiTool ?? undefined,
      });
    }

    const currentAttempt = attempt;
    const currentMilestone = milestone;
    const currentInvoice = invoice;
    const now = new Date();
    const attemptAgeMs = now.getTime() - currentAttempt.createdAt.getTime();

    async function failAttemptAndRecoverMilestone(
      terminalStatus: "FAILED" | "REFUNDED",
      reason: string | null,
      lifiPayload: TransferStatusResult,
      verificationError?: string
    ) {
      const [updatedAttempts, updatedMilestones] = await db.batch([
        db
          .update(paymentAttempts)
          .set({
            status: terminalStatus,
            failureReason: reason,
            updatedAt: now,
          })
          .where(
            and(
              eq(paymentAttempts.id, currentAttempt.id),
              ne(paymentAttempts.status, "COMPLETED")
            )
          )
          .returning(),
        db
          .update(milestones)
          .set({ status: "AWAITING_PAYMENT" })
          .where(
            and(
              eq(milestones.id, currentMilestone.id),
              ne(milestones.status, "COMPLETED")
            )
          )
          .returning(),
      ]);

      const recoveredMilestone: Milestone = updatedMilestones[0] ?? {
        ...currentMilestone,
        status:
          currentMilestone.status === "COMPLETED"
            ? "COMPLETED"
            : "AWAITING_PAYMENT",
      };

      return NextResponse.json(
        {
          attempt: updatedAttempts[0] ?? {
            ...currentAttempt,
            status: terminalStatus,
            failureReason: reason,
          },
          milestone: sanitizeMilestoneResponse(
            recoveredMilestone,
            allowHandoverDecryption
          ),
          invoice: sanitizeInvoiceResponse(currentInvoice),
          nextMilestone: nextMilestoneRow
            ? sanitizeMilestoneResponse(
                nextMilestoneRow,
                allowHandoverDecryption
              )
            : null,
          lifi: lifiPayload,
          ...(verificationError ? { verificationError } : {}),
        },
        { headers: PRIVATE_BEARER_HEADERS }
      );
    }

    if (lifiStatus.status === "NOT_FOUND") {
      if (attemptAgeMs >= NOT_FOUND_GRACE_MS) {
        return failAttemptAndRecoverMilestone(
          "FAILED",
          "Transfer was not found by the routing provider within the verification window.",
          { ...lifiStatus, status: "FAILED" },
          "LIFI_NOT_FOUND_EXPIRED"
        );
      }

      return NextResponse.json(
        {
          attempt,
          milestone: sanitizeMilestoneResponse(
            milestone,
            allowHandoverDecryption
          ),
          invoice: sanitizeInvoiceResponse(invoice),
          nextMilestone: nextMilestoneRow
            ? sanitizeMilestoneResponse(
                nextMilestoneRow,
                allowHandoverDecryption
              )
            : null,
          lifi: lifiStatus,
        },
        { headers: PRIVATE_BEARER_HEADERS }
      );
    }

    if (lifiStatus.status === "SUBMITTED" || lifiStatus.status === "BRIDGING") {
      if (attemptAgeMs >= STALE_PROCESSING_TTL_MS) {
        return failAttemptAndRecoverMilestone(
          "FAILED",
          "Payment tracking window expired before settlement confirmation.",
          { ...lifiStatus, status: "FAILED" },
          "STALE_PROCESSING_EXPIRED"
        );
      }

      const [updatedAttempt] = await db
        .update(paymentAttempts)
        .set({
          status: lifiStatus.status,
          updatedAt: now,
        })
        .where(
          and(
            eq(paymentAttempts.id, attempt.id),
            ne(paymentAttempts.status, "COMPLETED")
          )
        )
        .returning();

      return NextResponse.json(
        {
          attempt: updatedAttempt ?? attempt,
          milestone: sanitizeMilestoneResponse(
            milestone,
            allowHandoverDecryption
          ),
          invoice: sanitizeInvoiceResponse(invoice),
          nextMilestone: nextMilestoneRow
            ? sanitizeMilestoneResponse(
                nextMilestoneRow,
                allowHandoverDecryption
              )
            : null,
          lifi: lifiStatus,
        },
        { headers: PRIVATE_BEARER_HEADERS }
      );
    }

    if (lifiStatus.status === "FAILED" || lifiStatus.status === "REFUNDED") {
      return failAttemptAndRecoverMilestone(
        lifiStatus.status,
        lifiStatus.message ?? null,
        lifiStatus
      );
    }

    // Never trust LI.FI status === "DONE" alone: verify recipient, token, chain,
    // delivered amount, and on-chain destination receipt before marking COMPLETED.
    const settlementVerification = await verifySettlementOutcome({
      attempt: {
        senderAddress: attempt.senderAddress,
        sourceChainId: attempt.sourceChainId,
        sourceTokenAddress: attempt.sourceTokenAddress,
        sourceTxHash: attempt.sourceTxHash,
      },
      milestone: {
        amountUnits: milestone.amountUnits,
      },
      invoice: {
        recipientAddress: invoice.recipientAddress,
        targetChainId: invoice.targetChainId,
        targetTokenAddress: invoice.targetTokenAddress,
      },
      lifiStatus,
    });

    if (!settlementVerification.ok) {
      if (
        settlementVerification.retryable &&
        attemptAgeMs < STALE_PROCESSING_TTL_MS
      ) {
        return NextResponse.json(
          {
            error: settlementVerification.message,
            code: settlementVerification.code,
          },
          { status: 503, headers: PRIVATE_BEARER_HEADERS }
        );
      }

      return failAttemptAndRecoverMilestone(
        "FAILED",
        settlementVerification.message,
        {
          ...lifiStatus,
          status: "FAILED",
          message: settlementVerification.message,
        },
        settlementVerification.code
      );
    }

    const verifiedDestTxHash = settlementVerification.destTxHash;

    // Atomic settlement inside a single Neon HTTP transaction (db.batch) with
    // WHERE status != 'COMPLETED' guards so parallel polls never double-settle.
    const [
      settledAttempts,
      settledMilestones,
      advancedOrCompletedRows,
      updatedInvoiceOrSubmissionRows,
    ] = await db.batch(
      nextMilestoneRow
        ? [
            db
              .update(paymentAttempts)
              .set({
                status: "COMPLETED",
                destTxHash: verifiedDestTxHash ?? attempt.destTxHash ?? null,
                failureReason: null,
                updatedAt: now,
              })
              .where(
                and(
                  eq(paymentAttempts.id, attempt.id),
                  ne(paymentAttempts.status, "COMPLETED")
                )
              )
              .returning(),
            db
              .update(milestones)
              .set({
                status: "COMPLETED",
                unlockedAt: milestone.unlockedAt ?? now,
              })
              .where(
                and(
                  eq(milestones.id, milestone.id),
                  ne(milestones.status, "COMPLETED")
                )
              )
              .returning(),
            db
              .update(milestones)
              .set({ status: "AWAITING_PAYMENT" })
              .where(
                and(
                  eq(milestones.id, nextMilestoneRow.id),
                  eq(milestones.status, "LOCKED")
                )
              )
              .returning(),
            db
              .update(invoices)
              .set({ status: "IN_PROGRESS" })
              .where(
                and(
                  eq(invoices.id, invoice.id),
                  ne(invoices.status, "COMPLETED")
                )
              )
              .returning(),
          ]
        : [
            db
              .update(paymentAttempts)
              .set({
                status: "COMPLETED",
                destTxHash: verifiedDestTxHash ?? attempt.destTxHash ?? null,
                failureReason: null,
                updatedAt: now,
              })
              .where(
                and(
                  eq(paymentAttempts.id, attempt.id),
                  ne(paymentAttempts.status, "COMPLETED")
                )
              )
              .returning(),
            db
              .update(milestones)
              .set({
                status: "COMPLETED",
                unlockedAt: milestone.unlockedAt ?? now,
              })
              .where(
                and(
                  eq(milestones.id, milestone.id),
                  ne(milestones.status, "COMPLETED")
                )
              )
              .returning(),
            db
              .update(invoices)
              .set({ status: "COMPLETED" })
              .where(
                and(
                  eq(invoices.id, invoice.id),
                  ne(invoices.status, "COMPLETED")
                )
              )
              .returning(),
            db
              .update(submissions)
              .set({ status: "PAID" })
              .where(
                and(
                  eq(submissions.invoiceId, invoice.id),
                  ne(submissions.status, "PAID")
                )
              )
              .returning(),
          ]
    );

    const wonTransition = settledAttempts.length > 0;

    if (wonTransition) {
      try {
        const [creator] = await db
          .select({ telegramChatId: users.telegramChatId })
          .from(users)
          .where(eq(users.id, invoice.creatorId))
          .limit(1);

        if (creator?.telegramChatId) {
          const formattedAmount = formatTokenAmount(
            milestone.amountUnits,
            invoice.targetTokenDecimals,
            2
          );
          await sendTelegramMessage(
            creator.telegramChatId,
            `Payment settled on Hira: ${formattedAmount} ${invoice.targetTokenSymbol} for "${invoice.title}" (${milestone.title}).`
          );
        }
      } catch {
        // Notification errors must not roll back or fail an already settled payment.
      }
    }

    const finalAttempt = settledAttempts[0] ?? {
      ...attempt,
      status: "COMPLETED" as const,
      destTxHash: verifiedDestTxHash ?? attempt.destTxHash,
    };
    const finalMilestone = settledMilestones[0] ?? {
      ...milestone,
      status: "COMPLETED" as const,
      unlockedAt: milestone.unlockedAt ?? now,
    };
    const finalInvoice = nextMilestoneRow
      ? ((updatedInvoiceOrSubmissionRows[0] as typeof invoice | undefined) ?? {
          ...invoice,
          status: "IN_PROGRESS" as const,
        })
      : ((advancedOrCompletedRows[0] as typeof invoice | undefined) ?? {
          ...invoice,
          status: "COMPLETED" as const,
        });
    const finalNextMilestone = nextMilestoneRow
      ? ((advancedOrCompletedRows[0] as Milestone | undefined) ?? {
          ...nextMilestoneRow,
          status: "AWAITING_PAYMENT" as const,
        })
      : null;

    return NextResponse.json(
      {
        attempt: finalAttempt,
        milestone: sanitizeMilestoneResponse(
          finalMilestone,
          allowHandoverDecryption
        ),
        invoice: sanitizeInvoiceResponse(finalInvoice),
        nextMilestone: finalNextMilestone
          ? sanitizeMilestoneResponse(
              finalNextMilestone,
              allowHandoverDecryption
            )
          : null,
        lifi: lifiStatus,
      },
      { headers: PRIVATE_BEARER_HEADERS }
    );
  } catch {
    return NextResponse.json(
      { error: "Unable to check payment status." },
      { status: 500, headers: PRIVATE_BEARER_HEADERS }
    );
  }
}
