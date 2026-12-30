import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { withRlsContext } from "@/db";
import { internalMembers } from "@/db/schema";
import { AuthError } from "@/lib/auth";
import {
  buildInternalRlsContext,
  listEnvBootstrapOwners,
  recordInternalAuditLog,
  requireInternalAccess,
} from "@/lib/internal-auth";
import {
  canManageTargetRole,
  normalizeInternalRoleInput,
} from "@/lib/internal-rbac";
import {
  checkDistributedRateLimit,
  getClientIp,
  rateLimitResponse,
} from "@/lib/rate-limit";

const NO_STORE = { "Cache-Control": "no-store" };

const updateMemberSchema = z
  .object({
    role: z.string().min(1).optional(),
    status: z.enum(["ACTIVE", "REVOKED"]).optional(),
    notes: z.string().trim().max(240).nullable().optional(),
  })
  .refine(
    (data) =>
      data.role !== undefined ||
      data.status !== undefined ||
      data.notes !== undefined,
    { message: "Provide at least one field to update." }
  );

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const rl = await checkDistributedRateLimit({
      key: `internal:roles:patch:${getClientIp(request)}`,
      limit: 30,
      windowMs: 60_000,
    });
    if (!rl.allowed) return rateLimitResponse(rl);

    const principal = await requireInternalAccess(request, {
      anyScopes: ["action:roles.manage_all", "action:roles.manage_team"],
    });

    const { id } = await context.params;
    const rawBody: unknown = await request.json().catch(() => null);
    const parsed = updateMemberSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid update payload." },
        { status: 400, headers: NO_STORE }
      );
    }

    const result = await withRlsContext(
      buildInternalRlsContext(principal),
      async (tx) => {
        const existingRows = await tx
          .select()
          .from(internalMembers)
          .where(eq(internalMembers.id, id))
          .limit(1);
        const existing = existingRows[0];

        if (!existing) {
          throw new AuthError("Internal member not found.", 404);
        }

        if (!canManageTargetRole(principal.role, existing.role)) {
          throw new AuthError(
            `Role ${principal.role} cannot modify a ${existing.role} member.`,
            403
          );
        }

        const nextRole = parsed.data.role
          ? normalizeInternalRoleInput(parsed.data.role)
          : existing.role;
        if (!nextRole) {
          throw new AuthError("Invalid target role.", 400);
        }

        if (!canManageTargetRole(principal.role, nextRole)) {
          throw new AuthError(
            `Role ${principal.role} cannot assign role ${nextRole}.`,
            403
          );
        }

        const nextStatus = parsed.data.status ?? existing.status;

        const losingOwnerPrivilege =
          existing.role === "OWNER" &&
          existing.status === "ACTIVE" &&
          (nextRole !== "OWNER" || nextStatus !== "ACTIVE");

        if (losingOwnerPrivilege && listEnvBootstrapOwners().length === 0) {
          const activeDbOwners = await tx
            .select({ id: internalMembers.id })
            .from(internalMembers)
            .where(
              and(
                eq(internalMembers.role, "OWNER"),
                eq(internalMembers.status, "ACTIVE")
              )
            );
          if (activeDbOwners.length <= 1) {
            throw new AuthError(
              "Cannot revoke or demote the last active Owner. Assign another Owner first.",
              409
            );
          }
        }

        const [updated] = await tx
          .update(internalMembers)
          .set({
            role: nextRole,
            status: nextStatus,
            notes:
              parsed.data.notes !== undefined
                ? parsed.data.notes
                : existing.notes,
            updatedAt: new Date(),
          })
          .where(eq(internalMembers.id, id))
          .returning();

        return { existing, updated, nextRole, nextStatus };
      }
    );

    const action =
      result.nextStatus === "REVOKED" && result.existing.status !== "REVOKED"
        ? "role.revoke"
        : "role.update";

    await recordInternalAuditLog({
      principal,
      action,
      targetType: "internal_member",
      targetId: id,
      summary: `${action === "role.revoke" ? "Revoked" : "Updated"} ${result.existing.email ?? result.existing.walletAddress ?? id}: ${result.existing.role}/${result.existing.status} -> ${result.nextRole}/${result.nextStatus}`,
      metadata: {
        previousRole: result.existing.role,
        newRole: result.nextRole,
        previousStatus: result.existing.status,
        newStatus: result.nextStatus,
      },
      request,
    });

    return NextResponse.json({ member: result.updated }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status, headers: NO_STORE }
      );
    }
    return NextResponse.json(
      { error: "Unable to update internal member." },
      { status: 500, headers: NO_STORE }
    );
  }
}
