import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import nextConfig from "../next.config";
import { middleware } from "@/middleware";
import { assertSameOriginForCookieMutation } from "@/lib/auth";
import { verifyProofOfFunds } from "@/lib/proof-of-funds";
import {
  checkDistributedRateLimit,
  checkRateLimit,
  getClientIp,
  isDistributedRateLimitConfigured,
  rateLimitResponse,
  resetRateLimiterForTests,
} from "@/lib/rate-limit";
import { checkSanctions } from "@/lib/sanctions";
import { verifySafeUrl } from "@/lib/url-safety";

const CLEAN_ADDR = "0x1111111111111111111111111111111111111111";
const SANCTIONED_ADDR = "0x2222222222222222222222222222222222222222";
const BASE_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";

describe("sanctions screening (T-07)", () => {
  it("allows clean addresses and deduplicates checks", async () => {
    const reader = vi.fn(async () => false);
    const result = await checkSanctions(
      [CLEAN_ADDR.toLowerCase(), CLEAN_ADDR],
      { readIsSanctioned: reader }
    );

    expect(result.allowed).toBe(true);
    expect(result.sanctionedAddresses).toEqual([]);
    expect(reader).toHaveBeenCalledTimes(1);
  });

  it("blocks sanctioned sender or recipient addresses", async () => {
    const result = await checkSanctions([CLEAN_ADDR, SANCTIONED_ADDR], {
      readIsSanctioned: async (addr) =>
        addr.toLowerCase() === SANCTIONED_ADDR.toLowerCase(),
    });

    expect(result.allowed).toBe(false);
    expect(result.reason).toBe("SANCTIONED_ADDRESS");
    expect(result.sanctionedAddresses).toEqual([SANCTIONED_ADDR]);
  });

  it("rejects invalid addresses and fails closed when oracle is unavailable", async () => {
    const invalid = await checkSanctions("not-an-address");
    expect(invalid.allowed).toBe(false);
    expect(invalid.reason).toBe("INVALID_ADDRESS");

    const outage = await checkSanctions(CLEAN_ADDR, {
      readIsSanctioned: async () => {
        throw new Error("RPC timeout");
      },
    });
    expect(outage.allowed).toBe(false);
    expect(outage.reason).toBe("ORACLE_UNAVAILABLE");
  });
});

describe("read-only proof-of-funds (T-07)", () => {
  it("verifies sufficient whitelisted stablecoin balance", async () => {
    const result = await verifyProofOfFunds({
      walletAddress: CLEAN_ADDR,
      chainId: 8453,
      tokenAddress: BASE_USDC,
      requiredUnits: "500000000",
      readBalance: async () => 750_000_000n,
    });

    expect(result.verified).toBe(true);
    expect(result.balanceUnits).toBe(750_000_000n);
    expect(result.tokenSymbol).toBe("USDC");
  });

  it("rejects insufficient funds and non-whitelisted tokens or chains", async () => {
    const low = await verifyProofOfFunds({
      walletAddress: CLEAN_ADDR,
      chainId: 8453,
      tokenAddress: BASE_USDC,
      requiredUnits: 500_000_000n,
      readBalance: async () => 499_999_999n,
    });
    expect(low.verified).toBe(false);
    expect(low.reason).toBe("INSUFFICIENT_FUNDS");

    const badToken = await verifyProofOfFunds({
      walletAddress: CLEAN_ADDR,
      chainId: 8453,
      tokenAddress: "0x0000000000000000000000000000000000000001",
      requiredUnits: 100n,
    });
    expect(badToken.verified).toBe(false);
    expect(badToken.reason).toBe("UNSUPPORTED_TOKEN");

    const badChain = await verifyProofOfFunds({
      walletAddress: CLEAN_ADDR,
      chainId: 10,
      tokenAddress: BASE_USDC,
      requiredUnits: 100n,
    });
    expect(badChain.verified).toBe(false);
    expect(badChain.reason).toBe("UNSUPPORTED_CHAIN");
  });
});

