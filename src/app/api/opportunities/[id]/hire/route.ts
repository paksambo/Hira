import { randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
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
  ESCROW_MAX_REVIEW_WINDOW_SECONDS,
  ESCROW_MAX_REVISIONS_CAP,
  ESCROW_MIN_REVIEW_WINDOW_SECONDS,
  getEscrowDeployment,
} from "@/config/escrow-contracts";
import {
  getEscrowTokenBySymbol,
  SUPPORTED_TOKEN_SYMBOLS,
} from "@/config/tokens";
import { getCounterpartyPayoutProfileRls, withRlsContext } from "@/db";
import {
  ESCROW_FUNDING_MODES,
  escrowContracts,
  escrowMilestones,
  invoices,
  milestones,
  opportunities,
  proposals,
} from "@/db/schema";
import { getOrCreateAuthenticatedUser } from "@/lib/auth";
import {
  computeEscrowSpecHash,
  computeOnchainEscrowId,
  encodeCreateEscrowCalldata,
} from "@/lib/escrow/calldata";
import { sumMilestoneUnits, toBigIntUnits } from "@/lib/money";
import { checkDistributedRateLimit, rateLimitResponse } from "@/lib/rate-limit";
import {
  handleOpportunityApiError,
  parsePositiveUnits,
  resolveTargetToken,
} from "../../_lib";

const hireMilestoneSchema = z
  .object({
    title: z.string().trim().min(2).max(120),
    amount: z.string().trim().optional().nullable(),
    amountUnits: z.string().trim().optional().nullable(),
  })
  .refine((m) => Boolean(m.amount || m.amountUnits), {
    message: "Each milestone requires a positive amount.",
  });

