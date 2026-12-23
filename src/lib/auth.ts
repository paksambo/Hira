import { PrivyClient, type User as PrivyUser } from "@privy-io/node";
import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { getDb } from "@/db";
import { users, type User } from "@/db/schema";

export class AuthError extends Error {
  readonly status: number;

  constructor(message: string, status = 401) {
    super(message);
    this.name = "AuthError";
    this.status = status;
  }
}

let cachedPrivyClient: PrivyClient | undefined;

function getPrivyClient(): PrivyClient {
  if (cachedPrivyClient) return cachedPrivyClient;

  const appId = process.env.NEXT_PUBLIC_PRIVY_APP_ID;
  const appSecret = process.env.PRIVY_APP_SECRET;
  if (!appId || !appSecret) {
    throw new AuthError("Authentication service is not configured.", 503);
  }

  cachedPrivyClient = new PrivyClient({ appId, appSecret });
  return cachedPrivyClient;
}

function readCookieValue(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const [rawKey, ...rest] = part.trim().split("=");
    if (rawKey === name) {
      return decodeURIComponent(rest.join("="));
    }
  }
  return null;
}

const SAFE_HTTP_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function extractBearerToken(request: Request): string | null {
  const authHeader = request.headers.get("authorization");
  if (authHeader?.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  return null;
}

export function extractAccessToken(request: Request): string | null {
  const bearer = extractBearerToken(request);
  if (bearer) return bearer;
  return readCookieValue(request.headers.get("cookie"), "privy-token");
}

function resolveExpectedRequestHost(request: Request): string {
  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  if (forwardedHost) return forwardedHost.toLowerCase();

  const hostHeader = request.headers.get("host")?.trim();
  if (hostHeader) return hostHeader.toLowerCase();

  return new URL(request.url).host.toLowerCase();
}

/**
 * Blocks cross-origin state-changing requests authenticated solely via the
 * `privy-token` cookie (CSRF defense-in-depth).
 */
export function assertSameOriginForCookieMutation(request: Request): void {
  const method = request.method.toUpperCase();
  if (SAFE_HTTP_METHODS.has(method)) return;
  if (extractBearerToken(request)) return;

  const cookieToken = readCookieValue(request.headers.get("cookie"), "privy-token");
  if (!cookieToken) return;

  const secFetchSite = request.headers.get("sec-fetch-site")?.toLowerCase().trim();
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    throw new AuthError("Cross-origin cookie mutation blocked.", 403);
  }

  const expectedHost = resolveExpectedRequestHost(request);
  const originHeader = request.headers.get("origin")?.trim();
  if (originHeader) {
    if (originHeader === "null") {
      throw new AuthError("Cross-origin cookie mutation blocked.", 403);
    }
    try {
      const originHost = new URL(originHeader).host.toLowerCase();
      if (originHost !== expectedHost) {
        throw new AuthError("Cross-origin cookie mutation blocked.", 403);
      }
      return;
    } catch (err) {
      if (err instanceof AuthError) throw err;
      throw new AuthError("Invalid request origin.", 403);
    }
  }

  const refererHeader = request.headers.get("referer")?.trim();
  if (refererHeader) {
    try {
      const refererHost = new URL(refererHeader).host.toLowerCase();
      if (refererHost !== expectedHost) {
        throw new AuthError("Cross-origin cookie mutation blocked.", 403);
      }
      return;
    } catch (err) {
      if (err instanceof AuthError) throw err;
      throw new AuthError("Invalid request referer.", 403);
    }
  }

  throw new AuthError(
    "Origin verification required for cookie-authenticated mutations.",
    403
  );
}

function extractPrimaryEvmWallet(privyUser: PrivyUser): string {
  for (const account of privyUser.linked_accounts) {
    if (
      account.type === "wallet" &&
      "chain_type" in account &&
      account.chain_type === "ethereum" &&
      "address" in account &&
      typeof account.address === "string"
    ) {
      return account.address.toLowerCase();
    }
  }
  return "";
}

function extractPrimaryEmail(privyUser: PrivyUser): string | null {
  for (const account of privyUser.linked_accounts) {
    if (account.type === "email" && "address" in account && typeof account.address === "string") {
      return account.address.toLowerCase();
    }
    if (account.type === "google_oauth" && "email" in account && typeof account.email === "string") {
      return account.email.toLowerCase();
    }
  }
  return null;
}

export async function verifyPrivyRequest(
  request: Request
): Promise<{ privyUserId: string }> {
  assertSameOriginForCookieMutation(request);
  const token = extractAccessToken(request);
  if (!token) {
    throw new AuthError("Missing authentication token.", 401);
  }

  const privy = getPrivyClient();
  try {
    const claims = await privy.utils().auth().verifyAccessToken(token);
    return { privyUserId: claims.user_id };
  } catch {
    throw new AuthError("Invalid or expired authentication token.", 401);
  }
}

export async function getOrCreateAuthenticatedUser(
  request: Request
): Promise<User> {
  const { privyUserId } = await verifyPrivyRequest(request);
  const db = getDb();

  const existing = await db
    .select()
    .from(users)
    .where(eq(users.privyUserId, privyUserId))
    .limit(1);

  if (existing[0]) {
    // Backfill wallet address if an embedded wallet finished provisioning after first call.
    if (!existing[0].walletAddress) {
      const privyUser = await getPrivyClient().users()._get(privyUserId);
      const walletAddress = extractPrimaryEvmWallet(privyUser);
      if (walletAddress) {
        const [updated] = await db
          .update(users)
          .set({ walletAddress })
          .where(eq(users.id, existing[0].id))
          .returning();
        if (updated) return updated;
      }
    }
    return existing[0];
  }

  const privyUser = await getPrivyClient().users()._get(privyUserId);
  const walletAddress = extractPrimaryEvmWallet(privyUser);
  const email = extractPrimaryEmail(privyUser);

  await db
    .insert(users)
    .values({
      id: nanoid(),
      privyUserId,
      walletAddress,
      email,
      defaultMode: "TALENT",
      onboardingCompleted: false,
    })
    .onConflictDoNothing({ target: users.privyUserId });

  const [created] = await db
    .select()
    .from(users)
    .where(eq(users.privyUserId, privyUserId))
    .limit(1);

  if (!created) {
    throw new AuthError("Failed to initialize user account.", 500);
  }

  return created;
}

export function serializePublicUser(user: User) {
  return {
    id: user.id,
    walletAddress: user.walletAddress,
    displayName: user.displayName,
    defaultMode: user.defaultMode,
    onboardingCompleted: user.onboardingCompleted,
    defaultPayoutChainId: user.defaultPayoutChainId,
    defaultPayoutToken: user.defaultPayoutToken,
    email: user.email,
    telegramHandle: user.telegramHandle,
    telegramConnected: Boolean(user.telegramChatId),
    createdAt: user.createdAt,
  };
}