describe("URL allowlist & safety scan (T-07)", () => {
  it("blocks non-allowlisted domains and non-HTTPS URLs before scanning", async () => {
    const fetcher = vi.fn();
    const evilDomain = await verifySafeUrl("https://evil-dropbox.com/file.zip", {
      fetcher: fetcher as unknown as typeof fetch,
      safeBrowsingApiKey: "sb-key",
    });
    expect(evilDomain.safe).toBe(false);
    expect(evilDomain.reason).toBe("DOMAIN_NOT_ALLOWLISTED");
    expect(fetcher).not.toHaveBeenCalled();

    const httpUrl = await verifySafeUrl("http://github.com/org/repo", {
      fetcher: fetcher as unknown as typeof fetch,
    });
    expect(httpUrl.safe).toBe(false);
    expect(httpUrl.reason).toBe("HTTPS_REQUIRED");
  });

  it("blocks allowlisted URLs flagged by Google Safe Browsing", async () => {
    const fetcher = vi.fn(async () =>
      new Response(
        JSON.stringify({
          matches: [{ threatType: "SOCIAL_ENGINEERING" }],
        }),
        { status: 200 }
      )
    );

    const result = await verifySafeUrl("https://drive.google.com/file/d/phish", {
      fetcher: fetcher as unknown as typeof fetch,
      safeBrowsingApiKey: "sb-key",
    });

    expect(result.safe).toBe(false);
    expect(result.reason).toBe("UNSAFE_URL");
    expect(result.provider).toBe("safe_browsing");
  });

  it("blocks allowlisted URLs flagged by VirusTotal and allows clean ones", async () => {
    const flaggedFetcher = vi.fn(async () =>
      new Response(
        JSON.stringify({
          data: {
            attributes: {
              last_analysis_stats: { malicious: 2, suspicious: 0 },
            },
          },
        }),
        { status: 200 }
      )
    );

    const flagged = await verifySafeUrl("https://github.com/org/malware-release", {
      fetcher: flaggedFetcher as unknown as typeof fetch,
      safeBrowsingApiKey: "",
      virusTotalApiKey: "vt-key",
    });
    expect(flagged.safe).toBe(false);
    expect(flagged.reason).toBe("UNSAFE_URL");
    expect(flagged.provider).toBe("virustotal");

    const cleanFetcher = vi.fn(async () =>
      new Response(
        JSON.stringify({
          data: {
            attributes: {
              last_analysis_stats: {
                malicious: 0,
                suspicious: 0,
                harmless: 55,
                undetected: 12,
              },
            },
          },
        }),
        { status: 200 }
      )
    );

    const clean = await verifySafeUrl("https://www.figma.com/file/123/Hira-UI", {
      fetcher: cleanFetcher as unknown as typeof fetch,
      safeBrowsingApiKey: "",
      virusTotalApiKey: "vt-key",
    });
    expect(clean.safe).toBe(true);
    expect(clean.scanStatus).toBe("VERIFIED");
  });

  it("fails closed if configured scanner returns an error", async () => {
    const errorFetcher = vi.fn(async () => new Response("rate limit", { status: 429 }));
    const res = await verifySafeUrl("https://notion.so/handover", {
      fetcher: errorFetcher as unknown as typeof fetch,
      safeBrowsingApiKey: "sb-key",
    });
    expect(res.safe).toBe(false);
    expect(res.reason).toBe("SAFETY_SCAN_FAILED");
  });

  it("polls VirusTotal analysis on 404, fails closed while pending/flagged, and passes only when verified clean (F-04 / OFF-03)", async () => {
    // Case 1: 404 -> submitted -> analysis still queued -> fail closed (SAFETY_SCAN_PENDING)
    const pendingFetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response("not found", { status: 404 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ data: { type: "analysis", id: "an_pending" } }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: { attributes: { status: "queued" } },
          }),
          { status: 200 }
        )
      );

    const pending = await verifySafeUrl("https://github.com/org/new-release?cb=123", {
      fetcher: pendingFetcher as unknown as typeof fetch,
      safeBrowsingApiKey: "",
      virusTotalApiKey: "vt-key",
      virusTotalPollAttempts: 1,
      virusTotalPollDelayMs: 0,
    });

    expect(pending.safe).toBe(false);
    expect(pending.reason).toBe("SAFETY_SCAN_PENDING");
    expect(pending.scanStatus).toBe("SUBMITTED_FOR_SCAN");
    expect(pendingFetcher).toHaveBeenCalledTimes(3);
    expect(pendingFetcher.mock.calls[1]?.[0]).toBe(
      "https://www.virustotal.com/api/v3/urls"
    );
    expect(pendingFetcher.mock.calls[2]?.[0]).toBe(
      "https://www.virustotal.com/api/v3/analyses/an_pending"
    );

    // Case 2: 404 -> submitted -> analysis completes malicious -> blocked (UNSAFE_URL)
    const maliciousFetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response("not found", { status: 404 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ data: { type: "analysis", id: "an_bad" } }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              attributes: {
                status: "completed",
                stats: { malicious: 1, suspicious: 0, harmless: 40, undetected: 10 },
              },
            },
          }),
          { status: 200 }
        )
      );

    const malicious = await verifySafeUrl("https://github.com/org/phish?v=999", {
      fetcher: maliciousFetcher as unknown as typeof fetch,
      safeBrowsingApiKey: "",
      virusTotalApiKey: "vt-key",
      virusTotalPollAttempts: 2,
      virusTotalPollDelayMs: 0,
    });
    expect(malicious.safe).toBe(false);
    expect(malicious.reason).toBe("UNSAFE_URL");

    // Case 3: 404 -> submitted -> analysis completes clean -> allowed (VERIFIED)
    const cleanFetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response("not found", { status: 404 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ data: { type: "analysis", id: "an_ok" } }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              attributes: {
                status: "completed",
                stats: { malicious: 0, suspicious: 0, harmless: 55, undetected: 12 },
              },
            },
          }),
          { status: 200 }
        )
      );

    const clean = await verifySafeUrl("https://github.com/org/verified-release", {
      fetcher: cleanFetcher as unknown as typeof fetch,
      safeBrowsingApiKey: "",
      virusTotalApiKey: "vt-key",
      virusTotalPollAttempts: 2,
      virusTotalPollDelayMs: 0,
    });
    expect(clean.safe).toBe(true);
    expect(clean.scanStatus).toBe("VERIFIED");

    // Case 4: Submit fails -> SAFETY_SCAN_FAILED
    const failedSubmitFetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response("not found", { status: 404 }))
      .mockResolvedValueOnce(new Response("rate limit", { status: 429 }));

    const failed = await verifySafeUrl("https://github.com/org/new-release", {
      fetcher: failedSubmitFetcher as unknown as typeof fetch,
      safeBrowsingApiKey: "",
      virusTotalApiKey: "vt-key",
      virusTotalPollAttempts: 1,
      virusTotalPollDelayMs: 0,
    });

    expect(failed.safe).toBe(false);
    expect(failed.reason).toBe("SAFETY_SCAN_FAILED");

    // Case 5 (F-04 Bagian 2): 200 OK with all-zero last_analysis_stats (just submitted, scan not finished) -> fail closed
    const zeroStatsFetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            data: {
              attributes: {
                last_analysis_stats: {
                  malicious: 0,
                  suspicious: 0,
                  harmless: 0,
                  undetected: 0,
                },
              },
            },
          }),
          { status: 200 }
        )
    );
    const zeroStats = await verifySafeUrl("https://github.com/org/fresh-url?v=1", {
      fetcher: zeroStatsFetcher as unknown as typeof fetch,
      safeBrowsingApiKey: "",
      virusTotalApiKey: "vt-key",
    });
    expect(zeroStats.safe).toBe(false);
    expect(zeroStats.reason).toBe("SAFETY_SCAN_PENDING");
    expect(zeroStats.scanStatus).toBe("SUBMITTED_FOR_SCAN");
  });

  it("fails closed when scanner keys are missing in required/production mode (OFF-03)", async () => {
    const res = await verifySafeUrl("https://drive.google.com/file/d/abc", {
      safeBrowsingApiKey: "",
      virusTotalApiKey: "",
      requireScanner: true,
    });

    expect(res.safe).toBe(false);
    expect(res.scanStatus).toBe("ALLOWLIST_ONLY");
    expect(res.reason).toBe("SAFETY_SCAN_UNCONFIGURED");
  });

  it("rejects embedded credentials and lookalike subdomains", async () => {
    const creds = await verifySafeUrl("https://user:pass@github.com/org/repo");
    expect(creds.safe).toBe(false);

    const lookalike = await verifySafeUrl("https://github.com.evil.example/repo");
    expect(lookalike.safe).toBe(false);
    expect(lookalike.reason).toBe("DOMAIN_NOT_ALLOWLISTED");
  });
});

