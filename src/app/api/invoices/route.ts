import { desc, eq, inArray, or } from "drizzle-orm";
import { nanoid } from "nanoid";
import { NextResponse } from "next/server";
import { isAddress } from "viem";
import { z } from "zod";
import { isSupportedChainId } from "@/config/chains";
import { getTokenByAddress, getTokenBySymbol, type TokenConfig } from "@/config/tokens";
import { withRlsContext } from "@/db";
import {
  INVOICE_MODES,
  PAYMENT_TYPES,
  invoices,
  milestones,
  opportunities,
  paymentAttempts,
  type Invoice,
  type InvoiceStatus,
  type Milestone,
} from "@/db/schema";
import { AuthError, getOrCreateAuthenticatedUser } from "@/lib/auth";
import {
  buildMilestoneHandoverAad,
  decryptHandover,
  encryptHandover,
} from "@/lib/crypto";
import {
  parseTokenAmount,
  scaleTokenUnits,
  sumMilestoneUnits,
  toBigIntUnits,
} from "@/lib/money";
import { checkDistributedRateLimit, rateLimitResponse } from "@/lib/rate-limit";
import { verifySafeUrl } from "@/lib/url-safety";

const milestoneInputSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Milestone title is required.")
    .max(120, "Milestone title must be 120 characters or fewer."),
  amountUnits: z.string().trim().optional(),
  amount: z.string().trim().optional(),
  handoverUrl: z.string().trim().max(2048).nullable().optional(),
  handoverNote: z.string().trim().max(500).nullable().optional(),
});

const createInvoiceSchema = z.object({
  mode: z.enum(INVOICE_MODES).default("INVOICE"),
  paymentType: z.enum(PAYMENT_TYPES).default("FULL"),
  title: z
    .string()
    .trim()
    .min(2, "Title must be at least 2 characters.")
    .max(160, "Title must be 160 characters or fewer."),
  description: z.string().trim().max(2000).nullable().optional(),
  recipientAddress: z
    .string()
    .trim()
    .refine((v) => isAddress(v), "Enter a valid EVM recipient address."),
  targetChainId: z.number().int(),
  targetTokenAddress: z.string().trim().optional(),
  targetTokenSymbol: z.string().trim().optional(),
  targetTokenDecimals: z.number().int().optional(),
  opportunityId: z.string().trim().min(1).nullable().optional(),
  expiresAt: z.string().datetime().optional(),
  amountUnits: z.string().trim().optional(),
  amount: z.string().trim().optional(),
  handoverUrl: z.string().trim().max(2048).nullable().optional(),
  handoverNote: z.string().trim().max(500).nullable().optional(),
  milestones: z.array(milestoneInputSchema).optional(),
});

const DEFAULT_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000;

function resolveEffectiveStatus(invoice: Invoice, nowMs: number): InvoiceStatus {
  if (
    invoice.status !== "COMPLETED" &&
    invoice.status !== "CANCELLED" &&
    invoice.expiresAt.getTime() <= nowMs
  ) {
    return "EXPIRED";
  }
  return invoice.status;
}

function sanitizeMilestone(m: Milestone) {
  const hasHandover = Boolean(
    m.handoverCiphertext && m.handoverIv && m.handoverAuthTag
  );
  let handover: { url: string | null; note?: string | null } | null = null;

  if (m.status === "COMPLETED" && hasHandover) {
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
    handover,
  };
}

function resolveTargetToken(input: {
  targetChainId: number;
  targetTokenAddress?: string;
  targetTokenSymbol?: string;
  targetTokenDecimals?: number;
}): { token?: TokenConfig; error?: string } {
  if (!isSupportedChainId(input.targetChainId)) {
    return { error: "Selected network is not supported." };
  }

  const byAddr = input.targetTokenAddress
    ? getTokenByAddress(input.targetChainId, input.targetTokenAddress)
    : undefined;
  const bySymbol = input.targetTokenSymbol
    ? getTokenBySymbol(input.targetChainId, input.targetTokenSymbol)
    : undefined;

  if (input.targetTokenAddress && !byAddr) {
    return { error: "Selected token address is not whitelisted on this network." };
  }
  if (input.targetTokenSymbol && !bySymbol) {
    return { error: "Selected token symbol is not whitelisted on this network." };
  }
  if (byAddr && bySymbol && byAddr.address.toLowerCase() !== bySymbol.address.toLowerCase()) {
    return { error: "Token address and symbol do not match." };
  }

  const token = byAddr ?? bySymbol;
  if (!token) {
    return { error: "Select a whitelisted stablecoin for this invoice." };
  }

  if (
    input.targetTokenDecimals !== undefined &&
    input.targetTokenDecimals !== token.decimals
  ) {
    return { error: "Token decimals do not match the whitelisted asset." };
  }

  return { token };
}

