import { desc } from "drizzle-orm";
import { withRlsContext } from "@/db";
import {
  buildInternalRlsContext,
  type InternalPrincipal,
} from "@/lib/internal-auth";
import {
  agentApiKeys,
  internalAuditLogs,
  internalMembers,
  invoices,
  milestones,
  opportunities,
  paymentAttempts,
  proposals,
  submissions,
  users,
  type AgentApiKey,
  type Invoice,
  type Milestone,
  type Opportunity,
  type PaymentAttempt,
  type Proposal,
  type Submission,
  type User,
} from "@/db/schema";
import { getChainConfig } from "@/config/chains";
import {
  type InternalMetricsDomain,
  type InternalTimeRange,
  resolveRangeStartDate,
} from "@/lib/internal-rbac";
import { applyFeeBps, scaleTokenUnits, toBigIntUnits } from "@/lib/money";

export interface DailySeriesPoint {
  readonly date: string; // YYYY-MM-DD
  readonly value: number;
  readonly secondaryValue?: number;
}

export interface BreakdownItem {
  readonly key: string;
  readonly label: string;
  readonly count: number;
  readonly usdMicroUnits?: string;
  readonly idrxUnits?: string;
  readonly sharePct: number;
}

export interface OverviewMetricsPayload {
  readonly domain: "overview";
  readonly range: InternalTimeRange;
  readonly generatedAt: string;
  readonly kpis: {
    readonly gmvUsdMicroUnits: string;
    readonly gmvIdrxUnits: string;
    readonly feeRevenueUsdMicroUnits: string;
    readonly feeRevenueIdrxUnits: string;
    readonly totalUsers: number;
    readonly newUsersInRange: number;
    readonly onboardingRatePct: number;
    readonly paymentSuccessRatePct: number;
    readonly completedPaymentsInRange: number;
    readonly activeOpportunities: number;
    readonly nativeOpportunities: number;
    readonly activeAgentKeys: number;
    readonly telegramConnectedUsers: number;
    readonly activeInternalMembers: number;
  };
  readonly alerts: ReadonlyArray<{
    readonly severity: "error" | "pending" | "neutral";
    readonly title: string;
    readonly detail: string;
    readonly count: number;
  }>;
  readonly dailySignups: readonly DailySeriesPoint[];
  readonly dailyCompletedPayments: readonly DailySeriesPoint[];
  readonly recentAudit: ReadonlyArray<{
    readonly id: string;
    readonly actorEmail: string | null;
    readonly actorRole: string;
    readonly action: string;
    readonly summary: string;
    readonly createdAt: string;
  }>;
}

export interface OperationsMetricsPayload {
  readonly domain: "operations";
  readonly range: InternalTimeRange;
  readonly generatedAt: string;
  readonly health: {
    readonly totalPaymentAttempts: number;
    readonly completedCount: number;
    readonly bridgingCount: number;
    readonly submittedCount: number;
    readonly failedCount: number;
    readonly refundedCount: number;
    readonly successRatePct: number;
    readonly activeAgentKeys: number;
    readonly revokedAgentKeys: number;
    readonly telegramConnectedUsers: number;
    readonly unverifiedNativeOpportunities: number;
  };
  readonly recentPayments: ReadonlyArray<{
    readonly id: string;
    readonly invoiceSlug: string | null;
    readonly invoiceTitle: string | null;
    readonly senderAddress: string;
    readonly sourceChainId: number;
    readonly sourceChainName: string;
    readonly targetChainId: number | null;
    readonly targetChainName: string | null;
    readonly targetTokenSymbol: string | null;
    readonly amountDisplayUnits: string;
    readonly amountDecimals: number;
    readonly platformFeeBps: number;
    readonly lifiTool: string | null;
    readonly sourceTxHash: string;
    readonly destTxHash: string | null;
    readonly status: PaymentAttempt["status"];
    readonly failureReason: string | null;
    readonly createdAt: string;
  }>;
  readonly opportunities: ReadonlyArray<{
    readonly id: string;
    readonly title: string;
    readonly companyName: string;
    readonly origin: Opportunity["origin"];
    readonly sourceName: string;
    readonly category: Opportunity["category"];
    readonly jobType: Opportunity["jobType"];
    readonly status: Opportunity["status"];
    readonly fundsVerified: boolean;
    readonly budgetUnits: string | null;
    readonly budgetTokenSymbol: string | null;
    readonly budgetDecimals: number | null;
    readonly createdAt: string;
  }>;
  readonly users: ReadonlyArray<{
    readonly id: string;
    readonly displayName: string | null;
    readonly email: string | null;
    readonly walletAddress: string;
    readonly defaultMode: User["defaultMode"];
    readonly onboardingCompleted: boolean;
    readonly telegramConnected: boolean;
    readonly createdAt: string;
  }>;
}

export interface BusinessMetricsPayload {
  readonly domain: "business";
  readonly range: InternalTimeRange;
  readonly generatedAt: string;
  readonly summary: {
    readonly settledUsdMicroUnits: string;
    readonly settledIdrxUnits: string;
    readonly pendingUsdMicroUnits: string;
    readonly pendingIdrxUnits: string;
    readonly estimatedFeeUsdMicroUnits: string;
    readonly estimatedFeeIdrxUnits: string;
    readonly directZeroFeeCount: number;
    readonly routedFeeBearingCount: number;
    readonly totalInvoices: number;
    readonly completedInvoices: number;
    readonly invoiceCompletionRatePct: number;
    readonly avgSettledUsdMicroUnits: string;
    readonly paymentSuccessRatePct: number;
  };
  readonly byChain: readonly BreakdownItem[];
  readonly byToken: readonly BreakdownItem[];
  readonly byInvoiceStatus: readonly BreakdownItem[];
  readonly byPaymentType: readonly BreakdownItem[];
  readonly byMode: readonly BreakdownItem[];
  readonly dailySettledUsd: readonly DailySeriesPoint[];
  readonly topCompanies: ReadonlyArray<{
    readonly label: string;
    readonly invoiceCount: number;
    readonly settledUsdMicroUnits: string;
    readonly settledIdrxUnits: string;
  }>;
}

