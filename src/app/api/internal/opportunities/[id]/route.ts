import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { withRlsContext } from "@/db";
import { opportunities } from "@/db/schema";
import { AuthError } from "@/lib/auth";
import {
  buildInternalRlsContext,
  recordInternalAuditLog,
  requireInternalAccess,
} from "@/lib/internal-auth";
import {
  checkDistributedRateLimit,
  getClientIp,
  rateLimitResponse,
} from "@/lib/rate-limit";

const NO_STORE = { "Cache-Control": "no-store" };

const moderateOpportunitySchema = z.object({
  status: z.enum(["ACTIVE", "CLOSED", "ARCHIVED"]),
  reason: z
    .string()
    .trim()
    .min(3, "Provide a brief moderation reason (min 3 characters).")
    .max(300),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const rl = await checkDistributedRateLimit({
      key: `internal:opportunities:patch:${getClientIp(request)}`,
      limit: 40,
      windowMs: 60_000,
    });
    if (!rl.allowed) return rateLimitResponse(rl);

    const principal = await requireInternalAccess(request, {
      requiredScope: "action:opportunities.moderate",
    });

    const { id } = await context.params;
    const rawBody: unknown = await request.json().catch(() => null);
    const parsed = moderateOpportunitySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid moderation payload." },
        { status: 400, headers: NO_STORE }
      );
    }

    const result = await withRlsContext(
      buildInternalRlsContext(principal),
      async (tx) => {
        const existingRows = await tx
          .select()
          .from(opportunities)
          .where(eq(opportunities.id, id))
          .limit(1);
        const existing = existingRows[0];

        if (!existing) {
          throw new AuthError("Opportunity not found.", 404);
        }

        const [updated] = await tx
          .update(opportunities)
          .set({ status: parsed.data.status })
          .where(eq(opportunities.id, id))
          .returning();

        return { existing, updated };
      }
    );

    await recordInternalAuditLog({
      principal,
      action: "opportunity.moderate",
      targetType: "opportunity",
      targetId: id,
      summary: `Changed "${result.existing.title}" status ${result.existing.status} -> ${parsed.data.status} (${parsed.data.reason})`,
      metadata: {
        previousStatus: result.existing.status,
        newStatus: parsed.data.status,
        reason: parsed.data.reason,
        origin: result.existing.origin,
      },
      request,
    });

    return NextResponse.json(
      { opportunity: result.updated },
      { headers: NO_STORE }
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status, headers: NO_STORE }
      );
    }
    return NextResponse.json(
      { error: "Unable to moderate opportunity." },
      { status: 500, headers: NO_STORE }
    );
  }
}
