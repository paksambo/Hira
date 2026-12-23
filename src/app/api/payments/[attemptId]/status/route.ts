import { and, asc, eq, ne } from "drizzle-orm";
import { NextResponse } from "next/server";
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
import { decryptHandover } from "@/lib/crypto";
import { getTransferStatus } from "@/lib/lifi";
import { formatTokenAmount } from "@/lib/money";
import { sendTelegramMessage } from "@/lib/telegram";

function sanitizeMilestoneResponse(m: Milestone) {
  const hasHandover = Boolean(
    m.handoverCiphertext && m.handoverIv && m.handoverAuthTag
  );
  let handover: { url: string | null; note?: string | null } | null = null;

  if (m.status === "COMPLETED" && hasHandover) {
    try {
      const plaintext = decryptHandover({
        ciphertext: m.handoverCiphertext!,
        iv: m.handoverIv!,
        authTag: m.handoverAuthTag!,
      });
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
    handover,
  };
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ attemptId: string }> }
) {
  try {
    const { attemptId } = await context.params;
    const cleanId = attemptId?.trim();
    if (!cleanId) {
      return NextResponse.json(
        { error: "Payment attempt not found." },
        { status: 404 }
      );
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
        { status: 404, headers: { "Cache-Control": "no-store" } }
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
        { status: 404, headers: { "Cache-Control": "no-store" } }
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
        { status: 404, headers: { "Cache-Control": "no-store" } }
      );
    }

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
          milestone: sanitizeMilestoneResponse(milestone),
          invoice,
          nextMilestone: nextMilestoneRow
            ? sanitizeMilestoneResponse(nextMilestoneRow)
            : null,
          lifi: {
            status: "COMPLETED" as const,
            destTxHash: attempt.destTxHash ?? undefined,
          },
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    if (
      !isSupportedChainId(attempt.sourceChainId) ||
      !isSupportedChainId(invoice.targetChainId)
    ) {
      return NextResponse.json(
        { error: "Unsupported network configuration on payment attempt." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const lifiStatus = await getTransferStatus({
      txHash: attempt.sourceTxHash,
      fromChainId: attempt.sourceChainId,
      toChainId: invoice.targetChainId,
      tool: attempt.lifiTool ?? undefined,
    });

    const now = new Date();

    if (lifiStatus.status === "SUBMITTED" || lifiStatus.status === "BRIDGING") {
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
          milestone: sanitizeMilestoneResponse(milestone),
          invoice,
          nextMilestone: nextMilestoneRow
            ? sanitizeMilestoneResponse(nextMilestoneRow)
            : null,
          lifi: lifiStatus,
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    if (lifiStatus.status === "FAILED" || lifiStatus.status === "REFUNDED") {
      const [updatedAttempts, updatedMilestones] = await db.batch([
        db
          .update(paymentAttempts)
          .set({
            status: lifiStatus.status,
            failureReason: lifiStatus.message ?? null,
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
          .set({ status: lifiStatus.status })
          .where(
            and(
              eq(milestones.id, milestone.id),
              ne(milestones.status, "COMPLETED")
            )
          )
          .returning(),
      ]);

      return NextResponse.json(
        {
          attempt: updatedAttempts[0] ?? attempt,
          milestone: sanitizeMilestoneResponse(updatedMilestones[0] ?? milestone),
          invoice,
          nextMilestone: nextMilestoneRow
            ? sanitizeMilestoneResponse(nextMilestoneRow)
            : null,
          lifi: lifiStatus,
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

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
                destTxHash: lifiStatus.destTxHash ?? attempt.destTxHash ?? null,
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
                destTxHash: lifiStatus.destTxHash ?? attempt.destTxHash ?? null,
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
      destTxHash: lifiStatus.destTxHash ?? attempt.destTxHash,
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
        milestone: sanitizeMilestoneResponse(finalMilestone),
        invoice: finalInvoice,
        nextMilestone: finalNextMilestone
          ? sanitizeMilestoneResponse(finalNextMilestone)
          : null,
        lifi: lifiStatus,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      { error: "Unable to check payment status." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
