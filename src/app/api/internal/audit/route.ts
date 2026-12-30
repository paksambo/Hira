import { NextResponse } from "next/server";
import { and, desc, eq, type SQL } from "drizzle-orm";
import { withRlsContext } from "@/db";
import { internalAuditLogs } from "@/db/schema";
import { AuthError } from "@/lib/auth";
import {
  buildInternalRlsContext,
  requireInternalAccess,
} from "@/lib/internal-auth";
import { normalizeInternalRoleInput } from "@/lib/internal-rbac";
import {
  checkDistributedRateLimit,
  getClientIp,
  rateLimitResponse,
} from "@/lib/rate-limit";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  try {
    const rl = await checkDistributedRateLimit({
      key: `internal:audit:get:${getClientIp(request)}`,
      limit: 60,
      windowMs: 60_000,
    });
    if (!rl.allowed) return rateLimitResponse(rl);

    const principal = await requireInternalAccess(request, {
      requiredScope: "domain:audit",
    });

    const { searchParams } = new URL(request.url);
    const actionFilter = searchParams.get("action")?.trim() || "";
    const roleFilter = normalizeInternalRoleInput(searchParams.get("role"));
    const limitParam = Number(searchParams.get("limit") ?? "100");
    const limit = Number.isFinite(limitParam)
      ? Math.max(1, Math.min(200, Math.floor(limitParam)))
      : 100;

    const conditions: SQL[] = [];
    if (actionFilter && actionFilter !== "ALL") {
      conditions.push(eq(internalAuditLogs.action, actionFilter));
    }
    if (roleFilter) {
      conditions.push(eq(internalAuditLogs.actorRole, roleFilter));
    }

    const rows = await withRlsContext(
      buildInternalRlsContext(principal),
      async (tx) =>
        conditions.length > 0
          ? tx
              .select()
              .from(internalAuditLogs)
              .where(and(...conditions))
              .orderBy(desc(internalAuditLogs.createdAt))
              .limit(limit)
          : tx
              .select()
              .from(internalAuditLogs)
              .orderBy(desc(internalAuditLogs.createdAt))
              .limit(limit)
    );

    return NextResponse.json(
      {
        logs: rows.map((row) => ({
          id: row.id,
          actorUserId: row.actorUserId,
          actorEmail: row.actorEmail,
          actorRole: row.actorRole,
          action: row.action,
          targetType: row.targetType,
          targetId: row.targetId,
          summary: row.summary,
          ipAddress: row.ipAddress,
          createdAt: row.createdAt.toISOString(),
        })),
      },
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
      { error: "Unable to load audit logs." },
      { status: 500, headers: NO_STORE }
    );
  }
}
