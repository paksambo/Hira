import { asc, desc, eq, inArray, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { NextResponse } from "next/server";
import { z } from "zod";
import { isSupportedChainId } from "@/config/chains";
import { getTokenBySymbol, SUPPORTED_TOKEN_SYMBOLS } from "@/config/tokens";
import { withRlsContext } from "@/db";
import { invoices, milestones, opportunities, PAYMENT_TYPES } from "@/db/schema";
import { AgentAuthError, authenticateAgentRequest } from "@/lib/agent-auth";
import { buildMilestoneHandoverAad, encryptHandover } from "@/lib/crypto";
import {
  parseTokenAmount,
  sumMilestoneUnits,
  toBigIntUnits,
} from "@/lib/money";
import { verifySafeUrl } from "@/lib/url-safety";
import { checkDistributedRateLimit, rateLimitResponse } from "@/lib/rate-limit";

const EVM_ADDRESS_REGEX = /^0x[a-fA-F0-9]{40}$/;

const milestoneInputSchema = z.object({
  title: z.string().trim().min(2).max(120),
  amount: z.string().trim().optional(),
  amountUnits: z.string().trim().optional(),
  handoverUrl: z.string().trim().max(2048).optional(),
  handoverNote: z.string().trim().max(500).optional(),
});

const createAgentInvoiceSchema = z.object({
  title: z.string().trim().min(2).max(140),
  description: z.string().trim().max(2000).optional(),
  recipientAddress: z
    .string()
    .trim()
    .regex(EVM_ADDRESS_REGEX, "Valid recipient EVM address is required.")
    .optional(),
  targetChainId: z
    .number()
    .int()
    .refine((id) => isSupportedChainId(id), "Unsupported target network."),
  targetTokenSymbol: z.enum(SUPPORTED_TOKEN_SYMBOLS),
  paymentType: z.enum(PAYMENT_TYPES).default("FULL"),
  amount: z.string().trim().optional(),
  amountUnits: z.string().trim().optional(),
  handoverUrl: z.string().trim().max(2048).optional(),
  handoverNote: z.string().trim().max(500).optional(),
  milestones: z.array(milestoneInputSchema).min(2).max(5).optional(),
  expiresInDays: z.number().int().min(1).max(30).default(7),
  opportunityId: z.string().trim().min(1).optional(),
});

function resolveAmountUnits(
  amount: string | undefined,
  amountUnits: string | undefined,
  decimals: number
): bigint {
  if (amountUnits) {
    const parsed = toBigIntUnits(amountUnits);
    if (parsed <= 0n) throw new Error("Amount must be greater than zero.");
    return parsed;
  }
  if (amount) {
    const parsed = parseTokenAmount(amount, decimals);
    if (parsed <= 0n) throw new Error("Amount must be greater than zero.");
    return parsed;
  }
  throw new Error("Provide amount or amountUnits.");
}

async function prepareEncryptedHandover(
  rawUrl: string | undefined,
  rawNote: string | undefined,
  milestoneId: string
): Promise<{
  ok: true;
  encrypted: { ciphertext: string; iv: string; authTag: string } | null;
} | { ok: false; error: string; reason?: string }> {
  const url = rawUrl?.trim() || "";
  const note = rawNote?.trim() || "";

  if (!url && !note) {
    return { ok: true, encrypted: null };
  }

  let normalizedUrl: string | undefined;
  if (url) {
    const safety = await verifySafeUrl(url);
    if (!safety.safe || !safety.normalizedUrl) {
      return {
        ok: false,
        error:
          safety.reason === "SAFETY_SCAN_UNCONFIGURED"
            ? "URL safety verification service is not configured."
            : safety.reason === "SAFETY_SCAN_PENDING"
              ? "Handover URL was submitted for safety scanning and is still pending verification. Retry shortly."
              : "Handover URL failed allowlist or safety verification.",
        reason: safety.reason,
      };
    }
    normalizedUrl = safety.normalizedUrl;
  }

  const payload = JSON.stringify({
    url: normalizedUrl ?? null,
    note: note || null,
  });
  return {
    ok: true,
    encrypted: encryptHandover(payload, {
      aad: buildMilestoneHandoverAad(milestoneId),
    }),
  };
}

export async function GET(request: Request) {
  try {
    const { user, apiKey } = await authenticateAgentRequest(
      request,
      "invoices:read"
    );
    const rate = await checkDistributedRateLimit({
      key: `agent-invoices-read:${apiKey.id}`,
      limit: 60,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      return rateLimitResponse(rate);
    }
    const { invoiceRows, milestoneRows } = await withRlsContext(
      { userId: user.id, walletAddress: user.walletAddress },
      async (tx) => {
        // Only list invoices created by the authenticated account (prevents unsolicited third-party spam).
        const invRows = await tx
          .select({
            id: invoices.id,
            slug: invoices.slug,
            creatorId: invoices.creatorId,
            opportunityId: invoices.opportunityId,
            mode: invoices.mode,
            paymentType: invoices.paymentType,
            title: invoices.title,
            description: invoices.description,
            recipientAddress: invoices.recipientAddress,
            targetChainId: invoices.targetChainId,
            targetTokenAddress: invoices.targetTokenAddress,
            targetTokenSymbol: invoices.targetTokenSymbol,
            targetTokenDecimals: invoices.targetTokenDecimals,
            totalAmountUnits: invoices.totalAmountUnits,
            status: invoices.status,
            expiresAt: invoices.expiresAt,
            createdAt: invoices.createdAt,
          })
          .from(invoices)
          .where(eq(invoices.creatorId, user.id))
          .orderBy(desc(invoices.createdAt))
          .limit(50);

        const invoiceIds = invRows.map((inv) => inv.id);
        const msRows =
          invoiceIds.length > 0
            ? await tx
                .select({
                  id: milestones.id,
                  invoiceId: milestones.invoiceId,
                  sequenceOrder: milestones.sequenceOrder,
                  title: milestones.title,
                  amountUnits: milestones.amountUnits,
                  status: milestones.status,
                  hasHandover: sql<boolean>`${milestones.handoverCiphertext} IS NOT NULL`,
                  unlockedAt: milestones.unlockedAt,
                })
                .from(milestones)
                .where(inArray(milestones.invoiceId, invoiceIds))
                .orderBy(asc(milestones.sequenceOrder))
            : [];

        return { invoiceRows: invRows, milestoneRows: msRows };
      }
    );

    const milestonesByInvoice = new Map<string, typeof milestoneRows>();
    for (const ms of milestoneRows) {
      const list = milestonesByInvoice.get(ms.invoiceId) ?? [];
      list.push(ms);
      milestonesByInvoice.set(ms.invoiceId, list);
    }

    return NextResponse.json(
      {
        invoices: invoiceRows.map((inv) => {
          const invMilestones = milestonesByInvoice.get(inv.id) ?? [];
          const hasAnyHandover = invMilestones.some((ms) => ms.hasHandover);

          // Redact bearer checkout slug on handover-bearing invoices so read-only
          // agent keys (invoices:read) cannot fetch /api/invoices/[slug] to read
          // decrypted handover links/notes after settlement.
          return {
            ...inv,
            slug: hasAnyHandover ? null : inv.slug,
            paymentUrl: hasAnyHandover ? null : `/pay/${inv.slug}`,
            handoverProtected: hasAnyHandover,
            milestones: invMilestones,
          };
        }),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    if (error instanceof AgentAuthError) {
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
    const { user, apiKey } = await authenticateAgentRequest(
      request,
      "invoices:write"
    );
    const rate = await checkDistributedRateLimit({
      key: `agent-invoices-write:${apiKey.id}`,
      limit: 30,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      return rateLimitResponse(rate);
    }

    // Secondary per-user limit prevents bypassing rate limits via multiple API keys.
    const userRate = await checkDistributedRateLimit({
      key: `invoices-create:${user.id}`,
      limit: 20,
      windowMs: 60_000,
    });
    if (!userRate.allowed) {
      return rateLimitResponse(userRate);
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

    const parsed = createAgentInvoiceSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid invoice draft payload.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const ownerWallet = user.walletAddress?.trim().toLowerCase();

    if (!ownerWallet || !EVM_ADDRESS_REGEX.test(ownerWallet)) {
      return NextResponse.json(
        { error: "Account owner must have a valid linked EVM wallet address." },
        { status: 400 }
      );
    }

    // Prevent indirect prompt injection from planting third-party payables targeting an attacker wallet.
    if (
      data.recipientAddress &&
      data.recipientAddress.toLowerCase() !== ownerWallet
    ) {
      return NextResponse.json(
        {
          error:
            "Agents can only draft invoices payable to the account owner's wallet address. Create third-party payables manually from the Hira workspace.",
          code: "THIRD_PARTY_RECIPIENT_BLOCKED",
        },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      );
    }

    const recipientAddress = ownerWallet;

    const token = getTokenBySymbol(data.targetChainId, data.targetTokenSymbol);
    if (!token) {
      return NextResponse.json(
        {
          error: `${data.targetTokenSymbol} is not supported on network ${data.targetChainId}.`,
        },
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
          { status: 404, headers: { "Cache-Control": "no-store" } }
        );
      }
      if (opp.creatorId !== user.id) {
        return NextResponse.json(
          {
            error:
              "You can only link invoices to opportunities you created.",
          },
          { status: 403, headers: { "Cache-Control": "no-store" } }
        );
      }
    }

    const preparedMilestones: Array<{
      id: string;
      sequenceOrder: number;
      title: string;
      amountUnits: string;
      encrypted: { ciphertext: string; iv: string; authTag: string } | null;
    }> = [];

    if (data.paymentType === "MILESTONE") {
      if (!data.milestones || data.milestones.length < 2) {
        return NextResponse.json(
          { error: "Milestone invoices require 2 to 5 milestones." },
          { status: 400 }
        );
      }

      for (let i = 0; i < data.milestones.length; i += 1) {
        const ms = data.milestones[i]!;
        let units: bigint;
        try {
          units = resolveAmountUnits(ms.amount, ms.amountUnits, token.decimals);
        } catch (err) {
          return NextResponse.json(
            {
              error:
                err instanceof Error ? err.message : "Invalid milestone amount.",
            },
            { status: 400 }
          );
        }

        const milestoneId = nanoid();
        const handover = await prepareEncryptedHandover(
          ms.handoverUrl,
          ms.handoverNote,
          milestoneId
        );
        if (!handover.ok) {
          const isServiceRetryable =
            handover.reason === "SAFETY_SCAN_UNCONFIGURED" ||
            handover.reason === "SAFETY_SCAN_PENDING";
          return NextResponse.json(
            { error: handover.error, reason: handover.reason },
            { status: isServiceRetryable ? 503 : 400 }
          );
        }

        preparedMilestones.push({
          id: milestoneId,
          sequenceOrder: i + 1,
          title: ms.title,
          amountUnits: units.toString(),
          encrypted: handover.encrypted,
        });
      }
    } else {
      let units: bigint;
      try {
        units = resolveAmountUnits(data.amount, data.amountUnits, token.decimals);
      } catch (err) {
        return NextResponse.json(
          {
            error:
              err instanceof Error ? err.message : "Invalid invoice amount.",
          },
          { status: 400 }
        );
      }

      const milestoneId = nanoid();
      const handover = await prepareEncryptedHandover(
        data.handoverUrl,
        data.handoverNote,
        milestoneId
      );
      if (!handover.ok) {
        const isServiceRetryable =
          handover.reason === "SAFETY_SCAN_UNCONFIGURED" ||
          handover.reason === "SAFETY_SCAN_PENDING";
        return NextResponse.json(
          { error: handover.error, reason: handover.reason },
          { status: isServiceRetryable ? 503 : 400 }
        );
      }

      preparedMilestones.push({
        id: milestoneId,
        sequenceOrder: 1,
        title: data.title,
        amountUnits: units.toString(),
        encrypted: handover.encrypted,
      });
    }

    const totalAmountUnits = sumMilestoneUnits(
      preparedMilestones.map((m) => m.amountUnits)
    ).toString();

    const invoiceId = nanoid();
    const slug = nanoid(21);
    const expiresAt = new Date(
      Date.now() + data.expiresInDays * 24 * 60 * 60 * 1000
    );

    const created = await withRlsContext(
      { userId: user.id, walletAddress: user.walletAddress },
      async (tx) => {
        const [createdRow] = await tx
          .insert(invoices)
          .values({
            id: invoiceId,
            slug,
            creatorId: user.id,
            opportunityId: data.opportunityId ?? null,
            mode: "INVOICE",
            paymentType: data.paymentType,
            title: data.title,
            description: data.description ?? null,
            recipientAddress,
            targetChainId: token.chainId,
            targetTokenAddress: token.address,
            targetTokenSymbol: token.symbol,
            targetTokenDecimals: token.decimals,
            totalAmountUnits,
            status: "AWAITING_PAYMENT",
            expiresAt,
          })
          .returning({
            id: invoices.id,
            slug: invoices.slug,
            title: invoices.title,
            paymentType: invoices.paymentType,
            status: invoices.status,
            targetChainId: invoices.targetChainId,
            targetTokenSymbol: invoices.targetTokenSymbol,
            targetTokenDecimals: invoices.targetTokenDecimals,
            totalAmountUnits: invoices.totalAmountUnits,
            recipientAddress: invoices.recipientAddress,
            expiresAt: invoices.expiresAt,
            createdAt: invoices.createdAt,
          });

        await tx.insert(milestones).values(
          preparedMilestones.map((m) => ({
            id: m.id,
            invoiceId,
            sequenceOrder: m.sequenceOrder,
            title: m.title,
            amountUnits: m.amountUnits,
            status:
              m.sequenceOrder === 1
                ? ("AWAITING_PAYMENT" as const)
                : ("LOCKED" as const),
            handoverCiphertext: m.encrypted?.ciphertext ?? null,
            handoverIv: m.encrypted?.iv ?? null,
            handoverAuthTag: m.encrypted?.authTag ?? null,
          }))
        );

        return createdRow;
      }
    );

    return NextResponse.json(
      {
        invoice: created,
        paymentUrl: `/pay/${slug}`,
        executionMode: "HUMAN_SIGN_REQUIRED",
      },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    if (error instanceof AgentAuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status, headers: { "Cache-Control": "no-store" } }
      );
    }
    return NextResponse.json(
      { error: "Unable to draft invoice." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
