import { describe, expect, it } from "vitest";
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