export interface GrowthMetricsPayload {
  readonly domain: "growth";
  readonly range: InternalTimeRange;
  readonly generatedAt: string;
  readonly summary: {
    readonly totalUsers: number;
    readonly newUsersInRange: number;
    readonly onboardingCompletionRatePct: number;
    readonly activationRatePct: number;
    readonly repeatActorRatePct: number;
    readonly talentCount: number;
    readonly companyCount: number;
    readonly telegramAdoptionRatePct: number;
    readonly activeAgentKeysCount: number;
    readonly recentlyUsedAgentKeysCount: number;
  };
  readonly funnel: ReadonlyArray<{
    readonly step: string;
    readonly count: number;
    readonly conversionFromPrevPct: number;
    readonly conversionFromTopPct: number;
  }>;
  readonly liquidity: {
    readonly nativeBounties: number;
    readonly totalSubmissions: number;
    readonly winnersSelected: number;
    readonly submissionsPaid: number;
    readonly bountyPaidRatePct: number;
    readonly nativeContracts: number;
    readonly totalProposals: number;
    readonly proposalsHired: number;
    readonly contractHireRatePct: number;
  };
  readonly weeklyCohorts: ReadonlyArray<{
    readonly week: string;
    readonly signups: number;
    readonly onboarded: number;
    readonly activated: number;
    readonly activationPct: number;
  }>;
  readonly dailySignups: readonly DailySeriesPoint[];
}

export interface MarketingMetricsPayload {
  readonly domain: "marketing";
  readonly range: InternalTimeRange;
  readonly generatedAt: string;
  readonly piiRedacted: true;
  readonly summary: {
    readonly totalSignups: number;
    readonly newSignupsInRange: number;
    readonly onboardingCompletionRatePct: number;
    readonly talentSharePct: number;
    readonly companySharePct: number;
    readonly telegramOptInRatePct: number;
    readonly totalActiveOpportunities: number;
    readonly nativeActiveOpportunities: number;
    readonly externalActiveOpportunities: number;
  };
  readonly dailySignups: readonly DailySeriesPoint[];
  readonly sources: ReadonlyArray<{
    readonly sourceName: string;
    readonly origin: Opportunity["origin"];
    readonly totalCount: number;
    readonly activeCount: number;
    readonly lastScrapedAt: string | null;
  }>;
  readonly byCategory: readonly BreakdownItem[];
  readonly byJobType: readonly BreakdownItem[];
  readonly topTags: ReadonlyArray<{
    readonly tag: string;
    readonly count: number;
    readonly sharePct: number;
  }>;
}

export type InternalMetricsPayload =
  | OverviewMetricsPayload
  | OperationsMetricsPayload
  | BusinessMetricsPayload
  | GrowthMetricsPayload
  | MarketingMetricsPayload;

export interface MetricsQueryOptions {
  readonly range: InternalTimeRange;
  readonly search?: string;
  readonly statusFilter?: string;
  readonly originFilter?: string;
  readonly now?: Date;
}

function toDayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function toIsoWeekKey(date: Date): string {
  const copy = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  );
  const dayNum = copy.getUTCDay() || 7;
  copy.setUTCDate(copy.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(copy.getUTCFullYear(), 0, 1));
  const weekNum = Math.ceil(
    ((copy.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7
  );
  return `${copy.getUTCFullYear()}-W${String(weekNum).padStart(2, "0")}`;
}

function roundPct(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 1000) / 10;
}

function safeToBigInt(raw: string | null | undefined): bigint {
  if (!raw) return 0n;
  try {
    return toBigIntUnits(raw);
  } catch {
    return 0n;
  }
}

function normalizeUsdMicro(
  unitsRaw: string,
  decimals: number,
  symbol: string | null | undefined
): bigint {
  if (symbol?.trim().toUpperCase() === "IDRX") return 0n;
  const raw = safeToBigInt(unitsRaw);
  if (raw === 0n) return 0n;
  try {
    return scaleTokenUnits(raw, decimals, 6, "floor");
  } catch {
    return 0n;
  }
}

function normalizeIdrxUnits2(
  unitsRaw: string,
  decimals: number,
  symbol: string | null | undefined
): bigint {
  if (symbol?.trim().toUpperCase() !== "IDRX") return 0n;
  const raw = safeToBigInt(unitsRaw);
  if (raw === 0n) return 0n;
  try {
    return scaleTokenUnits(raw, decimals, 2, "floor");
  } catch {
    return 0n;
  }
}

function buildDailyBucketDates(
  range: InternalTimeRange,
  now: Date
): string[] {
  const days = range === "7d" ? 7 : range === "30d" ? 30 : range === "90d" ? 30 : 30;
  const result: string[] = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(now.getTime() - i * 86_400_000);
    result.push(toDayKey(d));
  }
  return result;
}

function inRange(date: Date, startDate: Date | null): boolean {
  if (!startDate) return true;
  return date.getTime() >= startDate.getTime();
}

export interface RawAnalyticsSnapshot {
  readonly users: readonly User[];
  readonly opportunities: readonly Opportunity[];
  readonly invoices: readonly Invoice[];
  readonly milestones: readonly Milestone[];
  readonly paymentAttempts: readonly PaymentAttempt[];
  readonly submissions: readonly Submission[];
  readonly proposals: readonly Proposal[];
  readonly agentApiKeys: readonly AgentApiKey[];
  readonly activeInternalMembersCount: number;
  readonly recentAuditLogs: ReadonlyArray<{
    readonly id: string;
    readonly actorEmail: string | null;
    readonly actorRole: string;
    readonly action: string;
    readonly summary: string;
    readonly createdAt: Date;
  }>;
}

