import { and, eq, inArray, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { isSupportedChainId, type SupportedChainId } from "@/config/chains";
import {
  getTokenBySymbol,
  type SupportedTokenSymbol,
  type TokenConfig,
} from "@/config/tokens";
import { getDb } from "@/db";
import { opportunities, submissions, type Opportunity, type User } from "@/db/schema";
import {
  AuthError,
  extractAccessToken,
  getOrCreateAuthenticatedUser,
} from "@/lib/auth";
import { parseTokenAmount, toBigIntUnits } from "@/lib/money";

export interface HirerReputation {
  readonly paidCount: number;
  readonly totalBounties: number;
}

export const EMPTY_REPUTATION: HirerReputation = {
  paidCount: 0,
  totalBounties: 0,
};

export async function getOptionalUser(request: Request): Promise<User | null> {
  if (!extractAccessToken(request)) return null;
  try {
    return await getOrCreateAuthenticatedUser(request);
  } catch {
    return null;
  }
}

export async function getReputationMap(
  db: ReturnType<typeof getDb>,
  creatorIds: readonly (string | null | undefined)[]
): Promise<Map<string, HirerReputation>> {
  const uniqueIds = Array.from(
    new Set(creatorIds.filter((id): id is string => Boolean(id)))
  );
  const map = new Map<string, HirerReputation>();
  if (uniqueIds.length === 0) return map;

  const [bountyTotals, paidTotals] = await Promise.all([
    db
      .select({
        creatorId: opportunities.creatorId,
        count: sql<number>`count(*)::int`,
      })
      .from(opportunities)
      .where(
        and(
          eq(opportunities.origin, "NATIVE"),
          eq(opportunities.jobType, "BOUNTY"),
          inArray(opportunities.creatorId, uniqueIds)
        )
      )
      .groupBy(opportunities.creatorId),
    db
      .select({
        creatorId: opportunities.creatorId,
        count: sql<number>`count(distinct ${submissions.opportunityId})::int`,
      })
      .from(submissions)
      .innerJoin(opportunities, eq(submissions.opportunityId, opportunities.id))
      .where(
        and(
          eq(submissions.status, "PAID"),
          inArray(opportunities.creatorId, uniqueIds)
        )
      )
      .groupBy(opportunities.creatorId),
  ]);

  const paidByCreator = new Map<string, number>();
  for (const row of paidTotals) {
    if (row.creatorId) {
      paidByCreator.set(row.creatorId, Number(row.count) || 0);
    }
  }

  for (const row of bountyTotals) {
    if (row.creatorId) {
      map.set(row.creatorId, {
        totalBounties: Number(row.count) || 0,
        paidCount: paidByCreator.get(row.creatorId) ?? 0,
      });
    }
  }

  return map;
}

export function resolveTargetToken(params: {
  chainId?: number | null;
  tokenSymbol?: string | null;
  fallbackChainId?: number | null;
  fallbackTokenSymbol?: string | null;
  compensationText?: string | null;
}): { ok: true; token: TokenConfig } | { ok: false; error: string } {
  const parsedTokenMatch = params.compensationText?.match(
    /\b(USDC|USDT|DAI|IDRX)\b/i
  )?.[1];

  const candidateChain =
    params.chainId ?? params.fallbackChainId ?? (8453 as SupportedChainId);
  const candidateSymbol = (
    params.tokenSymbol ??
    params.fallbackTokenSymbol ??
    parsedTokenMatch ??
    "USDC"
  ).toUpperCase() as SupportedTokenSymbol;

  if (!isSupportedChainId(candidateChain)) {
    return { ok: false, error: "Unsupported payout network selected." };
  }

  const token = getTokenBySymbol(candidateChain, candidateSymbol);
  if (!token) {
    // Only fall back to chain's USDC when caller did not explicitly pick an incompatible pair.
    if (!params.chainId && !params.tokenSymbol) {
      const baseUsdc = getTokenBySymbol(8453, "USDC");
      if (baseUsdc) return { ok: true, token: baseUsdc };
    }
    return {
      ok: false,
      error: `${candidateSymbol} is not supported on chain ${candidateChain}.`,
    };
  }

  return { ok: true, token };
}

export function parsePositiveUnits(params: {
  amount?: string | null;
  amountUnits?: string | null;
  decimals: number;
}): { ok: true; units: bigint } | { ok: false; error: string } {
  try {
    const units = params.amountUnits
      ? toBigIntUnits(params.amountUnits)
      : params.amount
        ? parseTokenAmount(params.amount, params.decimals)
        : 0n;

    if (units <= 0n) {
      return { ok: false, error: "Amount must be greater than zero." };
    }
    return { ok: true, units };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Invalid token amount.",
    };
  }
}

export function resolveOpportunityPayoutUnits(
  opp: Pick<Opportunity, "budgetUnits" | "compensationText">,
  token: TokenConfig,
  overrideAmount?: string | null
): { ok: true; units: bigint } | { ok: false; error: string } {
  if (overrideAmount) {
    return parsePositiveUnits({ amount: overrideAmount, decimals: token.decimals });
  }
  if (opp.budgetUnits) {
    return parsePositiveUnits({
      amountUnits: opp.budgetUnits,
      decimals: token.decimals,
    });
  }
  return {
    ok: false,
    error: "A valid payout amount is required for this opportunity.",
  };
}

export function handleOpportunityApiError(
  error: unknown,
  fallbackMessage: string
): NextResponse {
  if (error instanceof AuthError) {
    return NextResponse.json(
      { error: error.message },
      { status: error.status }
    );
  }
  return NextResponse.json({ error: fallbackMessage }, { status: 500 });
}
