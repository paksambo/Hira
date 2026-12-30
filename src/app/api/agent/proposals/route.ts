import { and, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { NextResponse } from "next/server";
import { z } from "zod";
import { isSupportedChainId } from "@/config/chains";
import { SUPPORTED_TOKEN_SYMBOLS } from "@/config/tokens";
import { isSameWalletAsOpportunityCreatorRls, withRlsContext } from "@/db";
import { opportunities, proposals } from "@/db/schema";
import {
  isUniqueViolationError,
  resolveTargetToken,
} from "@/app/api/opportunities/_lib";
import { AgentAuthError, authenticateAgentRequest } from "@/lib/agent-auth";
import { parseTokenAmount, toBigIntUnits } from "@/lib/money";
import { checkDistributedRateLimit, rateLimitResponse } from "@/lib/rate-limit";
import { verifySafeUrl } from "@/lib/url-safety";

const inFlightAgentProposals = new Set<string>();

const agentProposalSchema = z
  .object({
    opportunityId: z.string().trim().min(1, "Opportunity ID is required."),
    pitch: z
      .string()
      .trim()
      .min(10, "Proposal pitch must be at least 10 characters.")
      .max(4000, "Proposal pitch must be 4000 characters or fewer."),
    portfolioUrl: z
      .string()
      .trim()
      .min(1, "Portfolio URL is required.")
      .max(2048, "Portfolio URL is too long."),
    proposedBudgetUnits: z.string().trim().optional(),
    proposedBudget: z.string().trim().optional(),
    chainId: z
      .number()
      .int()
      .refine((id) => isSupportedChainId(id), "Unsupported network.")
      .optional(),
    tokenSymbol: z.enum(SUPPORTED_TOKEN_SYMBOLS).optional(),
  })
  .refine(
    (data) => Boolean(data.proposedBudgetUnits || data.proposedBudget),
    {
      message: "Provide proposedBudgetUnits or proposedBudget.",
      path: ["proposedBudget"],
    }
  );

export async function POST(request: Request) {
  let inFlightKey: string | null = null;
  try {
    const { user, apiKey } = await authenticateAgentRequest(
      request,
      "proposals:write"
    );
    const rate = await checkDistributedRateLimit({
      key: `agent-proposals-write:${apiKey.id}`,
      limit: 30,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      return rateLimitResponse(rate);
    }

    // Secondary per-user limit prevents bypassing rate limits by rotating multiple API keys.
    const userRate = await checkDistributedRateLimit({
      key: `proposals-create:${user.id}`,
      limit: 15,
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

    const parsed = agentProposalSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid proposal payload.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const data = parsed.data;

    const oppRate = await checkDistributedRateLimit({
      key: `proposals-opp:${data.opportunityId}`,
      limit: 30,
      windowMs: 60_000,
    });
    if (!oppRate.allowed) {
      return rateLimitResponse(oppRate);
    }

    const lockKey = `${data.opportunityId}:${user.id}`;
    if (inFlightAgentProposals.has(lockKey)) {
      return NextResponse.json(
        { error: "A proposal for this contract is already being processed." },
        { status: 409, headers: { "Cache-Control": "no-store" } }
      );
    }
    inFlightAgentProposals.add(lockKey);
    inFlightKey = lockKey;

    const safety = await verifySafeUrl(data.portfolioUrl);
    if (!safety.safe || !safety.normalizedUrl) {
      const isUnconfigured = safety.reason === "SAFETY_SCAN_UNCONFIGURED";
      const isPending = safety.reason === "SAFETY_SCAN_PENDING";
      return NextResponse.json(
        {
          error: isUnconfigured
            ? "URL safety verification service is not configured."
            : isPending
              ? "Portfolio URL was submitted for safety scanning and is still pending verification. Retry shortly."
              : "Portfolio URL failed allowlist or safety verification.",
          reason: safety.reason,
        },
        { status: isUnconfigured || isPending ? 503 : 400 }
      );
    }

    const result = await withRlsContext(
      { userId: user.id, walletAddress: user.walletAddress },
      async (tx) => {
        const [opportunity] = await tx
          .select({
            id: opportunities.id,
            origin: opportunities.origin,
            jobType: opportunities.jobType,
            status: opportunities.status,
            creatorId: opportunities.creatorId,
            budgetChainId: opportunities.budgetChainId,
            budgetTokenSymbol: opportunities.budgetTokenSymbol,
            compensationText: opportunities.compensationText,
            deadlineAt: opportunities.deadlineAt,
          })
          .from(opportunities)
          .where(eq(opportunities.id, data.opportunityId))
          .limit(1);

        if (!opportunity) {
          return {
            kind: "error" as const,
            status: 404,
            body: { error: "Opportunity not found." },
          };
        }

        if (
          opportunity.origin !== "NATIVE" ||
          opportunity.jobType !== "CONTRACT" ||
          opportunity.status !== "ACTIVE"
        ) {
          return {
            kind: "error" as const,
            status: 409,
            body: {
              error:
                "Proposals can only be submitted to active Native Contract opportunities.",
            },
          };
        }

        if (
          opportunity.deadlineAt &&
          opportunity.deadlineAt.getTime() <= Date.now()
        ) {
          return {
            kind: "error" as const,
            status: 409,
            body: { error: "This contract proposal deadline has passed." },
          };
        }

        const sameCreatorWallet =
          opportunity.creatorId !== user.id && Boolean(user.walletAddress)
            ? await isSameWalletAsOpportunityCreatorRls(tx, opportunity.id)
            : false;

        if (opportunity.creatorId === user.id || sameCreatorWallet) {
          return {
            kind: "error" as const,
            status: 409,
            body: {
              error: "You cannot submit a proposal to your own opportunity.",
            },
          };
        }

        const existingProposals = await tx
          .select({ id: proposals.id })
          .from(proposals)
          .where(
            and(
              eq(proposals.opportunityId, opportunity.id),
              eq(proposals.talentId, user.id)
            )
          )
          .limit(1);

        if (existingProposals.length > 0) {
          return {
            kind: "error" as const,
            status: 409,
            body: {
              error: "You have already submitted a proposal to this contract.",
            },
          };
        }

        const tokenRes = resolveTargetToken({
          chainId: data.chainId,
          tokenSymbol: data.tokenSymbol,
          fallbackChainId: opportunity.budgetChainId ?? user.defaultPayoutChainId,
          fallbackTokenSymbol:
            opportunity.budgetTokenSymbol ?? user.defaultPayoutToken,
          compensationText: opportunity.compensationText,
        });
        if (!tokenRes.ok) {
          return {
            kind: "error" as const,
            status: 400,
            body: { error: tokenRes.error },
          };
        }

        let budgetUnits: bigint;
        try {
          if (data.proposedBudgetUnits) {
            budgetUnits = toBigIntUnits(data.proposedBudgetUnits);
          } else if (data.proposedBudget) {
            budgetUnits = parseTokenAmount(
              data.proposedBudget,
              tokenRes.token.decimals
            );
          } else {
            return {
              kind: "error" as const,
              status: 400,
              body: { error: "Provide proposedBudgetUnits or proposedBudget." },
            };
          }
          if (budgetUnits <= 0n) {
            return {
              kind: "error" as const,
              status: 400,
              body: { error: "Proposed budget must be greater than zero." },
            };
          }
        } catch (err) {
          return {
            kind: "error" as const,
            status: 400,
            body: {
              error:
                err instanceof Error ? err.message : "Invalid proposed budget.",
            },
          };
        }

        try {
          const [created] = await tx
            .insert(proposals)
            .values({
              id: nanoid(),
              opportunityId: opportunity.id,
              talentId: user.id,
              pitch: data.pitch,
              portfolioUrl: safety.normalizedUrl!,
              proposedBudgetUnits: budgetUnits.toString(),
              status: "PENDING",
            })
            .returning({
              id: proposals.id,
              opportunityId: proposals.opportunityId,
              talentId: proposals.talentId,
              pitch: proposals.pitch,
              portfolioUrl: proposals.portfolioUrl,
              proposedBudgetUnits: proposals.proposedBudgetUnits,
              status: proposals.status,
              createdAt: proposals.createdAt,
            });
          return { kind: "ok" as const, proposal: created };
        } catch (insertError) {
          if (isUniqueViolationError(insertError)) {
            return {
              kind: "error" as const,
              status: 409,
              body: {
                error: "You have already submitted a proposal to this contract.",
              },
            };
          }
          throw insertError;
        }
      }
    );

    if (result.kind === "error") {
      return NextResponse.json(result.body, {
        status: result.status,
        headers: { "Cache-Control": "no-store" },
      });
    }

    return NextResponse.json(
      { proposal: result.proposal },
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
      { error: "Unable to submit proposal." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  } finally {
    if (inFlightKey) {
      inFlightAgentProposals.delete(inFlightKey);
    }
  }
}
