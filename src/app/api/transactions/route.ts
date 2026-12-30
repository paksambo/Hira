import { desc, eq, or, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getExplorerTxUrl, isSupportedChainId } from "@/config/chains";
import { getTokenByAddress } from "@/config/tokens";
import { withRlsContext } from "@/db";
import { invoices, milestones, paymentAttempts } from "@/db/schema";
import { AuthError, getOrCreateAuthenticatedUser } from "@/lib/auth";
import { calculatePaymentFee } from "@/lib/fees";

export async function GET(request: Request) {
  try {
    const user = await getOrCreateAuthenticatedUser(request);
    const walletLower = user.walletAddress.trim().toLowerCase();

    const ownershipFilter = walletLower
      ? or(
          sql`lower(${paymentAttempts.senderAddress}) = ${walletLower}`,
          sql`lower(${invoices.recipientAddress}) = ${walletLower}`,
          eq(invoices.creatorId, user.id)
        )
      : eq(invoices.creatorId, user.id);

    const rows = await withRlsContext(
      { userId: user.id, walletAddress: user.walletAddress },
      async (tx) =>
        tx
          .select({
            attempt: paymentAttempts,
            milestone: {
              id: milestones.id,
              title: milestones.title,
              sequenceOrder: milestones.sequenceOrder,
              amountUnits: milestones.amountUnits,
              status: milestones.status,
              unlockedAt: milestones.unlockedAt,
            },
            invoice: {
              id: invoices.id,
              slug: invoices.slug,
              title: invoices.title,
              mode: invoices.mode,
              paymentType: invoices.paymentType,
              creatorId: invoices.creatorId,
              recipientAddress: invoices.recipientAddress,
              targetChainId: invoices.targetChainId,
              targetTokenAddress: invoices.targetTokenAddress,
              targetTokenSymbol: invoices.targetTokenSymbol,
              targetTokenDecimals: invoices.targetTokenDecimals,
            },
          })
          .from(paymentAttempts)
          .innerJoin(milestones, eq(paymentAttempts.milestoneId, milestones.id))
          .innerJoin(invoices, eq(milestones.invoiceId, invoices.id))
          .where(ownershipFilter)
          .orderBy(desc(paymentAttempts.createdAt))
    );

    const transactions = rows.map(({ attempt, milestone, invoice }) => {
      const sourceToken = getTokenByAddress(
        attempt.sourceChainId,
        attempt.sourceTokenAddress
      );
      const isSender =
        Boolean(walletLower) &&
        attempt.senderAddress.toLowerCase() === walletLower;
      const isRecipient =
        (Boolean(walletLower) &&
          invoice.recipientAddress.toLowerCase() === walletLower) ||
        invoice.creatorId === user.id;

      const direction =
        isSender && !isRecipient
          ? "SENT"
          : isRecipient && !isSender
            ? "RECEIVED"
            : isSender
              ? "SENT"
              : "RECEIVED";

      const sourceExplorerUrl = isSupportedChainId(attempt.sourceChainId)
        ? getExplorerTxUrl(attempt.sourceChainId, attempt.sourceTxHash)
        : null;
      const destExplorerUrl =
        attempt.destTxHash && isSupportedChainId(invoice.targetChainId)
          ? getExplorerTxUrl(invoice.targetChainId, attempt.destTxHash)
          : null;

      const feeSummary = calculatePaymentFee({
        sourceChainId: attempt.sourceChainId,
        sourceTokenAddress: attempt.sourceTokenAddress,
        targetChainId: invoice.targetChainId,
        targetTokenAddress: invoice.targetTokenAddress,
        sourceAmountUnits: attempt.sourceAmountUnits,
        quotedFeeBps: attempt.platformFeeBps,
      });

      return {
        id: attempt.id,
        direction,
        status: attempt.status,
        senderAddress: attempt.senderAddress,
        sourceChainId: attempt.sourceChainId,
        sourceTokenAddress: attempt.sourceTokenAddress,
        sourceTokenSymbol: sourceToken?.symbol ?? invoice.targetTokenSymbol,
        sourceTokenDecimals:
          sourceToken?.decimals ?? invoice.targetTokenDecimals,
        sourceAmountUnits: attempt.sourceAmountUnits,
        minAmountOutUnits: attempt.minAmountOutUnits,
        platformFeeBps: feeSummary.feeBps,
        platformFeeUnits: feeSummary.feeUnits,
        lifiTool: attempt.lifiTool,
        sourceTxHash: attempt.sourceTxHash,
        destTxHash: attempt.destTxHash,
        sourceExplorerUrl,
        destExplorerUrl,
        failureReason: attempt.failureReason,
        createdAt: attempt.createdAt.toISOString(),
        updatedAt: attempt.updatedAt.toISOString(),
        milestone: {
          id: milestone.id,
          title: milestone.title,
          sequenceOrder: milestone.sequenceOrder,
          amountUnits: milestone.amountUnits,
          status: milestone.status,
          unlockedAt: milestone.unlockedAt?.toISOString() ?? null,
        },
        invoice: {
          id: invoice.id,
          slug: invoice.slug,
          title: invoice.title,
          mode: invoice.mode,
          paymentType: invoice.paymentType,
          recipientAddress: invoice.recipientAddress,
          targetChainId: invoice.targetChainId,
          targetTokenAddress: invoice.targetTokenAddress,
          targetTokenSymbol: invoice.targetTokenSymbol,
          targetTokenDecimals: invoice.targetTokenDecimals,
        },
      };
    });

    return NextResponse.json(
      { transactions },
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
      { error: "Unable to load transactions." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
