import { NextResponse } from "next/server";

export interface RateLimitResult {
  readonly allowed: boolean;
  readonly limit: number;
  readonly remaining: number;
  readonly resetAt: number;
  readonly retryAfterSeconds: number;
}

export interface RateLimitParams {
  readonly key: string;
  readonly limit: number;
  readonly windowMs: number;
  readonly now?: number;
}

interface BucketEntry {
  count: number;
  resetAt: number;
}

const MAX_BUCKET_ENTRIES = 10_000;
const DISTRIBUTED_TIMEOUT_MS = 1_500;
const buckets = new Map<string, BucketEntry>();

const IPV4_REGEX =
  /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
const IPV6_GROUP_REGEX = /^[0-9a-f]{1,4}$/i;

function isValidIpv6(address: string): boolean {
  if (!address.includes(":") || address.length < 2 || address.length > 45) {
    return false;
  }
  const doubleColonParts = address.split("::");
  if (doubleColonParts.length > 2) return false;

  const leftGroups = doubleColonParts[0]
    ? doubleColonParts[0].split(":")
    : [];
  const rightGroups =
    doubleColonParts.length === 2 && doubleColonParts[1]
      ? doubleColonParts[1].split(":")
      : [];

  if (
    !leftGroups.every((g) => IPV6_GROUP_REGEX.test(g)) ||
    !rightGroups.every((g) => IPV6_GROUP_REGEX.test(g))
  ) {
    return false;
  }

  const totalGroups = leftGroups.length + rightGroups.length;
  if (doubleColonParts.length === 1) {
    return totalGroups === 8;
  }
  return totalGroups < 8;
}

const FIXED_WINDOW_LUA = [
  'local current = redis.call("INCR", KEYS[1])',
  "if current == 1 then",
  '  redis.call("PEXPIRE", KEYS[1], ARGV[1])',
  "end",
  'local ttl = redis.call("PTTL", KEYS[1])',
  "if ttl < 0 then",
  '  redis.call("PEXPIRE", KEYS[1], ARGV[1])',
  "  ttl = tonumber(ARGV[1])",
  "end",
  "return {current, ttl}",
].join("\n");

function pruneExpiredBuckets(now: number): void {
  if (buckets.size < MAX_BUCKET_ENTRIES) return;
  for (const [key, entry] of buckets) {
    if (entry.resetAt <= now) {
      buckets.delete(key);
    }
  }
  // Evict oldest keys if map is still at capacity under high-cardinality burst.
  while (buckets.size >= MAX_BUCKET_ENTRIES) {
    const oldestKey = buckets.keys().next().value;
    if (!oldestKey) break;
    buckets.delete(oldestKey);
  }
}

function normalizeIpCandidate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let value = raw.trim();
  if (!value || value.length > 64) return null;

  // Strip surrounding quotes if present (e.g. Forwarded-style tokens).
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1).trim();
  }

  // Handle bracketed IPv6 with optional port: [2001:db8::1]:443
  if (value.startsWith("[")) {
    const endBracket = value.indexOf("]");
    if (endBracket > 1) {
      value = value.slice(1, endBracket);
    }
  } else if (value.includes(".") && value.includes(":")) {
    // Strip IPv4-mapped IPv6 prefix (::ffff:1.2.3.4) or IPv4:port (1.2.3.4:5678).
    const lower = value.toLowerCase();
    if (lower.startsWith("::ffff:")) {
      value = lower.slice(7);
    } else if (value.indexOf(":") === value.lastIndexOf(":")) {
      value = value.slice(0, value.indexOf(":"));
    }
  }

  const normalized = value.toLowerCase();
  if (IPV4_REGEX.test(normalized)) {
    return normalized;
  }
  if (isValidIpv6(normalized)) {
    return normalized;
  }
  return null;
}

function resolveTrustedProxyHops(): number {
  const raw = process.env.TRUSTED_PROXY_HOPS?.trim();
  if (!raw) return 1;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return 1;
  return Math.min(parsed, 10);
}

/**
 * Extracts a spoof-resistant normalized client IP address.
 *
 * Priority:
 * 1. Platform-overwritten edge headers (`x-vercel-forwarded-for`, `cf-connecting-ip`, `x-real-ip`)
 * 2. Rightmost trusted proxy hop in `x-forwarded-for` (prevents leftmost header spoofing)
 */
export function getClientIp(request: Request): string {
  const vercelForwarded = request.headers.get("x-vercel-forwarded-for");
  if (vercelForwarded) {
    const entries = vercelForwarded
      .split(",")
      .map((part) => normalizeIpCandidate(part))
      .filter((ip): ip is string => Boolean(ip));
    if (entries.length > 0) {
      return entries[entries.length - 1]!;
    }
  }

  const cfIp = normalizeIpCandidate(request.headers.get("cf-connecting-ip"));
  if (cfIp) return cfIp;

  const realIp = normalizeIpCandidate(request.headers.get("x-real-ip"));
  if (realIp) return realIp;

  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const entries = forwarded
      .split(",")
      .map((part) => normalizeIpCandidate(part))
      .filter((ip): ip is string => Boolean(ip));
    if (entries.length > 0) {
      const hops = resolveTrustedProxyHops();
      const index = Math.max(0, entries.length - hops);
      return entries[index]!;
    }
  }

  return "unknown";
}

