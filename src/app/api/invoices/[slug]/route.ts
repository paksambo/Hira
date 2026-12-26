import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import {
  invoices,
  milestones,
  paymentAttempts,
  type InvoiceStatus,
  type Milestone,
  type PaymentAttempt,
} from "@/db/schema";
import { getOptionalUser } from "@/app/api/opportunities/_lib";
import { AuthError, getOrCreateAuthenticatedUser } from "@/lib/auth";
import {
  buildMilestoneHandoverAad,
  decryptHandover,
  HANDOVER_PROOF_HEADER,
  verifyHandoverProofToken,
} from "@/lib/crypto";
import {
  checkDistributedRateLimit,
  getClientIp,
  rateLimitResponse,
} from "@/lib/rate-limit";

function sanitizeAttempt(attempt: PaymentAttempt) {
  return {
    id: attempt.id,
    milestoneId: attempt.milestoneId,
    senderAddress: attempt.senderAddress,
    sourceChainId: attempt.sourceChainId,
    sourceTokenAddress: attempt.sourceTokenAddress,
    sourceAmountUnits: attempt.sourceAmountUnits,
    minAmountOutUnits: attempt.minAmountOutUnits,
    platformFeeBps: attempt.platformFeeBps,
    lifiTool: attempt.lifiTool,
    sourceTxHash: attempt.sourceTxHash,
    destTxHash: attempt.destTxHash,
    status: attempt.status,
    failureReason: attempt.failureReason,
    createdAt: attempt.createdAt,
    updatedAt: attempt.updatedAt,
  };
}

function sanitizePublicMilestone(
  m: Milestone,
  latestAttempt: PaymentAttempt | null,
  allowHandoverDecryption: boolean
) {
  const hasHandover = Boolean(
    m.handoverCiphertext && m.handoverIv && m.handoverAuthTag
  );
  let handover: { url: string | null; note?: string | null } | null = null;
  const handoverRequiresAuth = Boolean(
    m.status === "COMPLETED" && hasHandover && !allowHandoverDecryption
  );

  // Handover payload stays encrypted until this milestone reaches COMPLETED
  // and (for opportunity-linked payouts) viewer is an authorized party.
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
    latestAttempt: latestAttempt ? sanitizeAttempt(latestAttempt) : null,
  };
}

export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  try {
    const rate = await checkDistributedRateLimit({
      key: `invoices-slug-get:${getClientIp(request)}`,
      limit: 120,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      return rateLimitResponse(rate);
    }

    const { slug } = await context.params;
    const cleanSlug = slug?.trim();
    if (!cleanSlug) {
      return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
    }

    const db = getDb();
    const [invoice] = await db
      .select()
      .from(invoices)
      .where(eq(invoices.slug, cleanSlug))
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

    const milestoneIds = invoiceMilestones.map((m) => m.id);
    const attempts =
      milestoneIds.length > 0
        ? await db
            .select()
            .from(paymentAttempts)
            .where(inArray(paymentAttempts.milestoneId, milestoneIds))
            .orderBy(desc(paymentAttempts.createdAt))
        : [];

    const latestByMilestone = new Map<string, PaymentAttempt>();
    for (const attempt of attempts) {
      if (!latestByMilestone.has(attempt.milestoneId)) {
        latestByMilestone.set(attempt.milestoneId, attempt);
      }
    }

    const effectiveStatus: InvoiceStatus =
      invoice.status !== "COMPLETED" &&
      invoice.status !== "CANCELLED" &&
      invoice.expiresAt.getTime() <= Date.now()
        ? "EXPIRED"
        : invoice.status;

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

    const sanitizedMilestones = invoiceMilestones.map((m) => {
      const latestAttempt = latestByMilestone.get(m.id) ?? null;
      const hasVerifiedGuestProof = Boolean(
        handoverProofTokens.length > 0 &&
          latestAttempt &&
          handoverProofTokens.some((token) =>
            verifyHandoverProofToken(token, {
              slug: invoice.slug,
              milestoneId: m.id,
              senderAddress: latestAttempt.senderAddress,
              sourceTxHash: latestAttempt.sourceTxHash,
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
                    (latestAttempt &&
                      viewerWallet ===
                        latestAttempt.senderAddress.toLowerCase()))))
          );

      return sanitizePublicMilestone(
        m,
        latestAttempt,
        allowHandoverDecryption
      );
    });

    const paymentUrl = `/pay/${invoice.slug}`;
    const sanitizedInvoice = {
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
      status: effectiveStatus,
      expiresAt: invoice.expiresAt,
      createdAt: invoice.createdAt,
      paymentUrl,
      milestones: sanitizedMilestones,
    };

    return NextResponse.json(
      {
        invoice: sanitizedInvoice,
        milestones: sanitizedMilestones,
      },
      {
        headers: {
          "Cache-Control": "no-store",
          "X-Robots-Tag": "noindex, nofollow",
          "Referrer-Policy": "no-referrer",
        },
      }
    );
  } catch {
    return NextResponse.json(
      { error: "Unable to load invoice details." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

const patchInvoiceSchema = z.object({
  action: z.literal("CANCEL"),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  try {
    const user = await getOrCreateAuthenticatedUser(request);

    const rate = await checkDistributedRateLimit({
      key: `invoices-slug-patch:${user.id}`,
      limit: 20,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      return rateLimitResponse(rate);
    }

    const { slug } = await context.params;
    const cleanSlug = slug?.trim();
    if (!cleanSlug) {
      return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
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

    const parsed = patchInvoiceSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Unsupported invoice update action." },
        { status: 400 }
      );
    }

    const db = getDb();
    const [invoice] = await db
      .select()
      .from(invoices)
      .where(eq(invoices.slug, cleanSlug))
      .limit(1);

    if (!invoice) {
      return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
    }

    if (invoice.creatorId !== user.id) {
      return NextResponse.json(
        { error: "Only the invoice creator can cancel this invoice." },
        { status: 403 }
      );
    }

    if (invoice.status === "CANCELLED") {
      return NextResponse.json({ invoice, alreadyCancelled: true });
    }

    if (invoice.status !== "AWAITING_PAYMENT") {
      return NextResponse.json(
        {
          error:
            "Only unpaid invoices awaiting payment can be cancelled.",
          code: "CANNOT_CANCEL_STATUS",
        },
        { status: 409 }
      );
    }

    const invoiceMilestones = await db
      .select({ status: milestones.status })
      .from(milestones)
      .where(eq(milestones.invoiceId, invoice.id));

    const hasActiveOrSettledMilestone = invoiceMilestones.some(
      (m) => m.status === "PROCESSING" || m.status === "COMPLETED"
    );
    if (hasActiveOrSettledMilestone) {
      return NextResponse.json(
        {
          error:
            "Cannot cancel an invoice that already has a processing or completed payment.",
          code: "MILESTONE_IN_PROGRESS",
        },
        { status: 409 }
      );
    }

    const [updated] = await db
      .update(invoices)
      .set({ status: "CANCELLED" })
      .where(
        and(
          eq(invoices.id, invoice.id),
          eq(invoices.creatorId, user.id),
          eq(invoices.status, "AWAITING_PAYMENT")
        )
      )
      .returning();

    if (!updated) {
      return NextResponse.json(
        { error: "Invoice status changed while cancelling. Refresh and try again." },
        { status: 409 }
      );
    }

    return NextResponse.json(
      { invoice: updated },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: "Unable to cancel invoice." },
      { status: 500 }
    );
  }
}
