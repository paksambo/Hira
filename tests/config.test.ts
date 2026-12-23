import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import nextConfig from "../next.config";
import { middleware } from "@/middleware";
import {
  HSTS_HEADER_VALUE,
  buildSecurityHeaders,
  generateCspNonce,
} from "@/lib/security-headers";
import { hasDedicatedRpc } from "@/lib/rpc";
import {
  CHAINS,
  SUPPORTED_CHAIN_IDS,
  getChainConfig,
  getExplorerTxUrl,
  isSupportedChainId,
} from "@/config/chains";
import {
  getTokenByAddress,
  getTokenBySymbol,
  getTokensForChain,
  isWhitelistedToken,
} from "@/config/tokens";
import {
  CLOUD_DOMAIN_ALLOWLIST,
  isAllowlistedCloudUrl,
  validateCloudAllowlistUrl,
} from "@/config/allowlist";

describe("chains whitelist (T-02)", () => {
  it("allows exactly the 5 whitelisted EVM chains", () => {
    expect(SUPPORTED_CHAIN_IDS).toEqual([1, 42161, 56, 8453, 137]);
    for (const id of SUPPORTED_CHAIN_IDS) {
      expect(isSupportedChainId(id)).toBe(true);
      expect(getChainConfig(id)).toBe(CHAINS[id]);
    }
  });

  it("rejects non-whitelisted chains", () => {
    expect(isSupportedChainId(10)).toBe(false); // Optimism
    expect(isSupportedChainId(43114)).toBe(false); // Avalanche
    expect(isSupportedChainId(11155111)).toBe(false); // Sepolia
    expect(getChainConfig(999999)).toBeUndefined();
  });

  it("builds block explorer transaction URLs", () => {
    expect(getExplorerTxUrl(8453, "0xabc")).toBe("https://basescan.org/tx/0xabc");
  });
});

describe("tokens whitelist (T-02)", () => {
  it("resolves official whitelisted stablecoins case-insensitively", () => {
    const baseUsdc = getTokenByAddress(
      8453,
      "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913"
    );
    expect(baseUsdc?.symbol).toBe("USDC");
    expect(baseUsdc?.decimals).toBe(6);

    const baseIdrx = getTokenBySymbol(8453, "idrx");
    expect(baseIdrx?.decimals).toBe(2);
    expect(baseIdrx?.peggedCurrency).toBe("IDR");

    const polygonIdrx = getTokenBySymbol(137, "IDRX");
    expect(polygonIdrx?.decimals).toBe(0);
    expect(polygonIdrx?.peggedCurrency).toBe("IDR");
  });

  it("rejects volatile, spoofed, or wrong-chain tokens", () => {
    // WETH on Ethereum (volatile, not whitelisted)
    expect(
      isWhitelistedToken(1, "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2")
    ).toBe(false);
    // Base USDC address passed under Arbitrum chainId (cross-chain mismatch)
    expect(
      isWhitelistedToken(42161, "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913")
    ).toBe(false);
    // Non-whitelisted chain
    expect(
      isWhitelistedToken(10, "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913")
    ).toBe(false);
    expect(getTokensForChain(10)).toEqual([]);
  });
});

describe("cloud domain allowlist (T-02)", () => {
  it("accepts HTTPS URLs on the 7 allowlisted domains and their subdomains", () => {
    expect(CLOUD_DOMAIN_ALLOWLIST).toHaveLength(7);
    expect(isAllowlistedCloudUrl("https://drive.google.com/file/d/abc/view")).toBe(true);
    expect(isAllowlistedCloudUrl("https://www.dropbox.com/s/xyz/file.zip")).toBe(true);
    expect(isAllowlistedCloudUrl("https://www.figma.com/file/123/Hira")).toBe(true);
    expect(isAllowlistedCloudUrl("https://github.com/org/repo/releases")).toBe(true);
    expect(isAllowlistedCloudUrl("https://gist.github.com/user/123")).toBe(true);
    expect(isAllowlistedCloudUrl("https://www.notion.so/handover-page")).toBe(true);
    expect(isAllowlistedCloudUrl("https://www.loom.com/share/123")).toBe(true);
    expect(isAllowlistedCloudUrl("https://vimeo.com/123456")).toBe(true);
  });

  it("rejects non-allowlisted domains, spoofed lookalikes, HTTP, and dangerous schemes", () => {
    expect(validateCloudAllowlistUrl("http://github.com/org/repo").reason).toBe(
      "HTTPS_REQUIRED"
    );
    expect(validateCloudAllowlistUrl("javascript:alert(1)").reason).toBe(
      "HTTPS_REQUIRED"
    );
    expect(
      validateCloudAllowlistUrl("https://user:pass@github.com/org/repo").reason
    ).toBe("CREDENTIALS_NOT_ALLOWED");
    expect(validateCloudAllowlistUrl("https://evil-github.com/malware").reason).toBe(
      "DOMAIN_NOT_ALLOWLISTED"
    );
    expect(validateCloudAllowlistUrl("https://github.com.evil.io/file").reason).toBe(
      "DOMAIN_NOT_ALLOWLISTED"
    );
    expect(validateCloudAllowlistUrl("https://mega.nz/file/abc").reason).toBe(
      "DOMAIN_NOT_ALLOWLISTED"
    );
    expect(validateCloudAllowlistUrl("https://docs.google.com/document/d/1").reason).toBe(
      "DOMAIN_NOT_ALLOWLISTED"
    );
    expect(validateCloudAllowlistUrl("not a url").reason).toBe("INVALID_URL");
  });
});

