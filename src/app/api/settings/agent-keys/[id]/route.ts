import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { withRlsContext } from "@/db";
import { agentApiKeys } from "@/db/schema";
import { AuthError, getOrCreateAuthenticatedUser } from "@/lib/auth";
import { checkDistributedRateLimit, rateLimitResponse } from "@/lib/rate-limit";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getOrCreateAuthenticatedUser(request);
    const rate = await checkDistributedRateLimit({
      key: `agent-keys-delete:${user.id}`,
      limit: 20,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      return rateLimitResponse(rate);
    }
    const { id } = await context.params;

    const result = await withRlsContext(
      { userId: user.id, walletAddress: user.walletAddress },
      async (tx) => {
        const [existing] = await tx
          .select({
            id: agentApiKeys.id,
            name: agentApiKeys.name,
            keyPrefix: agentApiKeys.keyPrefix,
            scopes: agentApiKeys.scopes,
            lastUsedAt: agentApiKeys.lastUsedAt,
            revokedAt: agentApiKeys.revokedAt,
            createdAt: agentApiKeys.createdAt,
          })
          .from(agentApiKeys)
          .where(and(eq(agentApiKeys.id, id), eq(agentApiKeys.userId, user.id)))
          .limit(1);

        if (!existing) {
          return { found: false as const };
        }

        if (existing.revokedAt !== null) {
          return { found: true as const, key: existing };
        }

        const [updated] = await tx
          .update(agentApiKeys)
          .set({ revokedAt: new Date() })
          .where(and(eq(agentApiKeys.id, id), eq(agentApiKeys.userId, user.id)))
          .returning({
            id: agentApiKeys.id,
            name: agentApiKeys.name,
            keyPrefix: agentApiKeys.keyPrefix,
            scopes: agentApiKeys.scopes,
            lastUsedAt: agentApiKeys.lastUsedAt,
            revokedAt: agentApiKeys.revokedAt,
            createdAt: agentApiKeys.createdAt,
          });

        return { found: true as const, key: updated ?? existing };
      }
    );

    if (!result.found) {
      return NextResponse.json(
        { error: "Agent API key not found." },
        { status: 404, headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(
      { revoked: true, key: result.key },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status, headers: { "Cache-Control": "no-store" } }
      );
    }
    return NextResponse.json(
      { error: "Unable to revoke agent API key." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
