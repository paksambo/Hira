import { and, asc, eq, inArray, ne } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getOptionalUser } from "@/app/api/opportunities/_lib";
import { isSupportedChainId } from "@/config/chains";
import { getInvoiceCreatorTelegramChatIdRls, withRlsContext } from "@/db";
import {
  invoices,
  milestones,
  paymentAttempts,
  submissions,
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
  isDirectSameAssetTransfer,
  reconcileSettlementFee,
} from "@/lib/fees";
import {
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

    const loaded = await withRlsContext(
      { invoiceSlug: expectedSlug },
      async (tx) => {
        const [attemptRow] = await tx
          .select()
          .from(paymentAttempts)
          .where(eq(paymentAttempts.id, cleanId))
          .limit(1);

        if (!attemptRow) {
          return { kind: "attempt_not_found" as const };
        }

        const [milestoneRow] = await tx
          .select()
          .from(milestones)
          .where(eq(milestones.id, attemptRow.milestoneId))
          .limit(1);

        if (!milestoneRow) {
          return { kind: "milestone_not_found" as const };
        }

        const [invoiceRow] = await tx
          .select()
          .from(invoices)
          .where(eq(invoices.id, milestoneRow.invoiceId))
          .limit(1);

        if (!invoiceRow) {
          return { kind: "invoice_not_found" as const };
        }

        const allMilestones = await tx
          .select()
          .from(milestones)
          .where(eq(milestones.invoiceId, invoiceRow.id))
          .orderBy(asc(milestones.sequenceOrder));

        return {
          kind: "ok" as const,
          attempt: attemptRow,
          milestone: milestoneRow,
          invoice: invoiceRow,
          invoiceMilestones: allMilestones,
        };
      }
    );

    if (loaded.kind === "attempt_not_found") {
      return NextResponse.json(
        { error: "Payment attempt not found." },
        { status: 404, headers: PRIVATE_BEARER_HEADERS }
      );
    }

    if (loaded.kind === "milestone_not_found") {
      return NextResponse.json(
        { error: "Milestone not found." },
        { status: 404, headers: PRIVATE_BEARER_HEADERS }
      );
    }

    if (loaded.kind === "invoice_not_found") {
      return NextResponse.json(
        { error: "Invoice not found." },
        { status: 404, headers: PRIVATE_BEARER_HEADERS }
      );
    }

    const { attempt, milestone, invoice, invoiceMilestones } = loaded;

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

    const nextMilestoneRow = invoiceMilestones.find(
      (m) => m.sequenceOrder === milestone.sequenceOrder + 1
    );

    // Short-circuit if already settled to keep polling strictly idempotent.
    if (attempt.status === "COMPLETED") {
      const settledFee = reconcileSettlementFee({
        sourceChainId: attempt.sourceChainId,
        sourceTokenAddress: attempt.sourceTokenAddress,
        targetChainId: invoice.targetChainId,
        targetTokenAddress: invoice.targetTokenAddress,
        recordedSourceAmountUnits: attempt.sourceAmountUnits,
        recordedPlatformFeeBps: attempt.platformFeeBps,
      });
      return NextResponse.json(
        {
          attempt,
          fee: settledFee,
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

    // Short-circuit already-terminal FAILED/REFUNDED attempts so stale polls
    // never clobber a newer active PROCESSING attempt on the same milestone.
    if (attempt.status === "FAILED" || attempt.status === "REFUNDED") {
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
            status: attempt.status,
            message: attempt.failureReason ?? undefined,
          },
        },
        { headers: PRIVATE_BEARER_HEADERS }
      );
    }

    // Prevent double-settlement or unauthorized unlock if milestone is already
    // COMPLETED (by another attempt) or still LOCKED (previous stage unpaid).
    if (milestone.status === "COMPLETED" || milestone.status === "LOCKED") {
      const reason =
        milestone.status === "COMPLETED"
          ? "Milestone was already settled by another payment."
          : "Previous milestone must be completed before settling this milestone.";
      const code =
        milestone.status === "COMPLETED"
          ? "MILESTONE_ALREADY_COMPLETED"
          : "MILESTONE_LOCKED";
      const nowGuard = new Date();
      const [failedDuplicate] = await withRlsContext(
        {
          invoiceSlug: invoice.slug,
          accessMode: "checkout_settlement",
        },
        async (tx) =>
          tx
            .update(paymentAttempts)
            .set({
              status: "FAILED",
              failureReason: reason,
              updatedAt: nowGuard,
            })
            .where(
              and(
                eq(paymentAttempts.id, attempt.id),
                inArray(paymentAttempts.status, ["SUBMITTED", "BRIDGING"])
              )
            )
            .returning()
      );
      return NextResponse.json(
        {
          attempt: failedDuplicate ?? {
            ...attempt,
            status: "FAILED" as const,
            failureReason: reason,
          },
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
            status: "FAILED" as const,
            message: reason,
          },
          verificationError: code,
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

    const isDirectTransfer = isDirectSameAssetTransfer({
      sourceChainId: attempt.sourceChainId,
      sourceTokenAddress: attempt.sourceTokenAddress,
      targetChainId: invoice.targetChainId,
      targetTokenAddress: invoice.targetTokenAddress,
    });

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
      const { updatedAttempts, updatedMilestones } = await withRlsContext(
        {
          invoiceSlug: currentInvoice.slug,
          accessMode: "checkout_settlement",
        },
        async (tx) => {
          const attemptsOut = await tx
            .update(paymentAttempts)
            .set({
              status: terminalStatus,
              failureReason: reason,
              updatedAt: now,
            })
            .where(
              and(
                eq(paymentAttempts.id, currentAttempt.id),
                inArray(paymentAttempts.status, ["SUBMITTED", "BRIDGING"])
              )
            )
            .returning();

          const milestonesOut =
            attemptsOut.length > 0
              ? await tx
                  .update(milestones)
                  .set({ status: "AWAITING_PAYMENT" })
                  .where(
                    and(
                      eq(milestones.id, currentMilestone.id),
                      eq(milestones.status, "PROCESSING")
                    )
                  )
                  .returning()
              : [];

          return {
            updatedAttempts: attemptsOut,
            updatedMilestones: milestonesOut,
          };
        }
      );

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

      const updatedAttempt = await withRlsContext(
        {
          invoiceSlug: invoice.slug,
          accessMode: "checkout_settlement",
        },
        async (tx) => {
          const [row] = await tx
            .update(paymentAttempts)
            .set({
              status: lifiStatus.status as "SUBMITTED" | "BRIDGING",
              updatedAt: now,
            })
            .where(
              and(
                eq(paymentAttempts.id, attempt.id),
                ne(paymentAttempts.status, "COMPLETED")
              )
            )
            .returning();
          return row;
        }
      );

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
    const reconciledFee = reconcileSettlementFee({
      sourceChainId: attempt.sourceChainId,
      sourceTokenAddress: attempt.sourceTokenAddress,
      targetChainId: invoice.targetChainId,
      targetTokenAddress: invoice.targetTokenAddress,
      recordedSourceAmountUnits: attempt.sourceAmountUnits,
      recordedPlatformFeeBps: attempt.platformFeeBps,
      settledSourceAmountUnits:
        settlementVerification.settledSourceAmountUnits,
      feeCosts: lifiStatus.feeCosts,
    });

    // Atomic settlement inside a single RLS transaction with strict state guards
    // so parallel polls never double-settle and locked/unverified milestones never unlock.
    const settlement = await withRlsContext(
      {
        invoiceSlug: invoice.slug,
        accessMode: "checkout_settlement",
      },
      async (tx) => {
        const settledMilestones = await tx
          .update(milestones)
          .set({
            status: "COMPLETED",
            unlockedAt: milestone.unlockedAt ?? now,
          })
          .where(
            and(
              eq(milestones.id, milestone.id),
              eq(milestones.status, "PROCESSING")
            )
          )
          .returning();

        if (settledMilestones.length === 0) {
          return {
            settledAttempts: [] as Array<typeof paymentAttempts.$inferSelect>,
            settledMilestones,
            advancedMilestone: undefined as Milestone | undefined,
            updatedInvoice: undefined as typeof invoice | undefined,
            wonTransition: false,
            creatorTelegramChatId: null as string | null,
          };
        }

        const settledAttempts = await tx
          .update(paymentAttempts)
          .set({
            status: "COMPLETED",
            destTxHash: verifiedDestTxHash ?? attempt.destTxHash ?? null,
            platformFeeBps: reconciledFee.feeBps,
            ...(reconciledFee.isDirectTransfer
              ? { lifiTool: DIRECT_TRANSFER_TOOL }
              : {}),
            failureReason: null,
            updatedAt: now,
          })
          .where(
            and(
              eq(paymentAttempts.id, attempt.id),
              inArray(paymentAttempts.status, ["SUBMITTED", "BRIDGING"])
            )
          )
          .returning();

        let advancedMilestone: Milestone | undefined;
        let updatedInvoice: typeof invoice | undefined;

        if (settledAttempts.length > 0) {
          if (nextMilestoneRow) {
            const [unlockedNext] = await tx
              .update(milestones)
              .set({ status: "AWAITING_PAYMENT" })
              .where(
                and(
                  eq(milestones.id, nextMilestoneRow.id),
                  eq(milestones.status, "LOCKED")
                )
              )
              .returning();
            advancedMilestone = unlockedNext;

            const [inProgressInvoice] = await tx
              .update(invoices)
              .set({ status: "IN_PROGRESS" })
              .where(
                and(
                  eq(invoices.id, invoice.id),
                  ne(invoices.status, "COMPLETED")
                )
              )
              .returning();
            updatedInvoice = inProgressInvoice;
          } else {
            const [completedInvoice] = await tx
              .update(invoices)
              .set({ status: "COMPLETED" })
              .where(
                and(
                  eq(invoices.id, invoice.id),
                  ne(invoices.status, "COMPLETED")
                )
              )
              .returning();
            updatedInvoice = completedInvoice;

            await tx
              .update(submissions)
              .set({ status: "PAID" })
              .where(
                and(
                  eq(submissions.invoiceId, invoice.id),
                  ne(submissions.status, "PAID")
                )
              )
              .returning();
          }
        }

        const wonTransition = settledAttempts.length > 0;
        const creatorTelegramChatId = wonTransition
          ? await getInvoiceCreatorTelegramChatIdRls(tx, invoice.id).catch(
              () => null
            )
          : null;

        return {
          settledAttempts,
          settledMilestones,
          advancedMilestone,
          updatedInvoice,
          wonTransition,
          creatorTelegramChatId,
        };
      }
    );

    if (settlement.wonTransition && settlement.creatorTelegramChatId) {
      try {
        const formattedAmount = formatTokenAmount(
          milestone.amountUnits,
          invoice.targetTokenDecimals,
          2
        );
        await sendTelegramMessage(
          settlement.creatorTelegramChatId,
          `Payment settled on Hira: ${formattedAmount} ${invoice.targetTokenSymbol} for "${invoice.title}" (${milestone.title}).`
        );
      } catch {
        // Notification errors must not roll back or fail an already settled payment.
      }
    }

    const finalAttempt = settlement.settledAttempts[0] ?? {
      ...attempt,
      status: "COMPLETED" as const,
      platformFeeBps: reconciledFee.feeBps,
      destTxHash: verifiedDestTxHash ?? attempt.destTxHash,
    };
    const finalMilestone = settlement.settledMilestones[0] ?? {
      ...milestone,
      status: "COMPLETED" as const,
      unlockedAt: milestone.unlockedAt ?? now,
    };
    const finalInvoice = nextMilestoneRow
      ? (settlement.updatedInvoice ?? {
          ...invoice,
          status: "IN_PROGRESS" as const,
        })
      : (settlement.updatedInvoice ?? {
          ...invoice,
          status: "COMPLETED" as const,
        });
    const finalNextMilestone = nextMilestoneRow
      ? (settlement.advancedMilestone ?? {
          ...nextMilestoneRow,
          status: "AWAITING_PAYMENT" as const,
        })
      : null;

    return NextResponse.json(
      {
        attempt: finalAttempt,
        fee: reconciledFee,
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