const hireSchema = z.object({
  proposalId: z.string().trim().min(1, "proposalId is required."),
  settlementMode: z
    .enum(["DIRECT_INVOICE", "ESCROW"])
    .default("DIRECT_INVOICE"),
  fundingMode: z
    .enum(ESCROW_FUNDING_MODES)
    .default("SEQUENTIAL_PER_MILESTONE"),
  reviewWindowSeconds: z
    .number()
    .int()
    .min(ESCROW_MIN_REVIEW_WINDOW_SECONDS)
    .max(ESCROW_MAX_REVIEW_WINDOW_SECONDS)
    .default(ESCROW_DEFAULT_REVIEW_WINDOW_SECONDS),
  maxRevisions: z
    .number()
    .int()
    .min(0)
    .max(ESCROW_MAX_REVISIONS_CAP)
    .default(ESCROW_DEFAULT_MAX_REVISIONS),
  targetChainId: z
    .number()
    .int()
    .refine((id) => isSupportedEscrowChainId(id), "Unsupported payout network.")
    .optional(),
  targetTokenSymbol: z.enum(SUPPORTED_TOKEN_SYMBOLS).optional(),
  milestones: z.array(hireMilestoneSchema).min(2).max(5).optional(),
});

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const user = await getOrCreateAuthenticatedUser(request);
    const rate = await checkDistributedRateLimit({
      key: `hire:${user.id}`,
      limit: 10,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      return rateLimitResponse(rate);
    }

    const { id } = await context.params;

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = hireSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Please review the hire and milestone fields.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const result = await withRlsContext(
      { userId: user.id, walletAddress: user.walletAddress },
      async (tx) => {
        const [opp] = await tx
          .select()
          .from(opportunities)
          .where(eq(opportunities.id, id))
          .limit(1);

        if (!opp) {
          return {
            kind: "error" as const,
            status: 404,
            body: { error: "Opportunity not found." },
          };
        }
        if (opp.origin !== "NATIVE" || opp.jobType !== "CONTRACT") {
          return {
            kind: "error" as const,
            status: 400,
            body: {
              error:
                "Contract hiring is only available on native contract postings.",
            },
          };
        }
        if (opp.creatorId !== user.id) {
          return {
            kind: "error" as const,
            status: 403,
            body: { error: "Only the contract creator can hire a candidate." },
          };
        }
        if (opp.status !== "ACTIVE") {
          return {
            kind: "error" as const,
            status: 409,
            body: {
              error: "This contract has already hired a candidate or is closed.",
            },
          };
        }

        const [prop] = await tx
          .select()
          .from(proposals)
          .where(
            and(
              eq(proposals.id, parsed.data.proposalId),
              eq(proposals.opportunityId, opp.id)
            )
          )
          .limit(1);

        if (!prop) {
          return {
            kind: "error" as const,
            status: 404,
            body: { error: "Proposal not found for this contract." },
          };
        }
        if (prop.status !== "PENDING") {
          return {
            kind: "error" as const,
            status: 409,
            body: { error: "This proposal has already been processed." },
          };
        }
        if (prop.talentId === user.id) {
          return {
            kind: "error" as const,
            status: 409,
            body: { error: "You cannot hire yourself for your own contract." },
          };
        }

        const talent = await getCounterpartyPayoutProfileRls(
          tx,
          opp.id,
          prop.talentId
        );

        if (!talent || !talent.walletAddress || !isAddress(talent.walletAddress)) {
          return {
            kind: "error" as const,
            status: 400,
            body: {
              error: "Candidate does not have a valid payout wallet address.",
            },
          };
        }
        if (
          user.walletAddress &&
          talent.walletAddress.toLowerCase() ===
            user.walletAddress.toLowerCase()
        ) {
          return {
            kind: "error" as const,
            status: 409,
            body: {
              error:
                "You cannot hire a candidate linked to your own wallet address.",
            },
          };
        }

        const testnetToken =
          parsed.data.targetChainId === 84532 && parsed.data.targetTokenSymbol
            ? getEscrowTokenBySymbol(
                parsed.data.targetChainId,
                parsed.data.targetTokenSymbol
              )
            : undefined;

        const tokenRes = testnetToken
          ? ({ ok: true as const, token: testnetToken })
          : resolveTargetToken({
              chainId: parsed.data.targetChainId,
              tokenSymbol: parsed.data.targetTokenSymbol,
              fallbackChainId: opp.budgetChainId ?? talent.defaultPayoutChainId,
              fallbackTokenSymbol:
                opp.budgetTokenSymbol ?? talent.defaultPayoutToken,
              compensationText: opp.compensationText,
            });
        if (!tokenRes.ok) {
          return {
            kind: "error" as const,
            status: 400,
            body: { error: tokenRes.error },
          };
        }

        const milestoneSpecs: Array<{ title: string; amountUnits: string }> =
          [];
        if (parsed.data.milestones && parsed.data.milestones.length >= 2) {
          for (const item of parsed.data.milestones) {
            const res = parsePositiveUnits({
              amount: item.amount,
              amountUnits: item.amountUnits,
              decimals: tokenRes.token.decimals,
            });
            if (!res.ok) {
              return {
                kind: "error" as const,
                status: 400,
                body: { error: res.error },
              };
            }
            milestoneSpecs.push({
              title: item.title,
              amountUnits: res.units.toString(),
            });
          }
        } else {
          const total = toBigIntUnits(prop.proposedBudgetUnits);
          if (total < 2n) {
            return {
              kind: "error" as const,
              status: 400,
              body: {
                error:
                  "Proposed budget is too small to split into 2 milestones.",
              },
            };
          }
          const firstHalf = total / 2n;
          const secondHalf = total - firstHalf;
          milestoneSpecs.push(
            {
              title: "Milestone 1: Kickoff & Architecture",
              amountUnits: firstHalf.toString(),
            },
            {
              title: "Milestone 2: Final Delivery",
              amountUnits: secondHalf.toString(),
            }
          );
        }

        const totalAmountUnits = sumMilestoneUnits(
          milestoneSpecs.map((m) => m.amountUnits)
        ).toString();

        const talentContact = {
          displayName: talent.displayName,
          email: talent.email,
          telegramHandle: talent.telegramHandle,
          walletAddress: talent.walletAddress,
        };
        const companyContact = {
          displayName: user.displayName,
          email: user.email,
          telegramHandle: user.telegramHandle,
          walletAddress: user.walletAddress,
        };

        // Atomically claim the ACTIVE contract inside the RLS transaction (prevents TOCTOU double-hire).
        const claimedOpps = await tx
          .update(opportunities)
          .set({ status: "CLOSED" })
          .where(
            and(eq(opportunities.id, opp.id), eq(opportunities.status, "ACTIVE"))
          )
          .returning({ id: opportunities.id });

        if (claimedOpps.length === 0) {
          return {
            kind: "error" as const,
            status: 409,
            body: {
              error: "This contract has already hired a candidate or is closed.",
            },
          };
        }

        if (parsed.data.settlementMode === "ESCROW") {
          if (!user.walletAddress || !isAddress(user.walletAddress)) {
            return {
              kind: "error" as const,
              status: 400,
              body: {
                error:
                  "Connect a valid wallet before hiring with escrow protection.",
              },
            };
          }

          const escrowId = nanoid();
          const escrowSlug = nanoid(21);
          const payerAddress = user.walletAddress.toLowerCase();
          const payeeAddress = talent.walletAddress.toLowerCase();
          const deployment = getEscrowDeployment(
            tokenRes.token.chainId as EscrowChainId
          );
          const arbiterAddress = (
            deployment.defaultArbiterAddress ??
            process.env.TREASURY_WALLET_ADDRESS ??
            payerAddress
          ).toLowerCase();

          const salt = `0x${randomBytes(32).toString("hex")}` as `0x${string}`;
          const contractSpecHash = computeEscrowSpecHash({
            title: `Contract: ${opp.title}`,
            description: opp.description.slice(0, 500),
            tokenAddress: tokenRes.token.address,
            chainId: tokenRes.token.chainId,
            milestones: milestoneSpecs.map((m) => ({
              title: m.title,
              amountUnits: m.amountUnits,
              dueAt: null,
            })),
          });
          const onchainEscrowId = computeOnchainEscrowId({
            chainId: tokenRes.token.chainId,
            payerAddress,
            payeeAddress,
            salt,
          });

          const [createdEscrow] = await tx
            .insert(escrowContracts)
            .values({
              id: escrowId,
              slug: escrowSlug,
              onchainEscrowId: onchainEscrowId.toLowerCase(),
              salt,
              contractAddress: deployment.vaultAddress?.toLowerCase() ?? null,
              chainId: tokenRes.token.chainId,
              opportunityId: opp.id,
              proposalId: prop.id,
              payerUserId: user.id,
              payeeUserId: talent.id,
              payerAddress,
              payeeAddress,
              arbiterAddress,
              tokenAddress: tokenRes.token.address,
              tokenSymbol: tokenRes.token.symbol,
              tokenDecimals: tokenRes.token.decimals,
              totalAmountUnits,
              fundingMode: parsed.data.fundingMode,
              platformFeeBps: ESCROW_DEFAULT_PLATFORM_FEE_BPS,
              arbiterFeeBps: ESCROW_DEFAULT_ARBITER_FEE_BPS,
              reviewWindowSeconds: parsed.data.reviewWindowSeconds,
              disputeResponseWindowSeconds:
                ESCROW_DEFAULT_DISPUTE_WINDOW_SECONDS,
              maxRevisions: parsed.data.maxRevisions,
              contractSpecHash,
              title: `Contract: ${opp.title}`,
              description: opp.description.slice(0, 500),
              status: "AWAITING_DEPLOYMENT",
            })
            .returning();

          await tx.insert(escrowMilestones).values(
            milestoneSpecs.map((m, idx) => ({
              id: nanoid(),
              escrowId,
              milestoneIndex: idx,
              title: m.title,
              amountUnits: m.amountUnits,
              status: "UNFUNDED" as const,
            }))
          );

          const [updatedProposal] = await tx
            .update(proposals)
            .set({ status: "HIRED" })
            .where(and(eq(proposals.id, prop.id), eq(proposals.status, "PENDING")))
            .returning();

          const createCalldata = encodeCreateEscrowCalldata({
            salt,
            payeeAddress,
            tokenAddress: tokenRes.token.address,
            fundingMode: parsed.data.fundingMode,
            reviewWindowSeconds: parsed.data.reviewWindowSeconds,
            disputeResponseWindowSeconds: ESCROW_DEFAULT_DISPUTE_WINDOW_SECONDS,
            maxRevisions: parsed.data.maxRevisions,
            contractSpecHash,
            milestoneAmounts: milestoneSpecs.map((m) => BigInt(m.amountUnits)),
            milestoneDueDates: milestoneSpecs.map(() => 0n),
          });

          const escrowUrl = `/escrows/${escrowId}`;
          return {
            kind: "ok" as const,
            status: 201,
            body: {
              settlementMode: "ESCROW",
              escrowUrl,
              paymentUrl: escrowUrl,
              escrow: createdEscrow,
              proposal: updatedProposal,
              onchainCreateTx: deployment.vaultAddress
                ? {
                    to: deployment.vaultAddress,
                    data: createCalldata,
                    chainId: tokenRes.token.chainId,
                  }
                : null,
              contact: {
                ...talentContact,
                talent: talentContact,
                company: companyContact,
              },
            },
          };
        }

        const invoiceId = nanoid();
        const invoiceSlug = nanoid(21);
        const expiresAt = new Date(Date.now() + 7 * 86_400_000);

        const [createdInvoice] = await tx
          .insert(invoices)
          .values({
            id: invoiceId,
            slug: invoiceSlug,
            creatorId: user.id,
            opportunityId: opp.id,
            mode: "INVOICE",
            paymentType: "MILESTONE",
            title: `Contract: ${opp.title}`,
            description: opp.description.slice(0, 500),
            recipientAddress: talent.walletAddress.toLowerCase(),
            targetChainId: tokenRes.token.chainId,
            targetTokenAddress: tokenRes.token.address,
            targetTokenSymbol: tokenRes.token.symbol,
            targetTokenDecimals: tokenRes.token.decimals,
            totalAmountUnits,
            status: "AWAITING_PAYMENT",
            expiresAt,
          })
          .returning();

        await tx.insert(milestones).values(
          milestoneSpecs.map((m, idx) => ({
            id: nanoid(),
            invoiceId,
            sequenceOrder: idx + 1,
            title: m.title,
            amountUnits: m.amountUnits,
            status:
              idx === 0 ? ("AWAITING_PAYMENT" as const) : ("LOCKED" as const),
            handoverCiphertext: null,
            handoverIv: null,
            handoverAuthTag: null,
            unlockedAt: null,
          }))
        );

        const [updatedProposal] = await tx
          .update(proposals)
          .set({
            status: "HIRED",
            invoiceId,
          })
          .where(and(eq(proposals.id, prop.id), eq(proposals.status, "PENDING")))
          .returning();

        return {
          kind: "ok" as const,
          status: 201,
          body: {
            settlementMode: "DIRECT_INVOICE",
            paymentUrl: `/pay/${invoiceSlug}`,
            invoiceSlug,
            invoice: createdInvoice,
            proposal: updatedProposal,
            contact: {
              ...talentContact,
              talent: talentContact,
              company: companyContact,
            },
          },
        };
      }
    );

    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    return handleOpportunityApiError(error, "Unable to hire candidate.");
  }
}
