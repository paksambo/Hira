import { and, asc, desc, eq, ne } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { isSupportedChainId } from "@/config/chains";
import { getTokenByAddress } from "@/config/tokens";
import { withRlsContext } from "@/db";
import { invoices, milestones, paymentAttempts } from "@/db/schema";
import { getHiraQuote } from "@/lib/lifi";
import { STALE_PROCESSING_TTL_MS } from "@/lib/payment-verification";
import {
  checkDistributedRateLimit,
  getClientIp,
  rateLimitResponse,
} from "@/lib/rate-limit";
import { checkSanctions } from "@/lib/sanctions";

const baseQuoteFields = {
  fromAddress: z.string().trim().min(1, "Sender address is required."),
  fromChainId: z.number().int(),
  fromTokenAddress: z.string().trim().min(1, "Source asset is required."),
};

const invoiceQuoteSchema = z.object({
  ...baseQuoteFields,
  invoiceSlug: z.string().trim().min(1),
  milestoneId: z.string().trim().min(1).optional(),
});

const directQuoteSchema = z
  .object({
    ...baseQuoteFields,
    toAddress: z.string().trim().min(1, "Recipient address is required."),
    toChainId: z.number().int(),
    toTokenAddress: z.string().trim().min(1, "Destination asset is required."),
    toAmountUnits: z.string().trim().optional(),
    fromAmountUnits: z.string().trim().optional(),
  })
  .refine(
    (d) => Boolean(d.toAmountUnits || d.fromAmountUnits),
    "Transfer amount is required."
  );

const quoteRequestSchema = z.union([invoiceQuoteSchema, directQuoteSchema]);

