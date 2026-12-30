import { and, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { nanoid } from "nanoid";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getChainConfig, isSupportedChainId } from "@/config/chains";
import { SUPPORTED_TOKEN_SYMBOLS } from "@/config/tokens";
import { withRlsContext } from "@/db";
import {
  opportunities,
  OPPORTUNITY_CATEGORIES,
  OPPORTUNITY_JOB_TYPES,
  OPPORTUNITY_ORIGINS,
  type OpportunityCategory,
  type OpportunityJobType,
  type OpportunityOrigin,
} from "@/db/schema";
import { getOrCreateAuthenticatedUser } from "@/lib/auth";
import {
  buildActiveOpportunityCondition,
  isOpportunityExpired,
} from "@/lib/opportunity-lifecycle";
import { verifyProofOfFunds } from "@/lib/proof-of-funds";
import { buildJobFingerprint } from "@/lib/scrapers/dedupe";
import {
  checkDistributedRateLimit,
  getClientIp,
  rateLimitResponse,
} from "@/lib/rate-limit";
import {
  EMPTY_REPUTATION,
  getReputationMap,
  handleOpportunityApiError,
  parsePositiveUnits,
  resolveStoredBudgetDecimals,
  resolveTargetToken,
} from "./_lib";

const createOpportunitySchema = z.object({
  title: z.string().trim().min(3, "Title must be at least 3 characters.").max(140),
  companyName: z
    .string()
    .trim()
    .min(2, "Company name must be at least 2 characters.")
    .max(100),
  description: z
    .string()
    .trim()
    .min(10, "Description must be at least 10 characters.")
    .max(8000),
  category: z.enum(OPPORTUNITY_CATEGORIES),
  jobType: z.enum(["BOUNTY", "CONTRACT"]),
  tags: z.array(z.string().trim().min(1).max(40)).max(10).optional().default([]),
  budgetAmount: z.string().trim().optional().nullable(),
  budgetUnits: z.string().trim().optional().nullable(),
  chainId: z
    .number()
    .int()
    .refine((id) => isSupportedChainId(id), "Select a supported network.")
    .optional(),
  tokenSymbol: z.enum(SUPPORTED_TOKEN_SYMBOLS).optional(),
  compensationText: z.string().trim().max(120).optional().nullable(),
  deadlineAt: z.string().trim().optional().nullable(),
  verifyFunds: z.boolean().optional().default(false),
});