describe("HTTP security headers (INF-01 + Sec 3 #3)", () => {
  it("disables X-Powered-By and sets strict security headers with HSTS and no unsafe-inline in prod", async () => {
    expect(nextConfig.poweredByHeader).toBe(false);
    expect(typeof nextConfig.headers).toBe("function");

    const routes = await nextConfig.headers?.();
    expect(routes).toBeDefined();
    expect(routes?.[0]?.source).toBe("/:path*");
    // Static next.config headers omit CSP so middleware's per-request nonce CSP is authoritative.
    expect(
      routes?.[0]?.headers.some((h) => h.key === "Content-Security-Policy")
    ).toBe(false);

    const prodHeaders = buildSecurityHeaders(true);
    const byKey = new Map(prodHeaders.map((h) => [h.key, h.value]));

    expect(byKey.get("X-Frame-Options")).toBe("DENY");
    expect(byKey.get("X-Content-Type-Options")).toBe("nosniff");
    expect(byKey.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(byKey.get("Permissions-Policy")).toContain("camera=()");
    expect(byKey.get("Strict-Transport-Security")).toBe(HSTS_HEADER_VALUE);

    const csp = byKey.get("Content-Security-Policy") ?? "";
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("https://auth.privy.io");
    expect(csp).toContain("https://li.quest");
    expect(csp).toContain("upgrade-insecure-requests");
    expect(csp).not.toContain("unsafe-eval");
    const scriptSrc = csp
      .split(";")
      .map((d) => d.trim())
      .find((d) => d.startsWith("script-src "));
    expect(scriptSrc).toBeDefined();
    expect(scriptSrc).not.toContain("'unsafe-inline'");

    // With a cryptographic nonce, script-src uses nonce + strict-dynamic (no unsafe-inline)
    const nonce = generateCspNonce();
    const noncedHeaders = buildSecurityHeaders(true, { nonce });
    const noncedCsp =
      noncedHeaders.find((h) => h.key === "Content-Security-Policy")?.value ??
      "";
    const noncedScriptSrc = noncedCsp
      .split(";")
      .map((d) => d.trim())
      .find((d) => d.startsWith("script-src "));
    expect(noncedScriptSrc).toContain(`'nonce-${nonce}'`);
    expect(noncedScriptSrc).toContain("'strict-dynamic'");
    expect(noncedScriptSrc).not.toContain("'unsafe-inline'");

    const devHeaders = buildSecurityHeaders(false);
    const devCsp =
      devHeaders.find((h) => h.key === "Content-Security-Policy")?.value ?? "";
    expect(devCsp).toContain("'unsafe-eval'");
    expect(devCsp).not.toContain("upgrade-insecure-requests");
    expect(
      devHeaders.find((h) => h.key === "Strict-Transport-Security")
    ).toBeUndefined();
  });

  it("middleware attaches per-request nonced CSP and HSTS in production", () => {
    const prevNodeEnv = process.env.NODE_ENV;
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    try {
      const res1 = middleware(new NextRequest("https://app.hira.work/dashboard"));
      const res2 = middleware(new NextRequest("https://app.hira.work/dashboard"));

      const csp1 = res1.headers.get("Content-Security-Policy") ?? "";
      const csp2 = res2.headers.get("Content-Security-Policy") ?? "";
      expect(csp1).toContain("'nonce-");
      expect(csp1).toContain("'strict-dynamic'");
      expect(csp1).not.toMatch(/script-src[^;]*'unsafe-inline'/);
      expect(csp1).not.toBe(csp2); // fresh cryptographic nonce per request
      expect(res1.headers.get("Strict-Transport-Security")).toBe(
        HSTS_HEADER_VALUE
      );

      // API routes get strict CSP without nonce and without unsafe-inline
      const apiRes = middleware(new NextRequest("https://app.hira.work/api/quote"));
      const apiCsp = apiRes.headers.get("Content-Security-Policy") ?? "";
      expect(apiCsp).not.toContain("'nonce-");
      expect(apiCsp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
      expect(apiRes.headers.get("Strict-Transport-Security")).toBe(
        HSTS_HEADER_VALUE
      );

      // Prefetch header cannot bypass CSP/HSTS middleware
      const prefetchRes = middleware(
        new NextRequest("https://app.hira.work/dashboard", {
          headers: { purpose: "prefetch", "next-router-prefetch": "1" },
        })
      );
      expect(prefetchRes.headers.get("Content-Security-Policy")).toContain(
        "'nonce-"
      );
      expect(prefetchRes.headers.get("Strict-Transport-Security")).toBe(
        HSTS_HEADER_VALUE
      );
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
    }
  });
});

describe("dedicated RPC configuration helper (ON-04)", () => {
  it("reports whether dedicated RPC_URL_<chainId> is configured", () => {
    const prev = process.env.RPC_URL_1;
    try {
      delete process.env.RPC_URL_1;
      expect(hasDedicatedRpc(1)).toBe(false);

      process.env.RPC_URL_1 = "https://eth-mainnet.example.com, https://eth-backup.example.com";
      expect(hasDedicatedRpc(1)).toBe(true);
    } finally {
      if (prev === undefined) delete process.env.RPC_URL_1;
      else process.env.RPC_URL_1 = prev;
    }
  });
});