function computeBusinessAggregates(
  snapshot: RawAnalyticsSnapshot,
  range: InternalTimeRange,
  now: Date
): BusinessMetricsPayload {
  const startDate = resolveRangeStartDate(range, now);
  const invoiceMap = new Map(snapshot.invoices.map((inv) => [inv.id, inv]));
  const milestoneMap = new Map(snapshot.milestones.map((m) => [m.id, m]));
  const userMap = new Map(snapshot.users.map((u) => [u.id, u]));

  const rangedInvoices = snapshot.invoices.filter((inv) =>
    inRange(inv.createdAt, startDate)
  );
  const rangedAttempts = snapshot.paymentAttempts.filter((pa) =>
    inRange(pa.createdAt, startDate)
  );

  let settledUsdMicro = 0n;
  let settledIdrx = 0n;
  let pendingUsdMicro = 0n;
  let pendingIdrx = 0n;
  let feeUsdMicro = 0n;
  let feeIdrx = 0n;
  let directZeroFeeCount = 0;
  let routedFeeBearingCount = 0;
  let completedAttemptCount = 0;
  let terminalAttemptCount = 0;

  const chainBuckets = new Map<
    number,
    { count: number; usd: bigint; idrx: bigint }
  >();
  const tokenBuckets = new Map<
    string,
    { count: number; usd: bigint; idrx: bigint }
  >();
  const companyBuckets = new Map<
    string,
    { count: number; usd: bigint; idrx: bigint }
  >();

  const dailyBuckets = buildDailyBucketDates(range, now);
  const dailyUsdMap = new Map<string, bigint>(
    dailyBuckets.map((day) => [day, 0n])
  );

  for (const inv of rangedInvoices) {
    if (inv.status === "AWAITING_PAYMENT" || inv.status === "IN_PROGRESS") {
      pendingUsdMicro += normalizeUsdMicro(
        inv.totalAmountUnits,
        inv.targetTokenDecimals,
        inv.targetTokenSymbol
      );
      pendingIdrx += normalizeIdrxUnits2(
        inv.totalAmountUnits,
        inv.targetTokenDecimals,
        inv.targetTokenSymbol
      );
    }
  }

  for (const pa of rangedAttempts) {
    if (
      pa.status === "COMPLETED" ||
      pa.status === "FAILED" ||
      pa.status === "REFUNDED"
    ) {
      terminalAttemptCount += 1;
    }

    if (pa.status !== "COMPLETED") continue;
    completedAttemptCount += 1;

    const milestone = milestoneMap.get(pa.milestoneId);
    const invoice = milestone ? invoiceMap.get(milestone.invoiceId) : undefined;
    if (!milestone || !invoice) continue;

    const usd = normalizeUsdMicro(
      milestone.amountUnits,
      invoice.targetTokenDecimals,
      invoice.targetTokenSymbol
    );
    const idrx = normalizeIdrxUnits2(
      milestone.amountUnits,
      invoice.targetTokenDecimals,
      invoice.targetTokenSymbol
    );

    settledUsdMicro += usd;
    settledIdrx += idrx;

    const bps = Math.max(0, Math.min(pa.platformFeeBps, 9_999));
    if (bps === 0) {
      directZeroFeeCount += 1;
    } else {
      routedFeeBearingCount += 1;
      if (usd > 0n) {
        feeUsdMicro += applyFeeBps(usd, bps).feeUnits;
      }
      if (idrx > 0n) {
        feeIdrx += applyFeeBps(idrx, bps).feeUnits;
      }
    }

    const chainEntry = chainBuckets.get(invoice.targetChainId) ?? {
      count: 0,
      usd: 0n,
      idrx: 0n,
    };
    chainEntry.count += 1;
    chainEntry.usd += usd;
    chainEntry.idrx += idrx;
    chainBuckets.set(invoice.targetChainId, chainEntry);

    const tokenSym = invoice.targetTokenSymbol.toUpperCase();
    const tokenEntry = tokenBuckets.get(tokenSym) ?? {
      count: 0,
      usd: 0n,
      idrx: 0n,
    };
    tokenEntry.count += 1;
    tokenEntry.usd += usd;
    tokenEntry.idrx += idrx;
    tokenBuckets.set(tokenSym, tokenEntry);

    const creator = userMap.get(invoice.creatorId);
    const companyLabel =
      creator?.displayName?.trim() ||
      `Account #${invoice.creatorId.slice(0, 6)}`;
    const companyEntry = companyBuckets.get(companyLabel) ?? {
      count: 0,
      usd: 0n,
      idrx: 0n,
    };
    companyEntry.count += 1;
    companyEntry.usd += usd;
    companyEntry.idrx += idrx;
    companyBuckets.set(companyLabel, companyEntry);

    const dayKey = toDayKey(pa.createdAt);
    if (dailyUsdMap.has(dayKey)) {
      dailyUsdMap.set(dayKey, (dailyUsdMap.get(dayKey) ?? 0n) + usd);
    }
  }

  const completedInvoicesCount = rangedInvoices.filter(
    (inv) => inv.status === "COMPLETED"
  ).length;
  const usdCompletedCount = rangedAttempts.filter((pa) => {
    if (pa.status !== "COMPLETED") return false;
    const ms = milestoneMap.get(pa.milestoneId);
    const inv = ms ? invoiceMap.get(ms.invoiceId) : undefined;
    return inv && inv.targetTokenSymbol.toUpperCase() !== "IDRX";
  }).length;

  const avgSettledUsdMicro =
    usdCompletedCount > 0 ? settledUsdMicro / BigInt(usdCompletedCount) : 0n;

  const totalCompletedChains = Array.from(chainBuckets.values()).reduce(
    (acc, item) => acc + item.count,
    0
  );
  const byChain: BreakdownItem[] = Array.from(chainBuckets.entries())
    .sort((a, b) => (b[1].usd > a[1].usd ? 1 : b[1].usd < a[1].usd ? -1 : b[1].count - a[1].count))
    .map(([chainId, item]) => ({
      key: String(chainId),
      label: getChainConfig(chainId)?.name ?? `Chain ${chainId}`,
      count: item.count,
      usdMicroUnits: item.usd.toString(),
      idrxUnits: item.idrx.toString(),
      sharePct: roundPct(item.count, totalCompletedChains),
    }));

  const byToken: BreakdownItem[] = Array.from(tokenBuckets.entries())
    .sort((a, b) => b[1].count - a[1].count)
    .map(([symbol, item]) => ({
      key: symbol,
      label: symbol,
      count: item.count,
      usdMicroUnits: item.usd.toString(),
      idrxUnits: item.idrx.toString(),
      sharePct: roundPct(item.count, totalCompletedChains),
    }));

  const statusCounts = new Map<string, number>();
  const paymentTypeCounts = new Map<string, number>();
  const modeCounts = new Map<string, number>();
  for (const inv of rangedInvoices) {
    statusCounts.set(inv.status, (statusCounts.get(inv.status) ?? 0) + 1);
    paymentTypeCounts.set(
      inv.paymentType,
      (paymentTypeCounts.get(inv.paymentType) ?? 0) + 1
    );
    modeCounts.set(inv.mode, (modeCounts.get(inv.mode) ?? 0) + 1);
  }

  const byInvoiceStatus: BreakdownItem[] = Array.from(statusCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([status, count]) => ({
      key: status,
      label: status.replace(/_/g, " "),
      count,
      sharePct: roundPct(count, rangedInvoices.length),
    }));

  const byPaymentType: BreakdownItem[] = Array.from(paymentTypeCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([type, count]) => ({
      key: type,
      label: type === "MILESTONE" ? "Milestone" : "Single payment",
      count,
      sharePct: roundPct(count, rangedInvoices.length),
    }));

  const byMode: BreakdownItem[] = Array.from(modeCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([mode, count]) => ({
      key: mode,
      label: mode === "DIRECT_SEND" ? "Direct send" : "Invoice checkout",
      count,
      sharePct: roundPct(count, rangedInvoices.length),
    }));

  const topCompanies = Array.from(companyBuckets.entries())
    .sort((a, b) => (b[1].usd > a[1].usd ? 1 : b[1].usd < a[1].usd ? -1 : b[1].count - a[1].count))
    .slice(0, 8)
    .map(([label, item]) => ({
      label,
      invoiceCount: item.count,
      settledUsdMicroUnits: item.usd.toString(),
      settledIdrxUnits: item.idrx.toString(),
    }));

  const dailySettledUsd: DailySeriesPoint[] = dailyBuckets.map((date) => ({
    date,
    value: Number((dailyUsdMap.get(date) ?? 0n) / 1_000_000n),
  }));

  return {
    domain: "business",
    range,
    generatedAt: now.toISOString(),
    summary: {
      settledUsdMicroUnits: settledUsdMicro.toString(),
      settledIdrxUnits: settledIdrx.toString(),
      pendingUsdMicroUnits: pendingUsdMicro.toString(),
      pendingIdrxUnits: pendingIdrx.toString(),
      estimatedFeeUsdMicroUnits: feeUsdMicro.toString(),
      estimatedFeeIdrxUnits: feeIdrx.toString(),
      directZeroFeeCount,
      routedFeeBearingCount,
      totalInvoices: rangedInvoices.length,
      completedInvoices: completedInvoicesCount,
      invoiceCompletionRatePct: roundPct(
        completedInvoicesCount,
        rangedInvoices.length
      ),
      avgSettledUsdMicroUnits: avgSettledUsdMicro.toString(),
      paymentSuccessRatePct: roundPct(
        completedAttemptCount,
        terminalAttemptCount
      ),
    },
    byChain,
    byToken,
    byInvoiceStatus,
    byPaymentType,
    byMode,
    dailySettledUsd,
    topCompanies,
  };
}