function resolveDistributedStoreConfig(): {
  url: string;
  token: string;
} | null {
  const url = (
    process.env.UPSTASH_REDIS_REST_URL ??
    process.env.KV_REST_API_URL ??
    ""
  )
    .trim()
    .replace(/\/+$/, "");
  const token = (
    process.env.UPSTASH_REDIS_REST_TOKEN ??
    process.env.KV_REST_API_TOKEN ??
    ""
  ).trim();

  if (!url || !token) return null;
  return { url, token };
}

export function isDistributedRateLimitConfigured(): boolean {
  return resolveDistributedStoreConfig() !== null;
}

/**
 * Enforces an in-memory fixed-window rate limit per bucket key.
 */
export function checkRateLimit(params: RateLimitParams): RateLimitResult {
  const now = params.now ?? Date.now();
  const existing = buckets.get(params.key);

  if (!existing || existing.resetAt <= now) {
    pruneExpiredBuckets(now);
    const resetAt = now + params.windowMs;
    buckets.set(params.key, { count: 1, resetAt });
    return {
      allowed: true,
      limit: params.limit,
      remaining: Math.max(params.limit - 1, 0),
      resetAt,
      retryAfterSeconds: Math.ceil(params.windowMs / 1000),
    };
  }

  existing.count += 1;
  const remaining = Math.max(params.limit - existing.count, 0);
  const retryAfterSeconds = Math.max(
    Math.ceil((existing.resetAt - now) / 1000),
    1
  );

  return {
    allowed: existing.count <= params.limit,
    limit: params.limit,
    remaining,
    resetAt: existing.resetAt,
    retryAfterSeconds,
  };
}

/**
 * Enforces a distributed fixed-window rate limit via Upstash Redis / Vercel KV REST API
 * when configured (`UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` or `KV_REST_API_*`),
 * falling back to the local in-memory bucket when unconfigured or on transient store errors
 * (unless `RATE_LIMIT_FAIL_CLOSED=true`).
 */
export async function checkDistributedRateLimit(
  params: RateLimitParams
): Promise<RateLimitResult> {
  const config = resolveDistributedStoreConfig();
  if (!config) {
    return checkRateLimit(params);
  }

  const now = params.now ?? Date.now();
  const redisKey = `hira:rl:${params.key}`;

  try {
    const response = await fetch(config.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        "EVAL",
        FIXED_WINDOW_LUA,
        "1",
        redisKey,
        String(params.windowMs),
      ]),
      cache: "no-store",
      signal: AbortSignal.timeout(DISTRIBUTED_TIMEOUT_MS),
    });

    if (!response.ok) {
      throw new Error(`Distributed rate-limit HTTP ${response.status}`);
    }

    const payload = (await response.json()) as {
      result?: unknown;
      error?: string;
    };
    if (payload.error) {
      throw new Error(`Distributed rate-limit error: ${payload.error}`);
    }

    if (!Array.isArray(payload.result) || payload.result.length < 2) {
      throw new Error("Malformed distributed rate-limit response");
    }

    const count = Number(payload.result[0]);
    const ttlMs = Number(payload.result[1]);
    if (!Number.isFinite(count) || !Number.isFinite(ttlMs) || count < 1) {
      throw new Error("Invalid numeric distributed rate-limit result");
    }

    const effectiveTtlMs = Math.max(ttlMs, 1);
    const resetAt = now + effectiveTtlMs;
    const remaining = Math.max(params.limit - count, 0);
    const retryAfterSeconds = Math.max(Math.ceil(effectiveTtlMs / 1000), 1);

    return {
      allowed: count <= params.limit,
      limit: params.limit,
      remaining,
      resetAt,
      retryAfterSeconds,
    };
  } catch (err) {
    console.warn(
      "[rate-limit] Distributed store unavailable; falling back:",
      err instanceof Error ? err.message : "unknown error"
    );

    if (process.env.RATE_LIMIT_FAIL_CLOSED?.trim().toLowerCase() === "true") {
      const retryAfterSeconds = Math.max(
        Math.ceil(params.windowMs / 1000),
        1
      );
      return {
        allowed: false,
        limit: params.limit,
        remaining: 0,
        resetAt: now + params.windowMs,
        retryAfterSeconds,
      };
    }

    return checkRateLimit(params);
  }
}

/**
 * Builds a standard HTTP 429 response with rate-limit headers.
 */
export function rateLimitResponse(
  result: RateLimitResult,
  message = "Too many requests. Please wait a moment and try again."
): NextResponse {
  return NextResponse.json(
    {
      error: message,
      code: "RATE_LIMITED",
      retryAfterSeconds: result.retryAfterSeconds,
    },
    {
      status: 429,
      headers: {
        "Cache-Control": "no-store",
        "Retry-After": String(result.retryAfterSeconds),
        "X-RateLimit-Limit": String(result.limit),
        "X-RateLimit-Remaining": String(result.remaining),
        "X-RateLimit-Reset": String(Math.ceil(result.resetAt / 1000)),
      },
    }
  );
}

/**
 * Clears all rate-limit buckets (intended for automated tests).
 */
export function resetRateLimiterForTests(): void {
  buckets.clear();
}
