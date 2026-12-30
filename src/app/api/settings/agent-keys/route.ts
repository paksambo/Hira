import { and, desc, eq, isNull } from "drizzle-orm";
import { nanoid } from "nanoid";
import { NextResponse } from "next/server";
import { z } from "zod";
import { withRlsContext } from "@/db";
import { agentApiKeys } from "@/db/schema";
import { AGENT_SCOPES, generateAgentApiKey } from "@/lib/agent-auth";
import { AuthError, getOrCreateAuthenticatedUser } from "@/lib/auth";
import { checkDistributedRateLimit, rateLimitResponse } from "@/lib/rate-limit";

const MAX_ACTIVE_AGENT_KEYS = 10;

const createAgentKeySchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Key name must be at least 2 characters.")
    .max(60, "Key name must be 60 characters or fewer."),
  scopes: z
    .array(z.enum(AGENT_SCOPES))
    .min(1, "Select at least one permission scope.")
    .optional(),
});

export async function GET(request: Request) {
  try {
    const user = await getOrCreateAuthenticatedUser(request);
    const keys = await withRlsContext(
      { userId: user.id, walletAddress: user.walletAddress },
      async (tx) =>
        tx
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
          .where(eq(agentApiKeys.userId, user.id))
          .orderBy(desc(agentApiKeys.createdAt))
    );

    return NextResponse.json(
      { keys },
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
      { error: "Unable to load agent API keys." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function POST(request: Request) {
  try {
    const user = await getOrCreateAuthenticatedUser(request);
    const rate = await checkDistributedRateLimit({
      key: `agent-keys-create:${user.id}`,
      limit: 10,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      return rateLimitResponse(rate);
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON payload." },
        { status: 400 }
      );
    }

    const parsed = createAgentKeySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Please provide a valid key name and scope selection.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const scopes = parsed.data.scopes
      ? Array.from(new Set(parsed.data.scopes))
      : [...AGENT_SCOPES];

    const { plainKey, prefix, keyHash } = generateAgentApiKey();

    const result = await withRlsContext(
      { userId: user.id, walletAddress: user.walletAddress },
      async (tx) => {
        const activeKeys = await tx
          .select({ id: agentApiKeys.id })
          .from(agentApiKeys)
          .where(
            and(eq(agentApiKeys.userId, user.id), isNull(agentApiKeys.revokedAt))
          );

        if (activeKeys.length >= MAX_ACTIVE_AGENT_KEYS) {
          return { limitReached: true as const };
        }

        const [created] = await tx
          .insert(agentApiKeys)
          .values({
            id: nanoid(),
            userId: user.id,
            name: parsed.data.name,
            keyPrefix: prefix,
            keyHash,
            scopes,
          })
          .returning({
            id: agentApiKeys.id,
            name: agentApiKeys.name,
            keyPrefix: agentApiKeys.keyPrefix,
            scopes: agentApiKeys.scopes,
            lastUsedAt: agentApiKeys.lastUsedAt,
            revokedAt: agentApiKeys.revokedAt,
            createdAt: agentApiKeys.createdAt,
          });

        return { limitReached: false as const, created };
      }
    );

    if (result.limitReached) {
      return NextResponse.json(
        {
          error: `Maximum of ${MAX_ACTIVE_AGENT_KEYS} active agent API keys reached. Revoke an unused key before creating a new one.`,
        },
        { status: 409, headers: { "Cache-Control": "no-store" } }
      );
    }

    const created = result.created;

    if (!created) {
      return NextResponse.json(
        { error: "Unable to generate agent API key." },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        key: created,
        plainKey,
      },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status, headers: { "Cache-Control": "no-store" } }
      );
    }
    return NextResponse.json(
      { error: "Unable to generate agent API key." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