function computeGrowthAggregates(
  snapshot: RawAnalyticsSnapshot,
  range: InternalTimeRange,
  now: Date
): GrowthMetricsPayload {
  const startDate = resolveRangeStartDate(range, now);
  const rangedUsers = snapshot.users.filter((u) => inRange(u.createdAt, startDate));
  const totalUsers = snapshot.users.length;
  const onboardedAll = snapshot.users.filter((u) => u.onboardingCompleted).length;

  const userActionCounts = new Map<string, number>();
  const bumpAction = (userId: string | null | undefined) => {
    if (!userId) return;
    userActionCounts.set(userId, (userActionCounts.get(userId) ?? 0) + 1);
  };

  for (const inv of snapshot.invoices) bumpAction(inv.creatorId);
  for (const opp of snapshot.opportunities) {
    if (opp.origin === "NATIVE") bumpAction(opp.creatorId);
  }
  for (const sub of snapshot.submissions) bumpAction(sub.talentId);
  for (const prop of snapshot.proposals) bumpAction(prop.talentId);

  const invoiceMap = new Map(snapshot.invoices.map((i) => [i.id, i]));
  const milestoneMap = new Map(snapshot.milestones.map((m) => [m.id, m]));
  const settledUsers = new Set<string>();
  for (const pa of snapshot.paymentAttempts) {
    if (pa.status !== "COMPLETED") continue;
    const ms = milestoneMap.get(pa.milestoneId);
    const inv = ms ? invoiceMap.get(ms.invoiceId) : undefined;
    if (inv) settledUsers.add(inv.creatorId);
  }

  const activatedAll = snapshot.users.filter(
    (u) => (userActionCounts.get(u.id) ?? 0) >= 1
  ).length;
  const repeatAll = snapshot.users.filter(
    (u) => (userActionCounts.get(u.id) ?? 0) >= 2
  ).length;
  const settledAll = snapshot.users.filter((u) => settledUsers.has(u.id)).length;

  const talentCount = snapshot.users.filter((u) => u.defaultMode === "TALENT").length;
  const companyCount = snapshot.users.filter((u) => u.defaultMode === "COMPANY").length;
  const telegramConnected = snapshot.users.filter((u) => Boolean(u.telegramChatId)).length;

  const activeAgentKeys = snapshot.agentApiKeys.filter((k) => !k.revokedAt);
  const sevenDaysAgo = now.getTime() - 7 * 86_400_000;
  const recentlyUsedAgentKeys = activeAgentKeys.filter(
    (k) => k.lastUsedAt && k.lastUsedAt.getTime() >= sevenDaysAgo
  );

  const funnelRaw = [
    { step: "Registered accounts", count: totalUsers },
    { step: "Onboarding completed", count: onboardedAll },
    { step: "First workflow action", count: activatedAll },
    { step: "Settled on-chain", count: settledAll },
  ];

  const funnel = funnelRaw.map((entry, idx) => {
    const prevCount = idx === 0 ? entry.count : funnelRaw[idx - 1]!.count;
    return {
      step: entry.step,
      count: entry.count,
      conversionFromPrevPct:
        idx === 0 ? 100 : roundPct(entry.count, prevCount),
      conversionFromTopPct: roundPct(entry.count, totalUsers),
    };
  });

  const nativeBounties = snapshot.opportunities.filter(
    (o) => o.origin === "NATIVE" && o.jobType === "BOUNTY"
  ).length;
  const nativeContracts = snapshot.opportunities.filter(
    (o) => o.origin === "NATIVE" && o.jobType === "CONTRACT"
  ).length;
  const winnersSelected = snapshot.submissions.filter(
    (s) => s.status === "WINNER_SELECTED" || s.status === "PAID"
  ).length;
  const submissionsPaid = snapshot.submissions.filter(
    (s) => s.status === "PAID"
  ).length;
  const proposalsHired = snapshot.proposals.filter(
    (p) => p.status === "HIRED"
  ).length;

  const cohortMap = new Map<
    string,
    { signups: number; onboarded: number; activated: number }
  >();
  for (const user of snapshot.users) {
    const wk = toIsoWeekKey(user.createdAt);
    const entry = cohortMap.get(wk) ?? { signups: 0, onboarded: 0, activated: 0 };
    entry.signups += 1;
    if (user.onboardingCompleted) entry.onboarded += 1;
    if ((userActionCounts.get(user.id) ?? 0) >= 1) entry.activated += 1;
    cohortMap.set(wk, entry);
  }

  const weeklyCohorts = Array.from(cohortMap.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, 8)
    .reverse()
    .map(([week, item]) => ({
      week,
      signups: item.signups,
      onboarded: item.onboarded,
      activated: item.activated,
      activationPct: roundPct(item.activated, item.signups),
    }));

  const dailyBuckets = buildDailyBucketDates(range, now);
  const dailyMap = new Map<string, number>(dailyBuckets.map((d) => [d, 0]));
  for (const user of rangedUsers) {
    const day = toDayKey(user.createdAt);
    if (dailyMap.has(day)) {
      dailyMap.set(day, (dailyMap.get(day) ?? 0) + 1);
    }
  }

  return {
    domain: "growth",
    range,
    generatedAt: now.toISOString(),
    summary: {
      totalUsers,
      newUsersInRange: rangedUsers.length,
      onboardingCompletionRatePct: roundPct(onboardedAll, totalUsers),
      activationRatePct: roundPct(activatedAll, totalUsers),
      repeatActorRatePct: roundPct(repeatAll, activatedAll),
      talentCount,
      companyCount,
      telegramAdoptionRatePct: roundPct(telegramConnected, totalUsers),
      activeAgentKeysCount: activeAgentKeys.length,
      recentlyUsedAgentKeysCount: recentlyUsedAgentKeys.length,
    },
    funnel,
    liquidity: {
      nativeBounties,
      totalSubmissions: snapshot.submissions.length,
      winnersSelected,
      submissionsPaid,
      bountyPaidRatePct: roundPct(submissionsPaid, snapshot.submissions.length),
      nativeContracts,
      totalProposals: snapshot.proposals.length,
      proposalsHired,
      contractHireRatePct: roundPct(proposalsHired, snapshot.proposals.length),
    },
    weeklyCohorts,
    dailySignups: dailyBuckets.map((date) => ({
      date,
      value: dailyMap.get(date) ?? 0,
    })),
  };
}