export async function POST(request: Request) {
  try {
    const rate = await checkDistributedRateLimit({
      key: `quote:${getClientIp(request)}`,
      limit: 30,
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

    const parsed = quoteRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid quote request parameters.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const body = parsed.data;

    let toAddress: string;
    let toChainId: number;
    let toTokenAddress: string;
    let toAmountUnits: string | undefined;
    let fromAmountUnits: string | undefined;
    let invoiceRecord:
      | {
          id: string;
          slug: string;
          title: string;
          status: string;
          expiresAt: Date;
        }
      | undefined;
    let milestoneRecord:
      | {
          id: string;
          sequenceOrder: number;
          title: string;
          amountUnits: string;
          status: string;
        }
      | undefined;

    if ("invoiceSlug" in body) {
      const loaded = await withRlsContext(
        { invoiceSlug: body.invoiceSlug },
        async (tx) => {
          const [invoice] = await tx
            .select()
            .from(invoices)
            .where(eq(invoices.slug, body.invoiceSlug))
            .limit(1);

          if (!invoice) {
            return { kind: "invoice_not_found" as const };
          }

          const invoiceMilestones = await tx
            .select()
            .from(milestones)
            .where(eq(milestones.invoiceId, invoice.id))
            .orderBy(asc(milestones.sequenceOrder));

          const targetMilestone = body.milestoneId
            ? invoiceMilestones.find((m) => m.id === body.milestoneId)
            : (invoiceMilestones.find((m) => m.status === "AWAITING_PAYMENT") ??
              invoiceMilestones.find((m) => m.status !== "COMPLETED") ??
              invoiceMilestones[0]);

          if (!targetMilestone) {
            return { kind: "milestone_not_found" as const };
          }

          return {
            kind: "ok" as const,
            invoice,
            targetMilestone,
          };
        }
      );

      if (loaded.kind === "invoice_not_found") {
        return NextResponse.json(
          { error: "Invoice not found." },
          { status: 404 }
        );
      }
      if (loaded.kind === "milestone_not_found") {
        return NextResponse.json(
          { error: "Milestone not found." },
          { status: 404 }
        );
      }

      const { invoice, targetMilestone } = loaded;

      invoiceRecord = {
        id: invoice.id,
        slug: invoice.slug,
        title: invoice.title,
        status: invoice.status,
        expiresAt: invoice.expiresAt,
      };
      milestoneRecord = {
        id: targetMilestone.id,
        sequenceOrder: targetMilestone.sequenceOrder,
        title: targetMilestone.title,
        amountUnits: targetMilestone.amountUnits,
        status: targetMilestone.status,
      };

      toAddress = invoice.recipientAddress;
      toChainId = invoice.targetChainId;
      toTokenAddress = invoice.targetTokenAddress;
      toAmountUnits = targetMilestone.amountUnits;
    } else {
      toAddress = body.toAddress;
      toChainId = body.toChainId;
      toTokenAddress = body.toTokenAddress;
      toAmountUnits = body.toAmountUnits;
      fromAmountUnits = body.fromAmountUnits;
    }

    // Guard 1: Sanctions Oracle (403) before any route generation.
    const sanctions = await checkSanctions([body.fromAddress, toAddress]);
    if (!sanctions.allowed) {
      if (sanctions.reason === "INVALID_ADDRESS") {
        return NextResponse.json(
          {
            error: "Sender and recipient addresses must be valid EVM addresses.",
            code: "INVALID_ADDRESS",
          },
          { status: 400 }
        );
      }
      if (sanctions.reason === "ORACLE_UNAVAILABLE") {
        return NextResponse.json(
          {
            error: "Compliance screening is temporarily unavailable.",
            code: "ORACLE_UNAVAILABLE",
          },
          { status: 503 }
        );
      }
      return NextResponse.json(
        {
          error: "Transfer blocked by compliance screening.",
          code: "SANCTIONED_ADDRESS",
          sanctionedAddresses: sanctions.sanctionedAddresses,
        },
        { status: 403 }
      );
    }

    // Guard 2: Sequential milestone lock & invoice expiry (409).
    if (invoiceRecord && milestoneRecord) {
      const isExpired =
        invoiceRecord.status === "EXPIRED" ||
        invoiceRecord.status === "CANCELLED" ||
        (invoiceRecord.status !== "COMPLETED" &&
          invoiceRecord.expiresAt.getTime() <= Date.now());

      if (invoiceRecord.status === "COMPLETED") {
        return NextResponse.json(
          {
            error: "This invoice has already been paid.",
            code: "INVOICE_COMPLETED",
          },
          { status: 409 }
        );
      }
      if (isExpired) {
        return NextResponse.json(
          {
            error: "This invoice has expired or been cancelled.",
            code: "INVOICE_EXPIRED",
          },
          { status: 409 }
        );
      }
      if (milestoneRecord.status === "PROCESSING") {
        const recovered = await withRlsContext(
          {
            invoiceSlug: invoiceRecord.slug,
            accessMode: "checkout_settlement",
          },
          async (tx) => {
            const [latestAttempt] = await tx
              .select()
              .from(paymentAttempts)
              .where(eq(paymentAttempts.milestoneId, milestoneRecord!.id))
              .orderBy(desc(paymentAttempts.createdAt))
              .limit(1);

            if (
              latestAttempt &&
              latestAttempt.status !== "COMPLETED" &&
              Date.now() - latestAttempt.createdAt.getTime() >=
                STALE_PROCESSING_TTL_MS
            ) {
              await tx
                .update(paymentAttempts)
                .set({
                  status: "FAILED",
                  failureReason:
                    "Payment tracking window expired before settlement confirmation.",
                  updatedAt: new Date(),
                })
                .where(
                  and(
                    eq(paymentAttempts.id, latestAttempt.id),
                    ne(paymentAttempts.status, "COMPLETED")
                  )
                );

              await tx
                .update(milestones)
                .set({ status: "AWAITING_PAYMENT" })
                .where(
                  and(
                    eq(milestones.id, milestoneRecord!.id),
                    eq(milestones.status, "PROCESSING")
                  )
                );

              return true;
            }
            return false;
          }
        );

        if (recovered) {
          milestoneRecord = { ...milestoneRecord, status: "AWAITING_PAYMENT" };
        }
      }

      if (milestoneRecord.status !== "AWAITING_PAYMENT") {
        const isLocked = milestoneRecord.status === "LOCKED";
        return NextResponse.json(
          {
            error: isLocked
              ? "Previous milestone must be completed before paying this milestone."
              : `Milestone cannot be paid while in ${milestoneRecord.status} state.`,
            code: isLocked ? "MILESTONE_LOCKED" : "MILESTONE_NOT_PAYABLE",
          },
          { status: 409 }
        );
      }
    }

    // Guard 3: Whitelisted networks & stablecoins (400).
    if (!isSupportedChainId(body.fromChainId) || !isSupportedChainId(toChainId)) {
      return NextResponse.json(
        {
          error: "Selected network is not in Hira's supported EVM networks.",
          code: "UNSUPPORTED_CHAIN",
        },
        { status: 400 }
      );
    }

    const fromToken = getTokenByAddress(body.fromChainId, body.fromTokenAddress);
    const toToken = getTokenByAddress(toChainId, toTokenAddress);
    if (!fromToken || !toToken) {
      return NextResponse.json(
        {
          error: "Selected asset is not in Hira's whitelisted stablecoins.",
          code: "UNSUPPORTED_TOKEN",
        },
        { status: 400 }
      );
    }

    // Guard 4: LI.FI quote + Liquidity / Price Impact Gate (422).
    const quote = await getHiraQuote({
      fromChainId: body.fromChainId,
      fromTokenAddress: fromToken.address,
      fromAddress: body.fromAddress,
      toChainId,
      toTokenAddress: toToken.address,
      toAddress,
      toAmountUnits,
      fromAmountUnits,
    });

    if (!quote.ok) {
      const status =
        quote.code === "NO_ROUTE" ||
        quote.code === "HIGH_PRICE_IMPACT" ||
        quote.code === "UNVERIFIED_PRICE_IMPACT"
          ? 422
          : 400;
      return NextResponse.json(
        {
          error: quote.message,
          code: quote.code,
          ...(quote.priceImpactPct !== undefined
            ? { priceImpactPct: quote.priceImpactPct }
            : {}),
        },
        { status }
      );
    }

    return NextResponse.json(
      {
        quote,
        ...(invoiceRecord && milestoneRecord
          ? {
              invoice: {
                id: invoiceRecord.id,
                slug: invoiceRecord.slug,
                title: invoiceRecord.title,
              },
              milestone: {
                id: milestoneRecord.id,
                sequenceOrder: milestoneRecord.sequenceOrder,
                title: milestoneRecord.title,
                amountUnits: milestoneRecord.amountUnits,
              },
            }
          : {}),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      { error: "Unable to generate payment quote." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
