import { randomBytes } from "node:crypto";
import { asc, desc, eq, inArray, or } from "drizzle-orm";
import { nanoid } from "nanoid";
import { NextResponse } from "next/server";
import { isAddress } from "viem";
import { z } from "zod";
import {
  isSupportedEscrowChainId,
  type EscrowChainId,
} from "@/config/chains";
import {
  ESCROW_DEFAULT_ARBITER_FEE_BPS,
  ESCROW_DEFAULT_DISPUTE_WINDOW_SECONDS,
  ESCROW_DEFAULT_MAX_REVISIONS,
  ESCROW_DEFAULT_PLATFORM_FEE_BPS,
  ESCROW_DEFAULT_REVIEW_WINDOW_SECONDS,
  ESCROW_MAX_MILESTONES,
  ESCROW_MAX_REVIEW_WINDOW_SECONDS,
  ESCROW_MAX_REVISIONS_CAP,
  ESCROW_MIN_REVIEW_WINDOW_SECONDS,
  getEscrowDeployment,
} from "@/config/escrow-contracts";
import {
  getEscrowTokenByAddress,
  getEscrowTokenBySymbol,
  type EscrowTokenConfig,
} from "@/config/tokens";
import { withRlsContext } from "@/db";
import {
  ESCROW_FUNDING_MODES,
  escrowContracts,
  escrowMilestones,
} from "@/db/schema";
import { AuthError, getOrCreateAuthenticatedUser } from "@/lib/auth";
import { isConfiguredArbiterWallet } from "@/lib/escrow/arbiter-auth";
import {
  computeEscrowSpecHash,
  computeOnchainEscrowId,
  encodeCreateEscrowCalldata,
} from "@/lib/escrow/calldata";
import {
  parseTokenAmount,
  scaleTokenUnits,
  sumMilestoneUnits,
  toBigIntUnits,
} from "@/lib/money";
import { checkDistributedRateLimit, rateLimitResponse } from "@/lib/rate-limit";
import { checkSanctions } from "@/lib/sanctions";

const createMilestoneSchema = z
  .object({
    title: z.string().trim().min(2).max(120),
    description: z.string().trim().max(1000).nullable().optional(),
    amount: z.string().trim().optional(),
    amountUnits: z.string().trim().optional(),
    dueAt: z.string().datetime().nullable().optional(),
  })
  .refine((m) => Boolean(m.amount || m.amountUnits), {
    message: "Each milestone requires a positive amount.",
  });

const createEscrowSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(2000).nullable().optional(),
  payeeAddress: z
    .string()
    .trim()
    .refine((v) => isAddress(v), "Enter a valid EVM wallet address for talent."),
  chainId: z.number().int(),
  tokenAddress: z.string().trim().optional(),
  tokenSymbol: z.string().trim().optional(),
  fundingMode: z
    .enum(ESCROW_FUNDING_MODES)
    .default("SEQUENTIAL_PER_MILESTONE"),
  reviewWindowSeconds: z
    .number()
    .int()
    .min(ESCROW_MIN_REVIEW_WINDOW_SECONDS)
    .max(ESCROW_MAX_REVIEW_WINDOW_SECONDS)
    .default(ESCROW_DEFAULT_REVIEW_WINDOW_SECONDS),
  disputeResponseWindowSeconds: z
    .number()
    .int()
    .min(ESCROW_MIN_REVIEW_WINDOW_SECONDS)
    .max(ESCROW_MAX_REVIEW_WINDOW_SECONDS)
    .default(ESCROW_DEFAULT_DISPUTE_WINDOW_SECONDS),
  maxRevisions: z
    .number()
    .int()
    .min(0)
    .max(ESCROW_MAX_REVISIONS_CAP)
    .default(ESCROW_DEFAULT_MAX_REVISIONS),
  milestones: z.array(createMilestoneSchema).min(1).max(ESCROW_MAX_MILESTONES),
});