export async function GET(request: Request) {
  try {
    const rate = await checkDistributedRateLimit({
      key: `opportunities-get:${getClientIp(request)}`,
      limit: 60,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      return rateLimitResponse(rate);
    }

    const { searchParams } = new URL(request.url);
    const category = searchParams.get("category")?.toUpperCase();
    const jobType = searchParams.get("jobType")?.toUpperCase();
    const origin = searchParams.get("origin")?.toUpperCase();
    const q = searchParams.get("q")?.trim();
    const mine = searchParams.get("mine") === "true";
    const rawLimit = Number.parseInt(searchParams.get("limit") ?? "60", 10);
    const limit = Number.isFinite(rawLimit)
      ? Math.min(Math.max(rawLimit, 1), 100)
      : 60;
    const rawOffset = Number.parseInt(searchParams.get("offset") ?? "0", 10);
    const offset = Number.isFinite(rawOffset) && rawOffset > 0 ? rawOffset : 0;

    const now = new Date();
    const conditions: SQL[] = [];
    let rlsContext: { userId?: string | null; walletAddress?: string | null } = {};

    if (mine) {
      const user = await getOrCreateAuthenticatedUser(request);
      rlsContext = { userId: user.id, walletAddress: user.walletAddress };
      conditions.push(eq(opportunities.creatorId, user.id));
    } else {
      conditions.push(buildActiveOpportunityCondition(now));
    }

    if (
      category &&
      (OPPORTUNITY_CATEGORIES as readonly string[]).includes(category)
    ) {
      conditions.push(eq(opportunities.category, category as OpportunityCategory));
    }

    if (
      jobType &&
      (OPPORTUNITY_JOB_TYPES as readonly string[]).includes(jobType)
    ) {
      conditions.push(eq(opportunities.jobType, jobType as OpportunityJobType));
    }

    if (origin && (OPPORTUNITY_ORIGINS as readonly string[]).includes(origin)) {
      conditions.push(eq(opportunities.origin, origin as OpportunityOrigin));
    }

    if (q) {
      const pattern = `%${q}%`;
      const searchCond = or(
        ilike(opportunities.title, pattern),
        ilike(opportunities.companyName, pattern),
        ilike(opportunities.description, pattern),
        sql`array_to_string(${opportunities.tags}, ' ') ILIKE ${pattern}`
      );
      if (searchCond) conditions.push(searchCond);
    }

    const { pageRows, hasMore, repMap } = await withRlsContext(
      rlsContext,
      async (tx) => {
        const baseQuery = tx
          .select()
          .from(opportunities)
          .where(and(...conditions))
          .orderBy(
            desc(sql`COALESCE(${opportunities.publishedAt}, ${opportunities.scrapedAt})`)
          );

        const rows =
          offset > 0
            ? await baseQuery.limit(limit + 1).offset(offset)
            : await baseQuery.limit(limit + 1);

        const more = rows.length > limit;
        const page = more ? rows.slice(0, limit) : rows;
        const reps = await getReputationMap(
          tx,
          page.filter((r) => r.origin === "NATIVE").map((r) => r.creatorId)
        );
        return { pageRows: page, hasMore: more, repMap: reps };
      }
    );

    let lastSyncedMs = 0;
    const enriched = pageRows.map((row) => {
      const syncedAt = row.scrapedAt ?? row.publishedAt;
      if (syncedAt) {
        const ms = new Date(syncedAt).getTime();
        if (Number.isFinite(ms) && ms > lastSyncedMs) {
          lastSyncedMs = ms;
        }
      }
      return {
        ...row,
        updatedAt: row.scrapedAt,
        budgetDecimals: resolveStoredBudgetDecimals(row),
        reputation:
          row.creatorId && row.origin === "NATIVE"
            ? (repMap.get(row.creatorId) ?? EMPTY_REPUTATION)
            : EMPTY_REPUTATION,
      };
    });

    return NextResponse.json(
      {
        opportunities: enriched,
        hasMore,
        nextOffset: hasMore ? offset + pageRows.length : null,
        feedMeta: {
          lastSyncedAt: lastSyncedMs > 0 ? new Date(lastSyncedMs).toISOString() : null,
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    return handleOpportunityApiError(error, "Unable to load opportunities.");
  }
}

export async function POST(request: Request) {
  try {
    const user = await getOrCreateAuthenticatedUser(request);
    const rate = await checkDistributedRateLimit({
      key: `opportunities-create:${user.id}`,
      limit: 10,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      return rateLimitResponse(rate);
    }

    const hourlyRate = await checkDistributedRateLimit({
      key: `opportunities-create-hourly:${user.id}`,
      limit: 50,
      windowMs: 3_600_000,
    });
    if (!hourlyRate.allowed) {
      return rateLimitResponse(hourlyRate);
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = createOpportunitySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Please review the highlighted fields.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const hasBudgetInput = Boolean(data.budgetAmount || data.budgetUnits);
    if (data.jobType === "BOUNTY" && !hasBudgetInput) {
      return NextResponse.json(
        { error: "Bounty postings require a positive reward amount." },
        { status: 400 }
      );
    }

    let budgetUnits: string | null = null;
    let budgetChainId: number | null = null;
    let budgetTokenSymbol: string | null = null;
    let budgetDecimals: number | null = null;
    let compensationText = data.compensationText || null;
    let fundsVerified = false;
    let fundsVerifiedAt: Date | null = null;
    let proofOfFunds: {
      verified: boolean;
      reason?: string;
      chainId?: number;
      tokenSymbol?: string;
    } | null = null;

    if (hasBudgetInput) {
      const tokenRes = resolveTargetToken({
        chainId: data.chainId ?? user.defaultPayoutChainId ?? 8453,
        tokenSymbol: data.tokenSymbol ?? user.defaultPayoutToken ?? "USDC",
      });
      if (!tokenRes.ok) {
        return NextResponse.json({ error: tokenRes.error }, { status: 400 });
      }

      // Prevent misleading compensationText that advertises a different asset, peg, or amount than budgetUnits.
      if (compensationText) {
        const mentionedTokens = Array.from(
          compensationText.matchAll(/\b(USDC|USDT|DAI|IDRX)\b/gi)
        ).map((m) => m[1]!.toUpperCase());
        const mismatchedToken = mentionedTokens.find(
          (sym) => sym !== tokenRes.token.symbol
        );
        if (mismatchedToken) {
          return NextResponse.json(
            {
              error: `Compensation label (${mismatchedToken}) must match the selected budget asset (${tokenRes.token.symbol}).`,
            },
            { status: 400 }
          );
        }
        if (
          tokenRes.token.peggedCurrency !== "USD" &&
          /\$|USD\b/i.test(compensationText)
        ) {
          return NextResponse.json(
            {
              error: `Compensation label cannot display USD for a ${tokenRes.token.symbol} (${tokenRes.token.peggedCurrency}) budget.`,
            },
            { status: 400 }
          );
        }
        if (
          tokenRes.token.peggedCurrency === "USD" &&
          /\b(IDR|RP)\b/i.test(compensationText)
        ) {
          return NextResponse.json(
            {
              error: `Compensation label cannot display IDR for a ${tokenRes.token.symbol} (${tokenRes.token.peggedCurrency}) budget.`,
            },
            { status: 400 }
          );
        }
      }

      const unitsRes = parsePositiveUnits({
        amount: data.budgetAmount,
        amountUnits: data.budgetUnits,
        decimals: tokenRes.token.decimals,
      });
      if (!unitsRes.ok) {
        return NextResponse.json({ error: unitsRes.error }, { status: 400 });
      }

      if (data.jobType === "BOUNTY" && compensationText) {
        const monetaryMatch = compensationText.match(
          /(?:\$\s*|Rp\.?\s*)?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?(?=\s*(?:USDC|USDT|DAI|IDRX|USD|IDR)\b|$)/i
        );
        if (monetaryMatch) {
          const normalizedNumeric =
            monetaryMatch[1]!.replace(/,/g, "") +
            (monetaryMatch[2] ? `.${monetaryMatch[2]}` : "");
          const labelUnitsRes = parsePositiveUnits({
            amount: normalizedNumeric,
            decimals: tokenRes.token.decimals,
          });
          if (labelUnitsRes.ok && labelUnitsRes.units !== unitsRes.units) {
            return NextResponse.json(
              {
                error:
                  "Compensation label amount must match the configured bounty budget.",
              },
              { status: 400 }
            );
          }
        }
      }

      budgetUnits = unitsRes.units.toString();
      budgetChainId = tokenRes.token.chainId;
      budgetTokenSymbol = tokenRes.token.symbol;
      budgetDecimals = tokenRes.token.decimals;
      if (!compensationText && data.budgetAmount) {
        const chain = getChainConfig(tokenRes.token.chainId);
        compensationText = `${data.budgetAmount} ${tokenRes.token.symbol}${chain ? ` (${chain.shortName})` : ""}`;
      }

      if (data.verifyFunds) {
        const proof = await verifyProofOfFunds({
          walletAddress: user.walletAddress,
          chainId: tokenRes.token.chainId,
          tokenAddress: tokenRes.token.address,
          requiredUnits: unitsRes.units,
        });
        fundsVerified = proof.verified;
        fundsVerifiedAt = proof.verified ? new Date() : null;
        proofOfFunds = {
          verified: proof.verified,
          reason: proof.reason,
          chainId: proof.chainId,
          tokenSymbol: proof.tokenSymbol,
        };
      }
    }

    let deadlineAt: Date | null = null;
    if (data.deadlineAt) {
      const parsedDate = new Date(data.deadlineAt);
      if (Number.isNaN(parsedDate.getTime()) || parsedDate.getTime() <= Date.now()) {
        return NextResponse.json(
          { error: "Deadline must be a valid future date." },
          { status: 400 }
        );
      }
      deadlineAt = parsedDate;
    }

    const now = new Date();
    const incomingFingerprint = buildJobFingerprint({
      companyName: data.companyName,
      title: data.title,
    });
    const { created, repMap, duplicateId } = await withRlsContext(
      { userId: user.id, walletAddress: user.walletAddress },
      async (tx) => {
        if (incomingFingerprint) {
          const existingActive = await tx
            .select({
              id: opportunities.id,
              origin: opportunities.origin,
              status: opportunities.status,
              jobType: opportunities.jobType,
              title: opportunities.title,
              companyName: opportunities.companyName,
              deadlineAt: opportunities.deadlineAt,
              publishedAt: opportunities.publishedAt,
              scrapedAt: opportunities.scrapedAt,
            })
            .from(opportunities)
            .where(
              and(
                eq(opportunities.creatorId, user.id),
                eq(opportunities.origin, "NATIVE"),
                eq(opportunities.status, "ACTIVE"),
                eq(opportunities.jobType, data.jobType)
              )
            );

          const duplicate = existingActive.find(
            (row) =>
              row.origin === "NATIVE" &&
              row.jobType === data.jobType &&
              !isOpportunityExpired(row, now) &&
              buildJobFingerprint({
                companyName: row.companyName,
                title: row.title,
              }) === incomingFingerprint
          );

          if (duplicate) {
            return {
              created: undefined,
              repMap: new Map(),
              duplicateId: duplicate.id,
            };
          }
        }

        const [inserted] = await tx
          .insert(opportunities)
          .values({
            id: nanoid(),
            origin: "NATIVE",
            creatorId: user.id,
            sourceName: "Hira",
            externalId: null,
            sourceUrl: null,
            title: data.title,
            companyName: data.companyName,
            description: data.description,
            category: data.category,
            jobType: data.jobType,
            tags: data.tags,
            compensationText,
            budgetUnits,
            budgetChainId,
            budgetTokenSymbol,
            budgetDecimals,
            fundsVerified,
            fundsVerifiedAt,
            deadlineAt,
            publishedAt: now,
            status: "ACTIVE",
            scrapedAt: now,
          })
          .returning();

        if (!inserted) {
          return { created: undefined, repMap: new Map(), duplicateId: null };
        }

        const reps = await getReputationMap(tx, [user.id]);
        return { created: inserted, repMap: reps, duplicateId: null };
      }
    );

    if (duplicateId) {
      return NextResponse.json(
        {
          error:
            "An active opportunity with the same title and company already exists.",
          existingOpportunityId: duplicateId,
        },
        { status: 409 }
      );
    }

    if (!created) {
      return NextResponse.json(
        { error: "Unable to publish opportunity." },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        opportunity: {
          ...created,
          updatedAt: created.scrapedAt,
          reputation: repMap.get(user.id) ?? EMPTY_REPUTATION,
        },
        fundsVerified,
        fundsVerifiedAt,
        proofOfFunds,
      },
      { status: 201 }
    );
  } catch (error) {
    return handleOpportunityApiError(error, "Unable to create opportunity.");
  }
}
