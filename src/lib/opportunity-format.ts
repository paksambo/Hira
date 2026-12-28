import { getTokenBySymbol } from "@/config/tokens";
import { formatCurrencyDisplay, formatTokenAmount } from "@/lib/money";

export interface OpportunityMilestoneDraft {
  id: string;
  title: string;
  amount: string;
}

export interface OpportunityBudgetMeta {
  budgetDecimals?: number | null;
  budgetChainId?: number | null;
  budgetTokenSymbol?: string | null;
}

export function resolveOpportunityDecimals(
  opp?: OpportunityBudgetMeta | null
): number {
  if (typeof opp?.budgetDecimals === "number" && opp.budgetDecimals >= 0) {
    return opp.budgetDecimals;
  }
  if (opp?.budgetChainId && opp.budgetTokenSymbol) {
    const token = getTokenBySymbol(opp.budgetChainId, opp.budgetTokenSymbol);
    if (token) return token.decimals;
  }
  if (opp?.budgetTokenSymbol === "IDRX") return 2;
  if (opp?.budgetTokenSymbol === "DAI") return 18;
  return 6;
}

export function formatUnitsSmart(
  units: string | null,
  decimals: number,
  maxFractionDigits = 2
): string {
  if (!units) return "0";
  return formatTokenAmount(units, decimals, maxFractionDigits);
}

export function formatOpportunityBudget(
  units: string | null,
  opp?: OpportunityBudgetMeta | null
): string {
  if (!units) return "0";
  const decimals = resolveOpportunityDecimals(opp);
  return formatCurrencyDisplay(units, decimals, opp?.budgetTokenSymbol, 2);
}

export function splitTwoMilestones(
  units: string | null,
  decimals: number
): OpportunityMilestoneDraft[] {
  if (!units || !/^\d+$/.test(units) || BigInt(units) <= 0n) {
    return [
      { id: "m1", title: "Milestone 1: Kickoff & Initial Delivery", amount: "500" },
      { id: "m2", title: "Milestone 2: Final Sign-Off", amount: "500" },
    ];
  }
  const total = BigInt(units);
  const first = total / 2n;
  const second = total - first;
  const precision = Math.min(decimals, 6);
  return [
    {
      id: "m1",
      title: "Milestone 1: Initial Delivery",
      amount: formatTokenAmount(first, decimals, precision),
    },
    {
      id: "m2",
      title: "Milestone 2: Final Handover",
      amount: formatTokenAmount(second, decimals, precision),
    },
  ];
}