function resolveEscrowToken(input: {
  chainId: number;
  tokenAddress?: string;
  tokenSymbol?: string;
}): { token?: EscrowTokenConfig; error?: string } {
  if (!isSupportedEscrowChainId(input.chainId)) {
    return { error: "Selected network is not enabled for escrow contracts." };
  }
  const byAddr = input.tokenAddress
    ? getEscrowTokenByAddress(input.chainId, input.tokenAddress)
    : undefined;
  const bySym = input.tokenSymbol
    ? getEscrowTokenBySymbol(input.chainId, input.tokenSymbol)
    : undefined;

  if (input.tokenAddress && !byAddr) {
    return { error: "Token address is not whitelisted on this network." };
  }
  if (input.tokenSymbol && !bySym) {
    return { error: "Token symbol is not whitelisted on this network." };
  }
  const token = byAddr ?? bySym;
  if (!token) {
    return { error: "Select a whitelisted stablecoin for this escrow." };
  }
  return { token };
}

export async function GET(request: Request) {
  try {
    const user = await getOrCreateAuthenticatedUser(request);
    const userWallet = user.walletAddress.trim().toLowerCase();
    const isArbiter = isConfiguredArbiterWallet(userWallet);

    const payload = await withRlsContext(
      {
        userId: user.id,
        walletAddress: user.walletAddress,
        accessMode: isArbiter ? "checkout_settlement" : "standard",
      },
      async (tx) => {
        const conditions = [
          eq(escrowContracts.payerUserId, user.id),
          eq(escrowContracts.payeeUserId, user.id),
        ];
        if (userWallet) {
          conditions.push(
            eq(escrowContracts.payerAddress, userWallet),
            eq(escrowContracts.payeeAddress, userWallet),
            eq(escrowContracts.arbiterAddress, userWallet)
          );
        }

        const userEscrows = await tx
          .select()
          .from(escrowContracts)
          .where(or(...conditions))
          .orderBy(desc(escrowContracts.createdAt));

        let arbiterQueueEscrows: typeof userEscrows = [];
        if (isArbiter) {
          arbiterQueueEscrows = await tx
            .select()
            .from(escrowContracts)
            .where(eq(escrowContracts.status, "DISPUTED"))
            .orderBy(desc(escrowContracts.updatedAt));
        }

        const mergedMap = new Map<string, (typeof userEscrows)[number]>();
        for (const row of [...userEscrows, ...arbiterQueueEscrows]) {
          mergedMap.set(row.id, row);
        }
        const allEscrows = Array.from(mergedMap.values()).sort(
          (a, b) => b.createdAt.getTime() - a.createdAt.getTime()
        );

        const escrowIds = allEscrows.map((e) => e.id);
        const allMilestones =
          escrowIds.length > 0
            ? await tx
                .select()
                .from(escrowMilestones)
                .where(inArray(escrowMilestones.escrowId, escrowIds))
                .orderBy(asc(escrowMilestones.milestoneIndex))
            : [];

        const msByEscrow = new Map<string, typeof allMilestones>();
        for (const m of allMilestones) {
          const list = msByEscrow.get(m.escrowId) ?? [];
          list.push(m);
          msByEscrow.set(m.escrowId, list);
        }

        const enriched = allEscrows.map((e) => ({
          ...e,
          escrowUrl: `/escrows/${e.id}`,
          milestones: (msByEscrow.get(e.id) ?? []).map((m) => ({
            id: m.id,
            milestoneIndex: m.milestoneIndex,
            title: m.title,
            amountUnits: m.amountUnits,
            status: m.status,
            reviewDeadline: m.reviewDeadline,
            revisionCount: m.revisionCount,
          })),
        }));

        const asPayer = enriched.filter(
          (e) =>
            e.payerUserId === user.id ||
            (userWallet !== "" && e.payerAddress.toLowerCase() === userWallet)
        );
        const asPayee = enriched.filter(
          (e) =>
            e.payeeUserId === user.id ||
            (userWallet !== "" && e.payeeAddress.toLowerCase() === userWallet)
        );
        const asArbiter = enriched.filter(
          (e) =>
            e.status === "DISPUTED" &&
            (isArbiter ||
              (userWallet !== "" &&
                e.arbiterAddress.toLowerCase() === userWallet))
        );

        let lockedUsdUnits = 0n;
        let lockedIdrxUnits = 0n;
        let releasedUsdUnits = 0n;
        let releasedIdrxUnits = 0n;
        let activeDisputeCount = 0;
        let inReviewCount = 0;

        for (const e of [...asPayer, ...asPayee]) {
          const isIdrx = e.tokenSymbol === "IDRX";
          const funded = BigInt(e.fundedAmountUnits);
          const released = BigInt(e.releasedAmountUnits);
          const refunded = BigInt(e.refundedAmountUnits);
          const currentlyLocked =
            funded > released + refunded ? funded - released - refunded : 0n;

          if (isIdrx) {
            lockedIdrxUnits += scaleTokenUnits(
              currentlyLocked,
              e.tokenDecimals,
              2,
              "floor"
            );
            releasedIdrxUnits += scaleTokenUnits(
              released,
              e.tokenDecimals,
              2,
              "floor"
            );
          } else {
            lockedUsdUnits += scaleTokenUnits(
              currentlyLocked,
              e.tokenDecimals,
              6,
              "floor"
            );
            releasedUsdUnits += scaleTokenUnits(
              released,
              e.tokenDecimals,
              6,
              "floor"
            );
          }

          for (const m of e.milestones) {
            if (m.status === "DISPUTED") activeDisputeCount += 1;
            if (m.status === "DELIVERED") inReviewCount += 1;
          }
        }

        return {
          asPayer,
          asPayee,
          asArbiter,
          isArbiter,
          stats: {
            lockedUsdUnits: lockedUsdUnits.toString(),
            lockedIdrxUnits: lockedIdrxUnits.toString(),
            releasedUsdUnits: releasedUsdUnits.toString(),
            releasedIdrxUnits: releasedIdrxUnits.toString(),
            activeDisputeCount,
            inReviewCount,
          },
        };
      }
    );

    return NextResponse.json(payload, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status, headers: { "Cache-Control": "no-store" } }
      );
    }
    return NextResponse.json(
      { error: "Unable to load escrow contracts." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function POST(request: Request) {
  try {
    const user = await getOrCreateAuthenticatedUser(request);
    const rate = await checkDistributedRateLimit({
      key: `escrows-create:${user.id}`,
      limit: 15,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      return rateLimitResponse(rate);
    }

    if (!user.walletAddress || !isAddress(user.walletAddress)) {
      return NextResponse.json(
        {
          error:
            "Connect or create a wallet before setting up an escrow contract.",
        },
        { status: 400 }
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = createEscrowSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Please review the highlighted escrow fields.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const payerAddress = user.walletAddress.trim().toLowerCase();
    const payeeAddress = data.payeeAddress.trim().toLowerCase();

    if (payerAddress === payeeAddress) {
      return NextResponse.json(
        { error: "Payer and talent wallet addresses must be different." },
        { status: 400 }
      );
    }

    const { token, error: tokenError } = resolveEscrowToken(data);
    if (!token) {
      return NextResponse.json({ error: tokenError }, { status: 400 });
    }

    const sanctions = await checkSanctions([payerAddress, payeeAddress]);
    if (!sanctions.allowed) {
      const status =
        sanctions.reason === "ORACLE_UNAVAILABLE"
          ? 503
          : sanctions.reason === "INVALID_ADDRESS"
            ? 400
            : 403;
      return NextResponse.json(
        {
          error:
            sanctions.reason === "SANCTIONED_ADDRESS"
              ? "Escrow creation blocked by compliance screening."
              : "Compliance screening is temporarily unavailable.",
          code: sanctions.reason,
        },
        { status }
      );
    }

    const parsedMilestones: Array<{
      id: string;
      milestoneIndex: number;
      title: string;
      description: string | null;
      amountUnits: string;
      dueAt: Date | null;
    }> = [];

    for (let i = 0; i < data.milestones.length; i += 1) {
      const m = data.milestones[i]!;
      let units: bigint;
      try {
        units = m.amountUnits
          ? toBigIntUnits(m.amountUnits)
          : parseTokenAmount(m.amount!, token.decimals);
        if (units <= 0n) throw new Error("Amount must be greater than zero.");
      } catch (err) {
        return NextResponse.json(
          {
            error:
              err instanceof Error
                ? err.message
                : `Invalid amount on milestone ${i + 1}.`,
          },
          { status: 400 }
        );
      }

      const dueAt = m.dueAt ? new Date(m.dueAt) : null;
      if (dueAt && dueAt.getTime() <= Date.now()) {
        return NextResponse.json(
          { error: `Milestone ${i + 1} due date must be in the future.` },
          { status: 400 }
        );
      }

      parsedMilestones.push({
        id: nanoid(),
        milestoneIndex: i,
        title: m.title,
        description: m.description ?? null,
        amountUnits: units.toString(),
        dueAt,
      });
    }

    const deployment = getEscrowDeployment(token.chainId as EscrowChainId);
    const arbiterAddress = (
      deployment.defaultArbiterAddress ??
      process.env.TREASURY_WALLET_ADDRESS ??
      payerAddress
    ).toLowerCase();

    const salt = `0x${randomBytes(32).toString("hex")}` as `0x${string}`;
    const contractSpecHash = computeEscrowSpecHash({
      title: data.title,
      description: data.description,
      tokenAddress: token.address,
      chainId: token.chainId,
      milestones: parsedMilestones.map((m) => ({
        title: m.title,
        amountUnits: m.amountUnits,
        dueAt: m.dueAt?.toISOString() ?? null,
      })),
    });
    const onchainEscrowId = computeOnchainEscrowId({
      chainId: token.chainId,
      payerAddress,
      payeeAddress,
      salt,
    });

    const totalAmountUnits = sumMilestoneUnits(
      parsedMilestones.map((m) => m.amountUnits)
    ).toString();
    const escrowId = nanoid();
    const slug = nanoid(21);

    const { createdEscrow, insertedMilestones } = await withRlsContext(
      { userId: user.id, walletAddress: user.walletAddress },
      async (tx) => {
        const [escrowRow] = await tx
          .insert(escrowContracts)
          .values({
            id: escrowId,
            slug,
            onchainEscrowId: onchainEscrowId.toLowerCase(),
            salt,
            contractAddress: deployment.vaultAddress?.toLowerCase() ?? null,
            chainId: token.chainId,
            payerUserId: user.id,
            payeeUserId: null,
            payerAddress,
            payeeAddress,
            arbiterAddress,
            tokenAddress: token.address,
            tokenSymbol: token.symbol,
            tokenDecimals: token.decimals,
            totalAmountUnits,
            fundingMode: data.fundingMode,
            platformFeeBps: ESCROW_DEFAULT_PLATFORM_FEE_BPS,
            arbiterFeeBps: ESCROW_DEFAULT_ARBITER_FEE_BPS,
            reviewWindowSeconds: data.reviewWindowSeconds,
            disputeResponseWindowSeconds: data.disputeResponseWindowSeconds,
            maxRevisions: data.maxRevisions,
            contractSpecHash,
            title: data.title,
            description: data.description ?? null,
            status: "AWAITING_DEPLOYMENT",
          })
          .returning();

        const msRows = await tx
          .insert(escrowMilestones)
          .values(
            parsedMilestones.map((m) => ({
              id: m.id,
              escrowId,
              milestoneIndex: m.milestoneIndex,
              title: m.title,
              description: m.description,
              amountUnits: m.amountUnits,
              dueAt: m.dueAt,
              status: "UNFUNDED" as const,
            }))
          )
          .returning();

        return { createdEscrow: escrowRow, insertedMilestones: msRows };
      }
    );

    const createCalldata = encodeCreateEscrowCalldata({
      salt,
      payeeAddress,
      tokenAddress: token.address,
      fundingMode: data.fundingMode,
      reviewWindowSeconds: data.reviewWindowSeconds,
      disputeResponseWindowSeconds: data.disputeResponseWindowSeconds,
      maxRevisions: data.maxRevisions,
      contractSpecHash,
      milestoneAmounts: parsedMilestones.map((m) => BigInt(m.amountUnits)),
      milestoneDueDates: parsedMilestones.map((m) =>
        m.dueAt ? BigInt(Math.floor(m.dueAt.getTime() / 1000)) : 0n
      ),
    });

    return NextResponse.json(
      {
        escrow: createdEscrow,
        milestones: insertedMilestones.toSorted(
          (a, b) => a.milestoneIndex - b.milestoneIndex
        ),
        escrowUrl: `/escrows/${escrowId}`,
        onchainCreateTx: deployment.vaultAddress
          ? {
              to: deployment.vaultAddress,
              data: createCalldata,
              chainId: token.chainId,
            }
          : null,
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
      { error: "Unable to create escrow contract." },
      { status: 500 }
    );
  }
}
