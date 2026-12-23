import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import {
  agentApiKeys,
  users,
  type AgentApiKey,
  type User,
} from "@/db/schema";
import { sha256Hex } from "@/lib/crypto";
import { AGENT_SCOPES, type AgentScope } from "@/lib/agent-scopes";

export { AGENT_SCOPES, type AgentScope };

export const AGENT_KEY_PREFIX = "hira_sk_";

export class AgentAuthError extends Error {
  readonly status: number;

  constructor(message: string, status = 401) {
    super(message);
    this.name = "AgentAuthError";
    this.status = status;
  }
}

export interface GeneratedAgentApiKey {
  readonly plainKey: string;
  readonly prefix: string;
  readonly keyHash: string;
}

export function generateAgentApiKey(): GeneratedAgentApiKey {
  const secretPart = randomBytes(24).toString("hex");
  const plainKey = `${AGENT_KEY_PREFIX}${secretPart}`;
  const prefix = plainKey.slice(0, 16);
  const keyHash = sha256Hex(plainKey);
  return { plainKey, prefix, keyHash };
}

export function extractAgentBearerToken(request: Request): string | null {
  const header = request.headers.get("authorization");
  if (!header) return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match?.[1]) return null;
  const token = match[1].trim();
  return token.startsWith(AGENT_KEY_PREFIX) ? token : null;
}

export interface AuthenticatedAgentContext {
  readonly user: User;
  readonly apiKey: AgentApiKey;
}

export async function authenticateAgentRequest(
  request: Request,
  requiredScope?: AgentScope
): Promise<AuthenticatedAgentContext> {
  const token = extractAgentBearerToken(request);
  if (!token) {
    throw new AgentAuthError("Missing or invalid agent API key.", 401);
  }

  const keyHash = sha256Hex(token);
  const db = getDb();

  const [apiKey] = await db
    .select()
    .from(agentApiKeys)
    .where(eq(agentApiKeys.keyHash, keyHash))
    .limit(1);

  if (!apiKey) {
    throw new AgentAuthError("Invalid agent API key.", 401);
  }

  if (apiKey.revokedAt !== null) {
    throw new AgentAuthError("Agent API key has been revoked.", 401);
  }

  if (requiredScope && !apiKey.scopes.includes(requiredScope)) {
    throw new AgentAuthError(
      `API key lacks required scope: ${requiredScope}.`,
      403
    );
  }

  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.id, apiKey.userId))
    .limit(1);

  if (!user) {
    throw new AgentAuthError("Account for agent API key not found.", 401);
  }

  const now = new Date();
  await db
    .update(agentApiKeys)
    .set({ lastUsedAt: now })
    .where(eq(agentApiKeys.id, apiKey.id));

  return {
    user,
    apiKey: {
      ...apiKey,
      lastUsedAt: now,
    },
  };
}
