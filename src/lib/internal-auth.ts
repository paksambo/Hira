import { and, eq, or } from "drizzle-orm";
import { nanoid } from "nanoid";
import { withRlsContext, type RlsContext } from "@/db";
import {
  internalAuditLogs,
  internalMembers,
  type InternalRole,
  type User,
} from "@/db/schema";
import { AuthError, getOrCreateAuthenticatedUser } from "@/lib/auth";
import {
  getRoleDefinition,
  hasAnyInternalScope,
  hasInternalScope,
  type InternalMetricsDomain,
  type InternalScope,
  type InternalTab,
} from "@/lib/internal-rbac";
import { getClientIp } from "@/lib/rate-limit";

export interface BootstrapOwnerEntry {
  readonly kind: "email" | "wallet" | "privy_id";
  readonly identifier: string;
}

export interface InternalPrincipal {
  readonly user: User;
  readonly role: InternalRole;
  readonly scopes: readonly InternalScope[];
  readonly allowedDomains: readonly InternalMetricsDomain[];
  readonly allowedTabs: readonly InternalTab[];
  readonly manageableRoles: readonly InternalRole[];
  readonly defaultTab: InternalTab;
  readonly source: "env_bootstrap" | "database";
  readonly memberId: string | null;
}

export function buildInternalRlsContext(
  principal: InternalPrincipal
): RlsContext {
  return {
    userId: principal.user.id,
    walletAddress: principal.user.walletAddress,
    email: principal.user.email,
    accessMode: "internal_monitoring",
    internalRole: principal.role,
  };
}

function parseCsvEnv(raw: string | undefined, lowercase = true): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
    .map((item) => (lowercase ? item.toLowerCase() : item));
}

export function listEnvBootstrapOwners(): BootstrapOwnerEntry[] {
  const emails = parseCsvEnv(process.env.INTERNAL_OWNER_EMAILS, true);
  const wallets = parseCsvEnv(process.env.INTERNAL_OWNER_WALLETS, true);
  const privyIds = parseCsvEnv(process.env.INTERNAL_OWNER_PRIVY_IDS, false);

  return [
    ...emails.map((identifier) => ({ kind: "email" as const, identifier })),
    ...wallets.map((identifier) => ({ kind: "wallet" as const, identifier })),
    ...privyIds.map((identifier) => ({ kind: "privy_id" as const, identifier })),
  ];
}

export function isEnvBootstrapOwner(
  user: Pick<User, "email" | "walletAddress" | "privyUserId">
): boolean {
  const emails = new Set(parseCsvEnv(process.env.INTERNAL_OWNER_EMAILS, true));
  const wallets = new Set(parseCsvEnv(process.env.INTERNAL_OWNER_WALLETS, true));
  const privyIds = new Set(
    parseCsvEnv(process.env.INTERNAL_OWNER_PRIVY_IDS, false)
  );

  if (user.email && emails.has(user.email.trim().toLowerCase())) {
    return true;
  }
  if (user.walletAddress && wallets.has(user.walletAddress.trim().toLowerCase())) {
    return true;
  }
  if (user.privyUserId && privyIds.has(user.privyUserId.trim())) {
    return true;
  }
  return false;
}

function buildPrincipal(
  user: User,
  role: InternalRole,
  source: "env_bootstrap" | "database",
  memberId: string | null
): InternalPrincipal {
  const def = getRoleDefinition(role);
  return {
    user,
    role,
    scopes: def.scopes,
    allowedDomains: def.allowedDomains,
    allowedTabs: def.allowedTabs,
    manageableRoles: def.manageableRoles,
    defaultTab: def.defaultTab,
    source,
    memberId,
  };
}

/**
 * Resolves the authenticated user's internal role from env bootstrap owners
 * first, then active rows in `internal_members` scoped via `withRlsContext`.
 * Automatically binds `userId` on first access when pre-assigned by email or wallet.
 */
