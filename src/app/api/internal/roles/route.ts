import { NextResponse } from "next/server";
import { desc, eq, or } from "drizzle-orm";
import { nanoid } from "nanoid";
import { z } from "zod";
import { withRlsContext } from "@/db";
import { internalMembers, users } from "@/db/schema";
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

const assignRoleSchema = z
  .object({
    email: z.string().trim().email("Enter a valid email address.").optional(),
    walletAddress: z
      .string()
      .trim()
      .regex(/^0x[a-fA-F0-9]{40}$/, "Enter a valid 0x EVM wallet address.")
      .optional(),
    role: z.string().min(1),
    notes: z.string().trim().max(240).optional(),
  })
  .refine((data) => Boolean(data.email || data.walletAddress), {
    message: "Provide at least an email or a wallet address.",
  });

export async function GET(request: Request) {
  try {
    const rl = await checkDistributedRateLimit({
      key: `internal:roles:get:${getClientIp(request)}`,
      limit: 60,
      windowMs: 60_000,
    });
    if (!rl.allowed) return rateLimitResponse(rl);

    const principal = await requireInternalAccess(request, {
      requiredScope: "action:roles.read",
    });

    const { members, allUsers } = await withRlsContext(
      buildInternalRlsContext(principal),
      async (tx) => {
        const [memberRows, userRows] = await Promise.all([
          tx
            .select()
            .from(internalMembers)
            .orderBy(desc(internalMembers.createdAt)),
          tx
            .select({
              id: users.id,
              displayName: users.displayName,
              email: users.email,
              walletAddress: users.walletAddress,
            })
            .from(users),
        ]);
        return { members: memberRows, allUsers: userRows };
      }
    );

    const userMap = new Map(allUsers.map((u) => [u.id, u]));

    return NextResponse.json(
      {
        manageableRoles: principal.manageableRoles,
        bootstrapOwners: listEnvBootstrapOwners(),
        members: members.map((m) => {
          const linked = m.userId ? userMap.get(m.userId) : undefined;
          const assigner = m.assignedBy ? userMap.get(m.assignedBy) : undefined;
          return {
            id: m.id,
            userId: m.userId,
            displayName: linked?.displayName ?? null,
            email: m.email ?? linked?.email ?? null,
            walletAddress: m.walletAddress ?? linked?.walletAddress ?? null,
            role: m.role,
            status: m.status,
            notes: m.notes,
            assignedByLabel:
              assigner?.email ?? assigner?.displayName ?? m.assignedBy ?? null,
            canManage: canManageTargetRole(principal.role, m.role),
            createdAt: m.createdAt.toISOString(),
            updatedAt: m.updatedAt.toISOString(),
          };
        }),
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
      { error: "Unable to load internal roles." },
      { status: 500, headers: NO_STORE }
    );
  }
}

export async function POST(request: Request) {
  try {
    const rl = await checkDistributedRateLimit({
      key: `internal:roles:post:${getClientIp(request)}`,
      limit: 30,
      windowMs: 60_000,
    });
    if (!rl.allowed) return rateLimitResponse(rl);

    const principal = await requireInternalAccess(request, {
      anyScopes: ["action:roles.manage_all", "action:roles.manage_team"],
    });

    const rawBody: unknown = await request.json().catch(() => null);
    const parsed = assignRoleSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid role assignment." },
        { status: 400, headers: NO_STORE }
      );
    }

    const targetRole = normalizeInternalRoleInput(parsed.data.role);
    if (!targetRole) {
      return NextResponse.json(
        {
          error:
            "Invalid internal role. Allowed: OWNER, ADMIN, MARKETING, BUSINESS, GROWTH.",
        },
        { status: 400, headers: NO_STORE }
      );
    }

    if (!canManageTargetRole(principal.role, targetRole)) {
      return NextResponse.json(
        {
          error: `Role ${principal.role} is not allowed to assign role ${targetRole}.`,
        },
        { status: 403, headers: NO_STORE }
      );
    }

    const email = parsed.data.email?.toLowerCase() ?? null;
    const walletAddress = parsed.data.walletAddress?.toLowerCase() ?? null;
    const notes = parsed.data.notes || null;
    const now = new Date();

    const outcome = await withRlsContext(
      buildInternalRlsContext(principal),
      async (tx) => {
        const userFilters = [];
        if (email) userFilters.push(eq(users.email, email));
        if (walletAddress) {
          userFilters.push(eq(users.walletAddress, walletAddress));
        }

        const matchedUsers =
          userFilters.length > 0
            ? await tx
                .select()
                .from(users)
                .where(or(...userFilters))
                .limit(1)
            : [];
        const matchedUser = matchedUsers[0] ?? null;

        const existingFilters = [];
        if (matchedUser) {
          existingFilters.push(eq(internalMembers.userId, matchedUser.id));
        }
        if (email) existingFilters.push(eq(internalMembers.email, email));
        if (walletAddress) {
          existingFilters.push(eq(internalMembers.walletAddress, walletAddress));
        }

        const existingRows =
          existingFilters.length > 0
            ? await tx
                .select()
                .from(internalMembers)
                .where(or(...existingFilters))
                .limit(1)
            : [];

        const existing = existingRows[0];
        if (existing) {
          if (!canManageTargetRole(principal.role, existing.role)) {
            throw new AuthError(
              `Role ${principal.role} cannot modify an existing ${existing.role} member.`,
              403
            );
          }

          const [updated] = await tx
            .update(internalMembers)
            .set({
              userId: existing.userId ?? matchedUser?.id ?? null,
              email: email ?? existing.email,
              walletAddress: walletAddress ?? existing.walletAddress,
              role: targetRole,
              status: "ACTIVE",
              notes: notes ?? existing.notes,
              assignedBy: principal.user.id,
              updatedAt: now,
            })
            .where(eq(internalMembers.id, existing.id))
            .returning();

          return {
            kind: "updated" as const,
            member: updated,
            existing,
          };
        }

        const newId = nanoid();
        const [created] = await tx
          .insert(internalMembers)
          .values({
            id: newId,
            userId: matchedUser?.id ?? null,
            email: email ?? matchedUser?.email?.toLowerCase() ?? null,
            walletAddress:
              walletAddress ?? matchedUser?.walletAddress?.toLowerCase() ?? null,
            role: targetRole,
            status: "ACTIVE",
            notes,
            assignedBy: principal.user.id,
            createdAt: now,
            updatedAt: now,
          })
          .returning();

        return {
          kind: "created" as const,
          member: created,
          newId,
        };
      }
    );

    if (outcome.kind === "updated") {
      await recordInternalAuditLog({
        principal,
        action: "role.assign",
        targetType: "internal_member",
        targetId: outcome.existing.id,
        summary: `Updated ${email ?? walletAddress ?? outcome.existing.id} to ${targetRole} (ACTIVE)`,
        metadata: {
          previousRole: outcome.existing.role,
          newRole: targetRole,
          previousStatus: outcome.existing.status,
          email,
          walletAddress,
        },
        request,
      });

      return NextResponse.json(
        { member: outcome.member },
        { status: 200, headers: NO_STORE }
      );
    }

    await recordInternalAuditLog({
      principal,
      action: "role.assign",
      targetType: "internal_member",
      targetId: outcome.newId,
      summary: `Assigned ${targetRole} role to ${email ?? walletAddress}`,
      metadata: {
        role: targetRole,
        email,
        walletAddress,
        notes,
      },
      request,
    });

    return NextResponse.json(
      { member: outcome.member },
      { status: 201, headers: NO_STORE }
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status, headers: NO_STORE }
      );
    }
    return NextResponse.json(
      { error: "Unable to assign internal role." },
      { status: 500, headers: NO_STORE }
    );
  }
}