/**
 * Strictly PII-free marketing analytics: no emails, no wallets, no user rows.
 */
function computeMarketingAggregates(
  snapshot: RawAnalyticsSnapshot,
  range: InternalTimeRange,
  now: Date
): MarketingMetricsPayload {
  const startDate = resolveRangeStartDate(range, now);
  const rangedUsers = snapshot.users.filter((u) => inRange(u.createdAt, startDate));
  const totalSignups = snapshot.users.length;
  const onboarded = snapshot.users.filter((u) => u.onboardingCompleted).length;
  const talentCount = snapshot.users.filter((u) => u.defaultMode === "TALENT").length;
  const companyCount = snapshot.users.filter((u) => u.defaultMode === "COMPANY").length;
  const telegramCount = snapshot.users.filter((u) => Boolean(u.telegramChatId)).length;

  const activeOpps = snapshot.opportunities.filter((o) => o.status === "ACTIVE");
  const nativeActive = activeOpps.filter((o) => o.origin === "NATIVE").length;
  const externalActive = activeOpps.filter((o) => o.origin === "EXTERNAL").length;

  const dailyBuckets = buildDailyBucketDates(range, now);
  const dailyMap = new Map<string, number>(dailyBuckets.map((d) => [d, 0]));
  for (const user of rangedUsers) {
    const day = toDayKey(user.createdAt);
    if (dailyMap.has(day)) {
      dailyMap.set(day, (dailyMap.get(day) ?? 0) + 1);
    }
  }

  const sourceMap = new Map<
    string,
    { origin: Opportunity["origin"]; total: number; active: number; lastScraped: Date | null }
  >();
  const categoryMap = new Map<string, number>();
  const jobTypeMap = new Map<string, number>();
  const tagMap = new Map<string, number>();

  for (const opp of snapshot.opportunities) {
    const key = `${opp.origin}:${opp.sourceName}`;
    const existing = sourceMap.get(key) ?? {
      origin: opp.origin,
      total: 0,
      active: 0,
      lastScraped: null,
    };
    existing.total += 1;
    if (opp.status === "ACTIVE") existing.active += 1;
    if (!existing.lastScraped || opp.scrapedAt > existing.lastScraped) {
      existing.lastScraped = opp.scrapedAt;
    }
    sourceMap.set(key, existing);

    if (opp.status === "ACTIVE") {
      categoryMap.set(opp.category, (categoryMap.get(opp.category) ?? 0) + 1);
      jobTypeMap.set(opp.jobType, (jobTypeMap.get(opp.jobType) ?? 0) + 1);
      for (const rawTag of opp.tags ?? []) {
        const tag = rawTag.trim().toLowerCase();
        if (!tag) continue;
        tagMap.set(tag, (tagMap.get(tag) ?? 0) + 1);
      }
    }
  }

  const sources = Array.from(sourceMap.entries())
    .sort((a, b) => b[1].active - a[1].active)
    .map(([compound, item]) => ({
      sourceName: compound.split(":").slice(1).join(":"),
      origin: item.origin,
      totalCount: item.total,
      activeCount: item.active,
      lastScrapedAt: item.lastScraped ? item.lastScraped.toISOString() : null,
    }));

  const byCategory: BreakdownItem[] = Array.from(categoryMap.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([key, count]) => ({
      key,
      label: key === "TECH" ? "Technical" : "Non-technical",
      count,
      sharePct: roundPct(count, activeOpps.length),
    }));

  const byJobType: BreakdownItem[] = Array.from(jobTypeMap.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([key, count]) => ({
      key,
      label: key.charAt(0) + key.slice(1).toLowerCase(),
      count,
      sharePct: roundPct(count, activeOpps.length),
    }));

  const totalTagMentions = Array.from(tagMap.values()).reduce(
    (sum, val) => sum + val,
    0
  );
  const topTags = Array.from(tagMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([tag, count]) => ({
      tag,
      count,
      sharePct: roundPct(count, totalTagMentions),
    }));

  return {
    domain: "marketing",
    range,
    generatedAt: now.toISOString(),
    piiRedacted: true,
    summary: {
      totalSignups,
      newSignupsInRange: rangedUsers.length,
      onboardingCompletionRatePct: roundPct(onboarded, totalSignups),
      talentSharePct: roundPct(talentCount, totalSignups),
      companySharePct: roundPct(companyCount, totalSignups),
      telegramOptInRatePct: roundPct(telegramCount, totalSignups),
      totalActiveOpportunities: activeOpps.length,
      nativeActiveOpportunities: nativeActive,
      externalActiveOpportunities: externalActive,
    },
    dailySignups: dailyBuckets.map((date) => ({
      date,
      value: dailyMap.get(date) ?? 0,
    })),
    sources,
    byCategory,
    byJobType,
    topTags,
  };
}