export async function resolveInternalAccess(
  user: User
): Promise<InternalPrincipal | null> {
  if (isEnvBootstrapOwner(user)) {
    return buildPrincipal(user, "OWNER", "env_bootstrap", null);
  }

  const normalizedEmail = user.email?.trim().toLowerCase() || null;
  const normalizedWallet = user.walletAddress?.trim().toLowerCase() || null;

  const matched = await withRlsContext(
    {
      userId: user.id,
      walletAddress: normalizedWallet,
      email: normalizedEmail,
      accessMode: "standard",
    },
    async (tx) => {
      const matchConditions = [eq(internalMembers.userId, user.id)];
      if (normalizedEmail) {
        matchConditions.push(eq(internalMembers.email, normalizedEmail));
      }
      if (normalizedWallet) {
        matchConditions.push(eq(internalMembers.walletAddress, normalizedWallet));
      }

      const rows = await tx
        .select()
        .from(internalMembers)
        .where(and(eq(internalMembers.status, "ACTIVE"), or(...matchConditions)))
        .limit(5);

      if (rows.length === 0) return [];

      const roleRank: Record<InternalRole, number> = {
        OWNER: 5,
        ADMIN: 4,
        BUSINESS: 3,
        GROWTH: 2,
        MARKETING: 1,
      };

      rows.sort((a, b) => {
        const aDirect = a.userId === user.id ? 1 : 0;
        const bDirect = b.userId === user.id ? 1 : 0;
        if (bDirect !== aDirect) return bDirect - aDirect;
        return roleRank[b.role] - roleRank[a.role];
      });

      const primary = rows[0]!;
      if (!primary.userId) {
        try {
          await tx
            .update(internalMembers)
            .set({
              userId: user.id,
              email: primary.email ?? normalizedEmail,
              walletAddress: primary.walletAddress ?? normalizedWallet,
              updatedAt: new Date(),
            })
            .where(eq(internalMembers.id, primary.id));
        } catch {
          // Ignore unique conflict if another row already bound this userId.
        }
      }

      return [primary];
    }
  );

  const primary = matched[0];
  if (!primary) return null;

  return buildPrincipal(user, primary.role, "database", primary.id);
}

export interface RequireInternalOptions {
  readonly requiredScope?: InternalScope;
  readonly anyScopes?: readonly InternalScope[];
}

export async function requireInternalAccess(
  request: Request,
  options: RequireInternalOptions = {}
): Promise<InternalPrincipal> {
  const user = await getOrCreateAuthenticatedUser(request);
  const principal = await resolveInternalAccess(user);

  if (!principal) {
    throw new AuthError(
      "Internal monitoring access is restricted to authorized team roles.",
      403
    );
  }

  if (
    options.requiredScope &&
    !hasInternalScope(principal.role, options.requiredScope)
  ) {
    throw new AuthError(
      `Your role (${principal.role}) does not have permission for this scope.`,
      403
    );
  }

  if (
    options.anyScopes &&
    options.anyScopes.length > 0 &&
    !hasAnyInternalScope(principal.role, options.anyScopes)
  ) {
    throw new AuthError(
      `Your role (${principal.role}) does not have permission for this action.`,
      403
    );
  }

  return principal;
}

export interface AuditLogInput {
  readonly principal: InternalPrincipal;
  readonly action: string;
  readonly targetType: string;
  readonly targetId?: string | null;
  readonly summary: string;
  readonly metadata?: Record<string, unknown>;
  readonly request?: Request;
}

export async function recordInternalAuditLog(
  input: AuditLogInput
): Promise<void> {
  const ipAddress = input.request ? getClientIp(input.request) : null;

  await withRlsContext(buildInternalRlsContext(input.principal), async (tx) => {
    await tx.insert(internalAuditLogs).values({
      id: nanoid(),
      actorUserId: input.principal.user.id,
      actorEmail:
        input.principal.user.email ??
        input.principal.user.walletAddress ??
        input.principal.user.id,
      actorRole: input.principal.role,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId ?? null,
      summary: input.summary,
      metadataJson: input.metadata ? JSON.stringify(input.metadata) : null,
      ipAddress,
    });
  });
}

export function serializeInternalPrincipal(principal: InternalPrincipal) {
  const def = getRoleDefinition(principal.role);
  return {
    userId: principal.user.id,
    displayName: principal.user.displayName,
    email: principal.user.email,
    walletAddress: principal.user.walletAddress,
    role: principal.role,
    roleLabel: def.label,
    roleDescription: def.shortDescription,
    source: principal.source,
    defaultTab: principal.defaultTab,
    scopes: principal.scopes,
    allowedDomains: principal.allowedDomains,
    allowedTabs: principal.allowedTabs,
    manageableRoles: principal.manageableRoles,
  };
}
