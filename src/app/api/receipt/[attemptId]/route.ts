import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { withRlsContext } from "@/db";
import { invoices, milestones, paymentAttempts } from "@/db/schema";
import { renderReceiptPdfBuffer } from "@/lib/pdf-receipt";
import {
  checkDistributedRateLimit,
  getClientIp,
  rateLimitResponse,
} from "@/lib/rate-limit";

const PRIVATE_RECEIPT_HEADERS = {
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer",
} as const;

export async function GET(
  request: Request,
  context: { params: Promise<{ attemptId: string }> }
) {
  const { attemptId } = await context.params;
  const cleanAttemptId = attemptId?.trim();
  if (!cleanAttemptId) {
    return NextResponse.json(
      { error: "Missing payment attempt identifier." },
      { status: 400, headers: PRIVATE_RECEIPT_HEADERS }
    );
  }

  const expectedSlug = new URL(request.url).searchParams.get("slug")?.trim();
  if (!expectedSlug) {
    return NextResponse.json(
      {
        error: "Invoice slug query parameter is required.",
        code: "MISSING_SLUG",
      },
      { status: 400, headers: PRIVATE_RECEIPT_HEADERS }
    );
  }

  const ipRate = await checkDistributedRateLimit({
    key: `receipt-ip:${getClientIp(request)}`,
    limit: 15,
    windowMs: 60_000,
  });
  if (!ipRate.allowed) {
    return rateLimitResponse(ipRate);
  }

  const attemptRate = await checkDistributedRateLimit({
    key: `receipt-attempt:${cleanAttemptId}`,
    limit: 10,
    windowMs: 60_000,
  });
  if (!attemptRate.allowed) {
    return rateLimitResponse(attemptRate);
  }

  try {
    const loaded = await withRlsContext(
      { invoiceSlug: expectedSlug },
      async (tx) => {
        const rows = await tx
          .select({
            attempt: paymentAttempts,
            milestone: milestones,
            invoice: invoices,
          })
          .from(paymentAttempts)
          .innerJoin(milestones, eq(paymentAttempts.milestoneId, milestones.id))
          .innerJoin(invoices, eq(milestones.invoiceId, invoices.id))
          .where(eq(paymentAttempts.id, cleanAttemptId))
          .limit(1);

        const rec = rows[0];
        if (!rec) {
          return null;
        }

        const msRows = await tx
          .select({ id: milestones.id })
          .from(milestones)
          .where(eq(milestones.invoiceId, rec.invoice.id));

        return { record: rec, invoiceMilestones: msRows };
      }
    );

    if (!loaded) {
      return NextResponse.json(
        { error: "Payment attempt not found." },
        { status: 404, headers: PRIVATE_RECEIPT_HEADERS }
      );
    }

    const { record, invoiceMilestones } = loaded;

    if (expectedSlug !== record.invoice.slug) {
      return NextResponse.json(
        { error: "Payment attempt not found." },
        { status: 404, headers: PRIVATE_RECEIPT_HEADERS }
      );
    }

    if (record.attempt.status !== "COMPLETED") {
      return NextResponse.json(
        {
          error:
            "PDF receipt is only available after settlement completes.",
          status: record.attempt.status,
        },
        { status: 409, headers: PRIVATE_RECEIPT_HEADERS }
      );
    }

    const pdfBuffer = await renderReceiptPdfBuffer({
      attemptId: record.attempt.id,
      status: record.attempt.status,
      invoiceSlug: record.invoice.slug,
      invoiceTitle: record.invoice.title,
      invoiceMode: record.invoice.mode,
      milestoneTitle: record.milestone.title,
      milestoneOrder: record.milestone.sequenceOrder,
      totalMilestones: Math.max(invoiceMilestones.length, 1),
      senderAddress: record.attempt.senderAddress,
      recipientAddress: record.invoice.recipientAddress,
      sourceChainId: record.attempt.sourceChainId,
      sourceTokenAddress: record.attempt.sourceTokenAddress,
      sourceAmountUnits: record.attempt.sourceAmountUnits,
      targetChainId: record.invoice.targetChainId,
      targetTokenAddress: record.invoice.targetTokenAddress,
      targetTokenSymbol: record.invoice.targetTokenSymbol,
      targetTokenDecimals: record.invoice.targetTokenDecimals,
      targetAmountUnits: record.milestone.amountUnits,
      minAmountOutUnits: record.attempt.minAmountOutUnits,
      platformFeeBps: record.attempt.platformFeeBps,
      lifiTool: record.attempt.lifiTool,
      sourceTxHash: record.attempt.sourceTxHash,
      destTxHash: record.attempt.destTxHash,
      settledAt: (
        record.milestone.unlockedAt ?? record.attempt.updatedAt
      ).toISOString(),
    });

    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="hira-receipt-${record.attempt.id}.pdf"`,
        ...PRIVATE_RECEIPT_HEADERS,
      },
    });
  } catch {
    return NextResponse.json(
      { error: "Unable to generate PDF receipt." },
      { status: 500, headers: PRIVATE_RECEIPT_HEADERS }
    );
  }
}
