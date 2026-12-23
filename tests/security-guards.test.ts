import { describe, expect, it, vi } from "vitest";
import { verifyProofOfFunds } from "@/lib/proof-of-funds";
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
              last_analysis_stats: { malicious: 0, suspicious: 0 },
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
});