function parseMilestoneUnits(
  input: { amountUnits?: string; amount?: string },
  decimals: number
): bigint {
  if (input.amountUnits) {
    const units = toBigIntUnits(input.amountUnits);
    if (units <= 0n) throw new Error("Amount must be greater than zero.");
    return units;
  }
  if (input.amount) {
    const units = parseTokenAmount(input.amount, decimals);
    if (units <= 0n) throw new Error("Amount must be greater than zero.");
    return units;
  }
  throw new Error("Milestone amount is required.");
}

export async function GET(request: Request) {
  try {
    const user = await getOrCreateAuthenticatedUser(request);
    const userWallet = user.walletAddress.trim().toLowerCase();

    const invoiceCondition = userWallet
      ? or(
          eq(invoices.creatorId, user.id),
          eq(invoices.recipientAddress, userWallet)
        )
      : eq(invoices.creatorId, user.id);

    const { allInvoices, allMilestones, paidInvoiceIds } = await withRlsContext(
      { userId: user.id, walletAddress: user.walletAddress },
      async (tx) => {
        const directInvoices = await tx
          .select()
          .from(invoices)
          .where(invoiceCondition)
          .orderBy(desc(invoices.createdAt));

        const paidIds = new Set<string>();
        if (userWallet) {
          const sentAttempts = await tx
            .select({ milestoneId: paymentAttempts.milestoneId })
            .from(paymentAttempts)
            .where(eq(paymentAttempts.senderAddress, userWallet));

          const attemptMilestoneIds = Array.from(
            new Set(sentAttempts.map((a) => a.milestoneId))
          );
          if (attemptMilestoneIds.length > 0) {
            const paidMilestones = await tx
              .select({ invoiceId: milestones.invoiceId })
              .from(milestones)
              .where(inArray(milestones.id, attemptMilestoneIds));
            for (const row of paidMilestones) {
              paidIds.add(row.invoiceId);
            }
          }
        }

        const knownIds = new Set(directInvoices.map((inv) => inv.id));
        const missingPaidIds = Array.from(paidIds).filter(
          (id) => !knownIds.has(id)
        );

        const extraPaidInvoices =
          missingPaidIds.length > 0
            ? await tx
                .select()
                .from(invoices)
                .where(inArray(invoices.id, missingPaidIds))
                .orderBy(desc(invoices.createdAt))
            : [];

        const combinedInvoices = [...directInvoices, ...extraPaidInvoices].sort(
          (a, b) => b.createdAt.getTime() - a.createdAt.getTime()
        );

        const allInvoiceIds = combinedInvoices.map((inv) => inv.id);
        const msRows =
          allInvoiceIds.length > 0
            ? await tx
                .select()
                .from(milestones)
                .where(inArray(milestones.invoiceId, allInvoiceIds))
            : [];

        return {
          allInvoices: combinedInvoices,
          allMilestones: msRows,
          paidInvoiceIds: paidIds,
        };
      }
    );

    const milestonesByInvoice = new Map<string, ReturnType<typeof sanitizeMilestone>[]>();
    for (const m of allMilestones) {
      const list = milestonesByInvoice.get(m.invoiceId) ?? [];
      list.push(sanitizeMilestone(m));
      milestonesByInvoice.set(m.invoiceId, list);
    }
    for (const list of milestonesByInvoice.values()) {
      list.sort((a, b) => a.sequenceOrder - b.sequenceOrder);
    }

    const nowMs = Date.now();
    const formattedInvoices = allInvoices.map((inv) => ({
      ...inv,
      status: resolveEffectiveStatus(inv, nowMs),
      paymentUrl: `/pay/${inv.slug}`,
      milestones: milestonesByInvoice.get(inv.id) ?? [],
    }));

    // Only include invoices created by the user in `created` (never unsolicited third-party invoices).
    const created = formattedInvoices.filter(
      (inv) => inv.creatorId === user.id
    );

    const payables = formattedInvoices.filter(
      (inv) =>
        (inv.creatorId === user.id &&
          userWallet !== "" &&
          inv.recipientAddress.toLowerCase() !== userWallet) ||
        paidInvoiceIds.has(inv.id)
    );

    // Keep externally-created invoices addressed to userWallet isolated from `created` and pending metrics.
    const received = formattedInvoices.filter(
      (inv) =>
        inv.creatorId !== user.id &&
        !paidInvoiceIds.has(inv.id) &&
        userWallet !== "" &&
        inv.recipientAddress.toLowerCase() === userWallet
    );

    let totalSettledUnits = 0n;
    let pendingUnits = 0n;
    let totalSettledIdrxUnits = 0n;
    let pendingIdrxUnits = 0n;
    let activeCount = 0;

    for (const inv of formattedInvoices) {
      const isRecipientUser =
        userWallet !== ""
          ? inv.recipientAddress.toLowerCase() === userWallet
          : inv.creatorId === user.id;
      const isOutgoingOrPaidByUser =
        inv.mode === "DIRECT_SEND" || paidInvoiceIds.has(inv.id);
      const isTalentIncoming = isRecipientUser && !isOutgoingOrPaidByUser;
      if (!isTalentIncoming) continue;

      const isTalentOwned = inv.creatorId === user.id;
      const token = getTokenByAddress(inv.targetChainId, inv.targetTokenAddress);
      const isIdrx =
        token?.peggedCurrency === "IDR" || inv.targetTokenSymbol === "IDRX";
      const isUsd = !isIdrx && (!token || token.peggedCurrency === "USD");
      const isActive =
        inv.status === "AWAITING_PAYMENT" || inv.status === "IN_PROGRESS";

      if (isTalentOwned && isActive) {
        activeCount += 1;
      }

      if (!isUsd && !isIdrx) continue;

      for (const m of inv.milestones) {
        if (isIdrx) {
          const scaledIdrx = scaleTokenUnits(
            m.amountUnits,
            inv.targetTokenDecimals,
            2,
            "floor"
          );
          if (m.status === "COMPLETED") {
            totalSettledIdrxUnits += scaledIdrx;
          } else if (
            isTalentOwned &&
            isActive &&
            (m.status === "LOCKED" ||
              m.status === "AWAITING_PAYMENT" ||
              m.status === "PROCESSING")
          ) {
            pendingIdrxUnits += scaledIdrx;
          }
          continue;
        }

        const scaledUsd = scaleTokenUnits(
          m.amountUnits,
          inv.targetTokenDecimals,
          6,
          "floor"
        );
        if (m.status === "COMPLETED") {
          totalSettledUnits += scaledUsd;
        } else if (
          isTalentOwned &&
          isActive &&
          (m.status === "LOCKED" ||
            m.status === "AWAITING_PAYMENT" ||
            m.status === "PROCESSING")
        ) {
          pendingUnits += scaledUsd;
        }
      }
    }

    return NextResponse.json(
      {
        created,
        payables,
        received,
        stats: {
          totalSettledUnits: totalSettledUnits.toString(),
          pendingUnits: pendingUnits.toString(),
          totalSettledIdrxUnits: totalSettledIdrxUnits.toString(),
          pendingIdrxUnits: pendingIdrxUnits.toString(),
          activeCount,
        },
      },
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
      { error: "Unable to load invoices." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function POST(request: Request) {
  try {
    const user = await getOrCreateAuthenticatedUser(request);
    const rate = await checkDistributedRateLimit({
      key: `invoices-create:${user.id}`,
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

    const parsed = createInvoiceSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Please review the highlighted invoice fields.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const { token, error: tokenError } = resolveTargetToken(data);
    if (!token) {
      return NextResponse.json({ error: tokenError }, { status: 400 });
    }

    const expiresAt = data.expiresAt
      ? new Date(data.expiresAt)
      : new Date(Date.now() + DEFAULT_EXPIRY_MS);
    if (expiresAt.getTime() <= Date.now()) {
      return NextResponse.json(
        { error: "Expiry timestamp must be in the future." },
        { status: 400 }
      );
    }

    if (data.opportunityId) {
      const opp = await withRlsContext(
        { userId: user.id, walletAddress: user.walletAddress },
        async (tx) => {
          const [row] = await tx
            .select({ id: opportunities.id, creatorId: opportunities.creatorId })
            .from(opportunities)
            .where(eq(opportunities.id, data.opportunityId!))
            .limit(1);
          return row;
        }
      );

      if (!opp) {
        return NextResponse.json(
          { error: "Referenced opportunity was not found." },
          { status: 404 }
        );
      }
      if (opp.creatorId !== user.id) {
        return NextResponse.json(
          { error: "You can only link invoices to opportunities you created." },
          { status: 403 }
        );
      }
    }

    let rawMilestones: z.infer<typeof milestoneInputSchema>[];
    if (data.paymentType === "FULL") {
      if (data.milestones && data.milestones.length > 0) {
        if (data.milestones.length !== 1) {
          return NextResponse.json(
            { error: "Full payment invoices must have exactly 1 milestone." },
            { status: 400 }
          );
        }
        rawMilestones = data.milestones;
      } else {
        rawMilestones = [
          {
            title: data.title,
            amountUnits: data.amountUnits,
            amount: data.amount,
            handoverUrl: data.handoverUrl,
            handoverNote: data.handoverNote,
          },
        ];
      }
    } else {
      if (
        !data.milestones ||
        data.milestones.length < 1 ||
        data.milestones.length > 5
      ) {
        return NextResponse.json(
          { error: "Milestone invoices must contain 1 to 5 milestones." },
          { status: 400 }
        );
      }
      rawMilestones = data.milestones;
    }

    const preparedMilestones: {
      id: string;
      sequenceOrder: number;
      title: string;
      amountUnits: string;
      status: "AWAITING_PAYMENT" | "LOCKED";
      handoverCiphertext: string | null;
      handoverIv: string | null;
      handoverAuthTag: string | null;
    }[] = [];

    const invoiceId = nanoid();
    const slug = nanoid(21);
    const parsedAmounts: bigint[] = [];

    for (let i = 0; i < rawMilestones.length; i += 1) {
      const m = rawMilestones[i]!;
      let amountUnits: bigint;
      try {
        amountUnits = parseMilestoneUnits(m, token.decimals);
      } catch (err) {
        return NextResponse.json(
          {
            error:
              err instanceof Error ? err.message : "Invalid milestone amount.",
          },
          { status: 400 }
        );
      }

      parsedAmounts.push(amountUnits);

      const milestoneId = nanoid();
      const milestoneAad = buildMilestoneHandoverAad(milestoneId);
      const rawUrl = m.handoverUrl?.trim() || "";
      const rawNote = m.handoverNote?.trim() || "";
      let handoverCiphertext: string | null = null;
      let handoverIv: string | null = null;
      let handoverAuthTag: string | null = null;

      if (rawUrl) {
        const safety = await verifySafeUrl(rawUrl);
        if (!safety.safe || !safety.normalizedUrl) {
          const isUnconfigured = safety.reason === "SAFETY_SCAN_UNCONFIGURED";
          const isPending = safety.reason === "SAFETY_SCAN_PENDING";
          return NextResponse.json(
            {
              error: isUnconfigured
                ? "URL safety verification service is not configured."
                : isPending
                  ? "Handover link was submitted for safety scanning and is still pending verification. Retry shortly."
                  : "Handover link must use an approved HTTPS cloud domain and pass safety verification.",
              reason: safety.reason,
              milestoneIndex: i,
            },
            { status: isUnconfigured || isPending ? 503 : 400 }
          );
        }
        const encrypted = encryptHandover(
          JSON.stringify({
            url: safety.normalizedUrl,
            ...(rawNote ? { note: rawNote } : {}),
          }),
          { aad: milestoneAad }
        );
        handoverCiphertext = encrypted.ciphertext;
        handoverIv = encrypted.iv;
        handoverAuthTag = encrypted.authTag;
      } else if (rawNote) {
        const encrypted = encryptHandover(
          JSON.stringify({ url: null, note: rawNote }),
          { aad: milestoneAad }
        );
        handoverCiphertext = encrypted.ciphertext;
        handoverIv = encrypted.iv;
        handoverAuthTag = encrypted.authTag;
      }

      preparedMilestones.push({
        id: milestoneId,
        sequenceOrder: i + 1,
        title: m.title,
        amountUnits: amountUnits.toString(),
        status: i === 0 ? "AWAITING_PAYMENT" : "LOCKED",
        handoverCiphertext,
        handoverIv,
        handoverAuthTag,
      });
    }

    const totalAmountUnits = sumMilestoneUnits(parsedAmounts).toString();

    const { createdInvoice, insertedMilestones } = await withRlsContext(
      { userId: user.id, walletAddress: user.walletAddress },
      async (tx) => {
        const [created] = await tx
          .insert(invoices)
          .values({
            id: invoiceId,
            slug,
            creatorId: user.id,
            opportunityId: data.opportunityId ?? null,
            mode: data.mode,
            paymentType: data.paymentType,
            title: data.title,
            description: data.description ?? null,
            recipientAddress: data.recipientAddress.toLowerCase(),
            targetChainId: token.chainId,
            targetTokenAddress: token.address,
            targetTokenSymbol: token.symbol,
            targetTokenDecimals: token.decimals,
            totalAmountUnits,
            status: "AWAITING_PAYMENT",
            expiresAt,
          })
          .returning();

        const msRows = await tx
          .insert(milestones)
          .values(
            preparedMilestones.map((m) => ({
              ...m,
              invoiceId,
            }))
          )
          .returning();

        return { createdInvoice: created, insertedMilestones: msRows };
      }
    );
    if (!createdInvoice) {
      return NextResponse.json(
        { error: "Failed to create invoice." },
        { status: 500 }
      );
    }

    const sanitizedMilestones = insertedMilestones
      .toSorted((a, b) => a.sequenceOrder - b.sequenceOrder)
      .map(sanitizeMilestone);

    const paymentUrl = `/pay/${createdInvoice.slug}`;

    return NextResponse.json(
      {
        invoice: {
          ...createdInvoice,
          paymentUrl,
          milestones: sanitizedMilestones,
        },
        paymentUrl,
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { error: "Unable to create invoice." },
      { status: 500 }
    );
  }
}
