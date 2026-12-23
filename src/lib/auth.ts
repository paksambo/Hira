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

const WALLET_SYNC_TTL_MS = 30_000;
const MAX_WALLET_SYNC_CACHE_ENTRIES = 5_000;
const walletSyncTimestamps = new Map<string, number>();

export interface AuthUserOptions {
  readonly forceWalletSync?: boolean;
}

function pruneWalletSyncCache(now: number): void {
  if (walletSyncTimestamps.size < MAX_WALLET_SYNC_CACHE_ENTRIES) return;
  for (const [key, syncedAt] of walletSyncTimestamps) {
    if (now - syncedAt >= WALLET_SYNC_TTL_MS) {
      walletSyncTimestamps.delete(key);
    }
  }
  while (walletSyncTimestamps.size >= MAX_WALLET_SYNC_CACHE_ENTRIES) {
    const oldestKey = walletSyncTimestamps.keys().next().value;
    if (!oldestKey) break;
    walletSyncTimestamps.delete(oldestKey);
  }
}

export function resetWalletSyncCacheForTests(): void {
  walletSyncTimestamps.clear();
}

export function extractPrimaryEvmWallet(privyUser: PrivyUser): string {
  const candidates: Array<{
    address: string;
    verifiedAt: number;
    index: number;
  }> = [];

  for (let i = 0; i < privyUser.linked_accounts.length; i += 1) {
    const account = privyUser.linked_accounts[i]!;
    if (
      account.type === "wallet" &&
      "chain_type" in account &&
      account.chain_type === "ethereum" &&
      "address" in account &&
      typeof account.address === "string"
    ) {
      const normalized = account.address.trim().toLowerCase();
      if (!normalized) continue;

      const latest =
        "latest_verified_at" in account &&
        typeof account.latest_verified_at === "number"
          ? account.latest_verified_at
          : null;
      const verified =
        "verified_at" in account && typeof account.verified_at === "number"
          ? account.verified_at
          : null;
      const first =
        "first_verified_at" in account &&
        typeof account.first_verified_at === "number"
          ? account.first_verified_at
          : null;

      candidates.push({
        address: normalized,
        verifiedAt: latest ?? verified ?? first ?? 0,
        index: i,
      });
    }
  }

  if (candidates.length === 0) return "";

  candidates.sort((a, b) => {
    if (b.verifiedAt !== a.verifiedAt) {
      return b.verifiedAt - a.verifiedAt;
    }
    return a.index - b.index;
  });

  return candidates[0]!.address;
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
  request: Request,
  options: AuthUserOptions = {}
): Promise<User> {
  const { privyUserId } = await verifyPrivyRequest(request);
  const db = getDb();

  const existing = await db
    .select()
    .from(users)
    .where(eq(users.privyUserId, privyUserId))
    .limit(1);

  if (existing[0]) {
    const now = Date.now();
    const isMutation = !SAFE_HTTP_METHODS.has(request.method.toUpperCase());
    const lastSyncedAt = walletSyncTimestamps.get(privyUserId);
    const cacheExpired =
      lastSyncedAt === undefined || now - lastSyncedAt >= WALLET_SYNC_TTL_MS;
    const shouldSyncWallet =
      Boolean(options.forceWalletSync) ||
      isMutation ||
      !existing[0].walletAddress ||
      cacheExpired;

    if (shouldSyncWallet) {
      let privyUser: PrivyUser;
      try {
        privyUser = await getPrivyClient().users()._get(privyUserId);
      } catch (err) {
        const status =
          typeof err === "object" &&
          err !== null &&
          "status" in err &&
          typeof (err as { status?: unknown }).status === "number"
            ? (err as { status: number }).status
            : undefined;

        if (status === 401 || status === 403 || status === 404) {
          throw new AuthError("Authenticated user profile is no longer valid.", 401);
        }
        if (isMutation || options.forceWalletSync) {
          throw new AuthError(
            "Unable to synchronize linked wallet state with authentication provider.",
            503
          );
        }
        // For background read-only GET syncs, fall back to stored profile and retry on next request.
        console.warn(
          "[auth] Privy wallet sync failed on read request; using cached profile:",
          err instanceof Error ? err.message : "unknown error"
        );
        return existing[0];
      }

      const latestWallet = extractPrimaryEvmWallet(privyUser);
      const currentWallet = existing[0].walletAddress.trim().toLowerCase();

      pruneWalletSyncCache(now);
      walletSyncTimestamps.set(privyUserId, now);

      if (latestWallet !== currentWallet) {
        const [updated] = await db
          .update(users)
          .set({ walletAddress: latestWallet })
          .where(eq(users.id, existing[0].id))
          .returning();
        if (updated) return updated;
        return { ...existing[0], walletAddress: latestWallet };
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

  const now = Date.now();
  pruneWalletSyncCache(now);
  walletSyncTimestamps.set(privyUserId, now);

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