function computeOperationsAggregates(
  snapshot: RawAnalyticsSnapshot,
  options: MetricsQueryOptions
): OperationsMetricsPayload {
  const now = options.now ?? new Date();
  const startDate = resolveRangeStartDate(options.range, now);
  const invoiceMap = new Map(snapshot.invoices.map((i) => [i.id, i]));
  const milestoneMap = new Map(snapshot.milestones.map((m) => [m.id, m]));

  const rangedAttempts = snapshot.paymentAttempts.filter((pa) =>
    inRange(pa.createdAt, startDate)
  );
  const completedCount = rangedAttempts.filter((p) => p.status === "COMPLETED").length;
  const bridgingCount = rangedAttempts.filter((p) => p.status === "BRIDGING").length;
  const submittedCount = rangedAttempts.filter((p) => p.status === "SUBMITTED").length;
  const failedCount = rangedAttempts.filter((p) => p.status === "FAILED").length;
  const refundedCount = rangedAttempts.filter((p) => p.status === "REFUNDED").length;
  const terminal = completedCount + failedCount + refundedCount;

  const activeAgentKeys = snapshot.agentApiKeys.filter((k) => !k.revokedAt).length;
  const revokedAgentKeys = snapshot.agentApiKeys.filter((k) => Boolean(k.revokedAt)).length;
  const telegramConnectedUsers = snapshot.users.filter((u) =>
    Boolean(u.telegramChatId)
  ).length;
  const unverifiedNativeOpportunities = snapshot.opportunities.filter(
    (o) => o.origin === "NATIVE" && o.status === "ACTIVE" && !o.fundsVerified
  ).length;

  const search = options.search?.trim().toLowerCase() ?? "";
  const statusFilter = options.statusFilter?.trim().toUpperCase() ?? "";
  const originFilter = options.originFilter?.trim().toUpperCase() ?? "";

  const recentPayments = [...rangedAttempts]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, 40)
    .map((pa) => {
      const ms = milestoneMap.get(pa.milestoneId);
      const inv = ms ? invoiceMap.get(ms.invoiceId) : undefined;
      return {
        id: pa.id,
        invoiceSlug: inv?.slug ?? null,
        invoiceTitle: inv?.title ?? null,
        senderAddress: pa.senderAddress,
        sourceChainId: pa.sourceChainId,
        sourceChainName:
          getChainConfig(pa.sourceChainId)?.shortName ?? `Chain ${pa.sourceChainId}`,
        targetChainId: inv?.targetChainId ?? null,
        targetChainName: inv
          ? (getChainConfig(inv.targetChainId)?.shortName ??
            `Chain ${inv.targetChainId}`)
          : null,
        targetTokenSymbol: inv?.targetTokenSymbol ?? null,
        amountDisplayUnits: ms?.amountUnits ?? pa.sourceAmountUnits,
        amountDecimals: inv?.targetTokenDecimals ?? 6,
        platformFeeBps: pa.platformFeeBps,
        lifiTool: pa.lifiTool,
        sourceTxHash: pa.sourceTxHash,
        destTxHash: pa.destTxHash,
        status: pa.status,
        failureReason: pa.failureReason,
        createdAt: pa.createdAt.toISOString(),
      };
    });

  const filteredOpps = [...snapshot.opportunities]
    .filter((o) => {
      if (statusFilter && statusFilter !== "ALL" && o.status !== statusFilter) {
        return false;
      }
      if (originFilter && originFilter !== "ALL" && o.origin !== originFilter) {
        return false;
      }
      if (search) {
        const hay =
          `${o.title} ${o.companyName} ${o.sourceName} ${o.id}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    })
    .sort((a, b) => b.scrapedAt.getTime() - a.scrapedAt.getTime())
    .slice(0, 50)
    .map((o) => ({
      id: o.id,
      title: o.title,
      companyName: o.companyName,
      origin: o.origin,
      sourceName: o.sourceName,
      category: o.category,
      jobType: o.jobType,
      status: o.status,
      fundsVerified: o.fundsVerified,
      budgetUnits: o.budgetUnits,
      budgetTokenSymbol: o.budgetTokenSymbol,
      budgetDecimals: o.budgetDecimals,
      createdAt: o.scrapedAt.toISOString(),
    }));

  const filteredUsers = [...snapshot.users]
    .filter((u) => {
      if (!search) return true;
      const hay =
        `${u.displayName ?? ""} ${u.email ?? ""} ${u.walletAddress} ${u.id}`.toLowerCase();
      return hay.includes(search);
    })
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, 50)
    .map((u) => ({
      id: u.id,
      displayName: u.displayName,
      email: u.email,
      walletAddress: u.walletAddress,
      defaultMode: u.defaultMode,
      onboardingCompleted: u.onboardingCompleted,
      telegramConnected: Boolean(u.telegramChatId),
      createdAt: u.createdAt.toISOString(),
    }));

  return {
    domain: "operations",
    range: options.range,
    generatedAt: now.toISOString(),
    health: {
      totalPaymentAttempts: rangedAttempts.length,
      completedCount,
      bridgingCount,
      submittedCount,
      failedCount,
      refundedCount,
      successRatePct: roundPct(completedCount, terminal),
      activeAgentKeys,
      revokedAgentKeys,
      telegramConnectedUsers,
      unverifiedNativeOpportunities,
    },
    recentPayments,
    opportunities: filteredOpps,
    users: filteredUsers,
  };
}

function computeOverviewAggregates(
  snapshot: RawAnalyticsSnapshot,
  range: InternalTimeRange,
  now: Date
): OverviewMetricsPayload {
  const business = computeBusinessAggregates(snapshot, range, now);
  const growth = computeGrowthAggregates(snapshot, range, now);
  const startDate = resolveRangeStartDate(range, now);

  const rangedAttempts = snapshot.paymentAttempts.filter((pa) =>
    inRange(pa.createdAt, startDate)
  );
  const completedPayments = rangedAttempts.filter(
    (pa) => pa.status === "COMPLETED"
  );
  const failedPayments = rangedAttempts.filter((pa) => pa.status === "FAILED");
  const stuckBridging = snapshot.paymentAttempts.filter(
    (pa) =>
      (pa.status === "BRIDGING" || pa.status === "SUBMITTED") &&
      now.getTime() - pa.updatedAt.getTime() > 30 * 60 * 1000
  );
  const unverifiedNative = snapshot.opportunities.filter(
    (o) => o.origin === "NATIVE" && o.status === "ACTIVE" && !o.fundsVerified
  );

  const alerts: Array<{
    severity: "error" | "pending" | "neutral";
    title: string;
    detail: string;
    count: number;
  }> = [];

  if (stuckBridging.length > 0) {
    alerts.push({
      severity: "error",
      title: "Stuck settlement attempts",
      detail: "Payment attempts remaining in SUBMITTED or BRIDGING for > 30m.",
      count: stuckBridging.length,
    });
  }
  if (failedPayments.length > 0) {
    alerts.push({
      severity: "pending",
      title: "Failed payment attempts in range",
      detail: "Inspect Operations tab for route errors or slippage failures.",
      count: failedPayments.length,
    });
  }
  if (unverifiedNative.length > 0) {
    alerts.push({
      severity: "neutral",
      title: "Unverified native listings",
      detail: "Active native opportunities without on-chain proof-of-funds.",
      count: unverifiedNative.length,
    });
  }

  const dailyBuckets = buildDailyBucketDates(range, now);
  const paymentDayMap = new Map<string, number>(dailyBuckets.map((d) => [d, 0]));
  for (const pa of completedPayments) {
    const day = toDayKey(pa.createdAt);
    if (paymentDayMap.has(day)) {
      paymentDayMap.set(day, (paymentDayMap.get(day) ?? 0) + 1);
    }
  }

  const activeOpportunities = snapshot.opportunities.filter(
    (o) => o.status === "ACTIVE"
  ).length;
  const nativeOpportunities = snapshot.opportunities.filter(
    (o) => o.origin === "NATIVE"
  ).length;

  return {
    domain: "overview",
    range,
    generatedAt: now.toISOString(),
    kpis: {
      gmvUsdMicroUnits: business.summary.settledUsdMicroUnits,
      gmvIdrxUnits: business.summary.settledIdrxUnits,
      feeRevenueUsdMicroUnits: business.summary.estimatedFeeUsdMicroUnits,
      feeRevenueIdrxUnits: business.summary.estimatedFeeIdrxUnits,
      totalUsers: growth.summary.totalUsers,
      newUsersInRange: growth.summary.newUsersInRange,
      onboardingRatePct: growth.summary.onboardingCompletionRatePct,
      paymentSuccessRatePct: business.summary.paymentSuccessRatePct,
      completedPaymentsInRange: completedPayments.length,
      activeOpportunities,
      nativeOpportunities,
      activeAgentKeys: growth.summary.activeAgentKeysCount,
      telegramConnectedUsers: snapshot.users.filter((u) =>
        Boolean(u.telegramChatId)
      ).length,
      activeInternalMembers: snapshot.activeInternalMembersCount,
    },
    alerts,
    dailySignups: growth.dailySignups,
    dailyCompletedPayments: dailyBuckets.map((date) => ({
      date,
      value: paymentDayMap.get(date) ?? 0,
    })),
    recentAudit: snapshot.recentAuditLogs.slice(0, 8).map((entry) => ({
      id: entry.id,
      actorEmail: entry.actorEmail,
      actorRole: entry.actorRole,
      action: entry.action,
      summary: entry.summary,
      createdAt: entry.createdAt.toISOString(),
    })),
  };
}

/**
 * Pure domain computation entry point (used by API handlers and unit tests).
 */
export function computeDomainMetricsFromSnapshot(
  domain: InternalMetricsDomain,
  snapshot: RawAnalyticsSnapshot,
  options: MetricsQueryOptions
): InternalMetricsPayload {
  const now = options.now ?? new Date();
  switch (domain) {
    case "overview":
      return computeOverviewAggregates(snapshot, options.range, now);
    case "operations":
      return computeOperationsAggregates(snapshot, { ...options, now });
    case "business":
      return computeBusinessAggregates(snapshot, options.range, now);
    case "growth":
      return computeGrowthAggregates(snapshot, options.range, now);
    case "marketing":
      return computeMarketingAggregates(snapshot, options.range, now);
  }
}

/**
 * Loads only the tables required for the requested domain inside a role-scoped
 * `withRlsContext` transaction (`hira_app` NOBYPASSRLS).
 */
export async function loadScopedDomainMetrics(
  principal: InternalPrincipal,
  domain: InternalMetricsDomain,
  options: MetricsQueryOptions
): Promise<InternalMetricsPayload> {
  return withRlsContext(buildInternalRlsContext(principal), async (db) => {
    if (domain === "marketing") {
      const [allUsers, allOpps] = await Promise.all([
        db.select().from(users),
        db.select().from(opportunities),
      ]);
      return computeDomainMetricsFromSnapshot(
        "marketing",
        {
          users: allUsers,
          opportunities: allOpps,
          invoices: [],
          milestones: [],
          paymentAttempts: [],
          submissions: [],
          proposals: [],
          agentApiKeys: [],
          activeInternalMembersCount: 0,
          recentAuditLogs: [],
        },
        options
      );
    }

    if (domain === "business") {
      const [allUsers, allInvoices, allMilestones, allAttempts] =
        await Promise.all([
          db.select().from(users),
          db.select().from(invoices),
          db.select().from(milestones),
          db.select().from(paymentAttempts),
        ]);
      return computeDomainMetricsFromSnapshot(
        "business",
        {
          users: allUsers,
          opportunities: [],
          invoices: allInvoices,
          milestones: allMilestones,
          paymentAttempts: allAttempts,
          submissions: [],
          proposals: [],
          agentApiKeys: [],
          activeInternalMembersCount: 0,
          recentAuditLogs: [],
        },
        options
      );
    }

    if (domain === "growth") {
      const [
        allUsers,
        allOpps,
        allInvoices,
        allMilestones,
        allAttempts,
        allSubmissions,
        allProposals,
        allAgentKeys,
      ] = await Promise.all([
        db.select().from(users),
        db.select().from(opportunities),
        db.select().from(invoices),
        db.select().from(milestones),
        db.select().from(paymentAttempts),
        db.select().from(submissions),
        db.select().from(proposals),
        db.select().from(agentApiKeys),
      ]);
      return computeDomainMetricsFromSnapshot(
        "growth",
        {
          users: allUsers,
          opportunities: allOpps,
          invoices: allInvoices,
          milestones: allMilestones,
          paymentAttempts: allAttempts,
          submissions: allSubmissions,
          proposals: allProposals,
          agentApiKeys: allAgentKeys,
          activeInternalMembersCount: 0,
          recentAuditLogs: [],
        },
        options
      );
    }

    if (domain === "operations") {
      const [
        allUsers,
        allOpps,
        allInvoices,
        allMilestones,
        allAttempts,
        allAgentKeys,
      ] = await Promise.all([
        db.select().from(users),
        db.select().from(opportunities),
        db.select().from(invoices),
        db.select().from(milestones),
        db.select().from(paymentAttempts),
        db.select().from(agentApiKeys),
      ]);
      return computeDomainMetricsFromSnapshot(
        "operations",
        {
          users: allUsers,
          opportunities: allOpps,
          invoices: allInvoices,
          milestones: allMilestones,
          paymentAttempts: allAttempts,
          submissions: [],
          proposals: [],
          agentApiKeys: allAgentKeys,
          activeInternalMembersCount: 0,
          recentAuditLogs: [],
        },
        options
      );
    }

    // Overview (OWNER only)
    const [
      allUsers,
      allOpps,
      allInvoices,
      allMilestones,
      allAttempts,
      allSubmissions,
      allProposals,
      allAgentKeys,
      allMembers,
      recentAudit,
    ] = await Promise.all([
      db.select().from(users),
      db.select().from(opportunities),
      db.select().from(invoices),
      db.select().from(milestones),
      db.select().from(paymentAttempts),
      db.select().from(submissions),
      db.select().from(proposals),
      db.select().from(agentApiKeys),
      db.select().from(internalMembers),
      db
        .select()
        .from(internalAuditLogs)
        .orderBy(desc(internalAuditLogs.createdAt))
        .limit(10),
    ]);

    const activeInternalMembersCount = allMembers.filter(
      (m) => m.status === "ACTIVE"
    ).length;

    return computeDomainMetricsFromSnapshot(
      "overview",
      {
        users: allUsers,
        opportunities: allOpps,
        invoices: allInvoices,
        milestones: allMilestones,
        paymentAttempts: allAttempts,
        submissions: allSubmissions,
        proposals: allProposals,
        agentApiKeys: allAgentKeys,
        activeInternalMembersCount,
        recentAuditLogs: recentAudit,
      },
      options
    );
  });
}
