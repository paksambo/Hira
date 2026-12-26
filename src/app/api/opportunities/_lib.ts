import { and, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { isSupportedChainId, type SupportedChainId } from "@/config/chains";
import {
  getTokenBySymbol,
  type SupportedTokenSymbol,
  type TokenConfig,
} from "@/config/tokens";
import { getDb } from "@/db";
import {
  invoices,
  opportunities,
  submissions,
  users,
  type Opportunity,
  type User,
} from "@/db/schema";
import {
  AuthError,
  extractAccessToken,
  getOrCreateAuthenticatedUser,
} from "@/lib/auth";
import { parseTokenAmount, scaleTokenUnits, toBigIntUnits } from "@/lib/money";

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
      .leftJoin(users, eq(opportunities.creatorId, users.id))
      .leftJoin(invoices, eq(submissions.invoiceId, invoices.id))
      .where(
        and(
          eq(submissions.status, "PAID"),
          ne(submissions.talentId, opportunities.creatorId),
          or(
            isNull(invoices.id),
            isNull(users.id),
            sql`lower(${invoices.recipientAddress}) <> lower(${users.walletAddress})`
          ),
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

export function convertSamePegUnits(params: {
  units: bigint;
  fromToken: TokenConfig;
  toToken: TokenConfig;
  fromDecimals?: number | null;
}): { ok: true; units: bigint } | { ok: false; error: string } {
  if (params.fromToken.peggedCurrency !== params.toToken.peggedCurrency) {
    return {
      ok: false,
      error: `Currency mismatch: bounty is denominated in ${params.fromToken.symbol} (${params.fromToken.peggedCurrency}) and cannot be matched against ${params.toToken.symbol} (${params.toToken.peggedCurrency}).`,
    };
  }

  const sourceDecimals = params.fromDecimals ?? params.fromToken.decimals;
  try {
    const converted = scaleTokenUnits(
      params.units,
      sourceDecimals,
      params.toToken.decimals,
      "ceil"
    );
    if (converted <= 0n) {
      return { ok: false, error: "Converted amount must be greater than zero." };
    }
    return { ok: true, units: converted };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Unable to scale token units.",
    };
  }
}

function inferLegacyChainId(compensationText?: string | null): SupportedChainId | undefined {
  if (!compensationText) return undefined;
  const lower = compensationText.toLowerCase();
  if (/\b(bsc|bnb)\b/.test(lower)) return 56;
  if (/\barbitrum\b/.test(lower)) return 42161;
  if (/\bpolygon\b/.test(lower)) return 137;
  if (/\bethereum\b/.test(lower)) return 1;
  if (/\bbase\b/.test(lower)) return 8453;
  return undefined;
}

export function resolveOpportunityBudgetToken(
  opp: Pick<
    Opportunity,
    "budgetChainId" | "budgetTokenSymbol" | "budgetDecimals" | "compensationText"
  >,
  fallback?: { chainId?: number | null; tokenSymbol?: string | null }
): { ok: true; token: TokenConfig; decimals: number } | { ok: false; error: string } {
  if (opp.budgetChainId && opp.budgetTokenSymbol) {
    const stored = getTokenBySymbol(opp.budgetChainId, opp.budgetTokenSymbol);
    if (!stored) {
      return {
        ok: false,
        error: `Stored bounty asset ${opp.budgetTokenSymbol} on chain ${opp.budgetChainId} is no longer supported.`,
      };
    }
    return {
      ok: true,
      token: stored,
      decimals: opp.budgetDecimals ?? stored.decimals,
    };
  }

  const inferredChain = inferLegacyChainId(opp.compensationText);
  const fallbackRes = resolveTargetToken({
    fallbackChainId: inferredChain ?? fallback?.chainId ?? 8453,
    fallbackTokenSymbol: fallback?.tokenSymbol ?? null,
    compensationText: opp.compensationText,
  });
  if (!fallbackRes.ok) return fallbackRes;
  return {
    ok: true,
    token: fallbackRes.token,
    decimals: opp.budgetDecimals ?? fallbackRes.token.decimals,
  };
}

export function resolveStoredBudgetDecimals(
  opp: Pick<
    Opportunity,
    "budgetUnits" | "budgetChainId" | "budgetTokenSymbol" | "budgetDecimals" | "compensationText"
  >
): number | null {
  if (typeof opp.budgetDecimals === "number" && opp.budgetDecimals >= 0) {
    return opp.budgetDecimals;
  }
  if (opp.budgetChainId && opp.budgetTokenSymbol) {
    const token = getTokenBySymbol(opp.budgetChainId, opp.budgetTokenSymbol);
    if (token) return token.decimals;
  }
  if (opp.budgetUnits) {
    const resolved = resolveOpportunityBudgetToken(opp);
    if (resolved.ok) return resolved.decimals;
  }
  return null;
}

export function resolveOpportunityPayoutUnits(
  opp: Pick<
    Opportunity,
    | "budgetUnits"
    | "budgetChainId"
    | "budgetTokenSymbol"
    | "budgetDecimals"
    | "compensationText"
  >,
  token: TokenConfig,
  overrideAmount?: string | null
): { ok: true; units: bigint } | { ok: false; error: string } {
  if (overrideAmount) {
    return parsePositiveUnits({ amount: overrideAmount, decimals: token.decimals });
  }
  if (opp.budgetUnits) {
    const rawUnitsRes = parsePositiveUnits({
      amountUnits: opp.budgetUnits,
      decimals: opp.budgetDecimals ?? token.decimals,
    });
    if (!rawUnitsRes.ok) return rawUnitsRes;

    // Never trust caller-chosen payout chain as legacy source chain; default legacy rows to Base (8453).
    const sourceTokenRes = resolveOpportunityBudgetToken(opp, {
      chainId: 8453,
      tokenSymbol: "USDC",
    });
    if (!sourceTokenRes.ok) return sourceTokenRes;

    return convertSamePegUnits({
      units: rawUnitsRes.units,
      fromToken: sourceTokenRes.token,
      toToken: token,
      fromDecimals: sourceTokenRes.decimals,
    });
  }
  return {
    ok: false,
    error: "A valid payout amount is required for this opportunity.",
  };
}

export function isUniqueViolationError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as { code?: unknown; cause?: unknown };
  if (err.code === "23505") return true;
  if (err.cause && typeof err.cause === "object") {
    return (err.cause as { code?: unknown }).code === "23505";
  }
  return false;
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