describe("CSRF cookie mutation protection & rate limiting (OFF-04 / OUT-02)", () => {
  it("blocks cross-origin and unverified cookie mutations while allowing Bearer and same-origin requests", () => {
    expect(() =>
      assertSameOriginForCookieMutation(
        new Request("https://app.hira.work/api/invoices", {
          method: "POST",
          headers: {
            host: "app.hira.work",
            origin: "https://evil.example",
            cookie: "privy-token=abc",
          },
        })
      )
    ).toThrow(/Cross-origin cookie mutation blocked/);

    expect(() =>
      assertSameOriginForCookieMutation(
        new Request("https://app.hira.work/api/invoices", {
          method: "PATCH",
          headers: {
            host: "app.hira.work",
            origin: "https://app.hira.work",
            "sec-fetch-site": "cross-site",
            cookie: "privy-token=abc",
          },
        })
      )
    ).toThrow(/Cross-origin cookie mutation blocked/);

    expect(() =>
      assertSameOriginForCookieMutation(
        new Request("https://app.hira.work/api/invoices", {
          method: "DELETE",
          headers: {
            host: "app.hira.work",
            cookie: "privy-token=abc",
          },
        })
      )
    ).toThrow(/Origin verification required/);

    expect(() =>
      assertSameOriginForCookieMutation(
        new Request("https://app.hira.work/api/invoices", {
          method: "POST",
          headers: {
            host: "app.hira.work",
            origin: "https://app.hira.work",
            "sec-fetch-site": "same-origin",
            cookie: "privy-token=abc",
          },
        })
      )
    ).not.toThrow();

    expect(() =>
      assertSameOriginForCookieMutation(
        new Request("https://app.hira.work/api/invoices", {
          method: "POST",
          headers: {
            authorization: "Bearer privy_jwt_token",
          },
        })
      )
    ).not.toThrow();
  });

  it("enforces fixed-window rate limits and builds 429 responses", async () => {
    resetRateLimiterForTests();
    const now = 1_700_000_000_000;

    const r1 = checkRateLimit({ key: "test:ip", limit: 2, windowMs: 10_000, now });
    const r2 = checkRateLimit({ key: "test:ip", limit: 2, windowMs: 10_000, now: now + 100 });
    const r3 = checkRateLimit({ key: "test:ip", limit: 2, windowMs: 10_000, now: now + 200 });

    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);

    const res429 = rateLimitResponse(r3);
    expect(res429.status).toBe(429);
    expect(res429.headers.get("Retry-After")).toBe("10");

    const r4 = checkRateLimit({ key: "test:ip", limit: 2, windowMs: 10_000, now: now + 10_001 });
    expect(r4.allowed).toBe(true);
  });

  it("Sec 3 #2: resists X-Forwarded-For spoofing and prefers trusted edge headers", () => {
    const prevHops = process.env.TRUSTED_PROXY_HOPS;
    delete process.env.TRUSTED_PROXY_HOPS;
    try {
      // Prefers x-vercel-forwarded-for over spoofed x-forwarded-for
      const vercelReq = new Request("https://app.hira.work/api/quote", {
        headers: {
          "x-forwarded-for": "10.0.0.1, 198.51.100.7",
          "x-vercel-forwarded-for": "203.0.113.42",
        },
      });
      expect(getClientIp(vercelReq)).toBe("203.0.113.42");

      // Prefers cf-connecting-ip over x-forwarded-for
      const cfReq = new Request("https://app.hira.work/api/quote", {
        headers: {
          "x-forwarded-for": "10.0.0.1",
          "cf-connecting-ip": "198.51.100.99",
        },
      });
      expect(getClientIp(cfReq)).toBe("198.51.100.99");

      // Prefers x-real-ip over x-forwarded-for
      const realIpReq = new Request("https://app.hira.work/api/quote", {
        headers: {
          "x-forwarded-for": "1.1.1.1, 2.2.2.2",
          "x-real-ip": "203.0.113.88",
        },
      });
      expect(getClientIp(realIpReq)).toBe("203.0.113.88");

      // Uses rightmost trusted proxy hop in x-forwarded-for (ignores attacker-spoofed leftmost IP)
      const spoofedXffReq = new Request("https://app.hira.work/api/quote", {
        headers: {
          "x-forwarded-for": "1.2.3.4, 203.0.113.55",
        },
      });
      expect(getClientIp(spoofedXffReq)).toBe("203.0.113.55");

      // Normalizes IPv4-mapped IPv6 and rejects invalid header injection
      const mappedReq = new Request("https://app.hira.work/api/quote", {
        headers: { "x-real-ip": "::ffff:203.0.113.77" },
      });
      expect(getClientIp(mappedReq)).toBe("203.0.113.77");

      const garbageReq = new Request("https://app.hira.work/api/quote", {
        headers: { "x-forwarded-for": "not-an-ip; flushall" },
      });
      expect(getClientIp(garbageReq)).toBe("unknown");

      // Rejects malformed IPv6 colon sequences
      const badIpv6Req = new Request("https://app.hira.work/api/quote", {
        headers: { "x-forwarded-for": ":::::" },
      });
      expect(getClientIp(badIpv6Req)).toBe("unknown");

      // Respects TRUSTED_PROXY_HOPS when behind multiple trusted proxies
      process.env.TRUSTED_PROXY_HOPS = "2";
      const multiHopReq = new Request("https://app.hira.work/api/quote", {
        headers: { "x-forwarded-for": "10.0.0.1, 203.0.113.20, 198.51.100.2" },
      });
      expect(getClientIp(multiHopReq)).toBe("203.0.113.20");
    } finally {
      if (prevHops === undefined) delete process.env.TRUSTED_PROXY_HOPS;
      else process.env.TRUSTED_PROXY_HOPS = prevHops;
    }
  });

  it("Sec 3 #2: uses distributed Redis REST EVAL when configured and handles failover", async () => {
    resetRateLimiterForTests();
    const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
    const prevToken = process.env.UPSTASH_REDIS_REST_TOKEN;
    const prevFailClosed = process.env.RATE_LIMIT_FAIL_CLOSED;
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    try {
      delete process.env.UPSTASH_REDIS_REST_URL;
      delete process.env.UPSTASH_REDIS_REST_TOKEN;
      delete process.env.RATE_LIMIT_FAIL_CLOSED;
      expect(isDistributedRateLimitConfigured()).toBe(false);

      // Configure Upstash Redis REST
      process.env.UPSTASH_REDIS_REST_URL = "https://redis.example.upstash.io";
      process.env.UPSTASH_REDIS_REST_TOKEN = "secret-upstash-token";
      expect(isDistributedRateLimitConfigured()).toBe(true);

      fetchSpy.mockResolvedValueOnce(
        new Response(JSON.stringify({ result: [1, 60_000] }), { status: 200 })
      );
      const allowed = await checkDistributedRateLimit({
        key: "quote:203.0.113.10",
        limit: 2,
        windowMs: 60_000,
      });
      expect(allowed.allowed).toBe(true);
      expect(allowed.remaining).toBe(1);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [calledUrl, calledInit] = fetchSpy.mock.calls[0]!;
      expect(calledUrl).toBe("https://redis.example.upstash.io");
      expect((calledInit?.headers as Record<string, string>)?.Authorization).toBe(
        "Bearer secret-upstash-token"
      );

      // Count exceeds limit -> blocked across serverless instances
      fetchSpy.mockResolvedValueOnce(
        new Response(JSON.stringify({ result: [3, 45_000] }), { status: 200 })
      );
      const denied = await checkDistributedRateLimit({
        key: "quote:203.0.113.10",
        limit: 2,
        windowMs: 60_000,
      });
      expect(denied.allowed).toBe(false);
      expect(denied.remaining).toBe(0);
      expect(denied.retryAfterSeconds).toBe(45);

      // Transient Redis failure falls back to local bucket by default
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      fetchSpy.mockRejectedValueOnce(new Error("redis timeout"));
      const fallback = await checkDistributedRateLimit({
        key: "quote:fallback-ip",
        limit: 2,
        windowMs: 60_000,
      });
      expect(fallback.allowed).toBe(true);

      // With RATE_LIMIT_FAIL_CLOSED=true, transient failure denies
      process.env.RATE_LIMIT_FAIL_CLOSED = "true";
      fetchSpy.mockRejectedValueOnce(new Error("redis timeout"));
      const failClosed = await checkDistributedRateLimit({
        key: "quote:fail-closed-ip",
        limit: 2,
        windowMs: 60_000,
      });
      expect(failClosed.allowed).toBe(false);
      warnSpy.mockRestore();
    } finally {
      fetchSpy.mockRestore();
      if (prevUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
      else process.env.UPSTASH_REDIS_REST_URL = prevUrl;
      if (prevToken === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
      else process.env.UPSTASH_REDIS_REST_TOKEN = prevToken;
      if (prevFailClosed === undefined) delete process.env.RATE_LIMIT_FAIL_CLOSED;
      else process.env.RATE_LIMIT_FAIL_CLOSED = prevFailClosed;
    }
  });

  it("F10 regression: allows Telegram Mini App framing on /tg without X-Frame-Options DENY while protecting other routes", async () => {
    const routes = await nextConfig.headers?.();
    const globalHeaders = routes?.[0]?.headers ?? [];
    // next.config.ts must not force X-Frame-Options: DENY across /:path* (which breaks /tg)
    expect(globalHeaders.some((h) => h.key === "X-Frame-Options")).toBe(false);

    const tgRes = middleware(new NextRequest("https://app.hira.work/tg"));
    expect(tgRes.headers.get("X-Frame-Options")).toBeNull();
    const tgCsp = tgRes.headers.get("Content-Security-Policy") ?? "";
    expect(tgCsp).toContain(
      "frame-ancestors 'self' https://web.telegram.org https://*.telegram.org"
    );

    const dashRes = middleware(new NextRequest("https://app.hira.work/dashboard"));
    expect(dashRes.headers.get("X-Frame-Options")).toBe("DENY");
    const dashCsp = dashRes.headers.get("Content-Security-Policy") ?? "";
    expect(dashCsp).toContain("frame-ancestors 'none'");
  });
});
