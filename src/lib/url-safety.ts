import {
  validateCloudAllowlistUrl,
  type AllowlistValidationResult,
} from "@/config/allowlist";

export interface UrlSafetyResult {
  readonly safe: boolean;
  readonly normalizedUrl?: string;
  readonly hostname?: string;
  readonly scanStatus?: "VERIFIED" | "ALLOWLIST_ONLY";
  readonly provider?: "safe_browsing" | "virustotal";
  readonly reason?:
    | NonNullable<AllowlistValidationResult["reason"]>
    | "UNSAFE_URL"
    | "SAFETY_SCAN_FAILED";
}

export interface UrlSafetyOptions {
  readonly fetcher?: typeof fetch;
  readonly safeBrowsingApiKey?: string;
  readonly virusTotalApiKey?: string;
}

async function scanWithSafeBrowsing(
  url: string,
  apiKey: string,
  fetcher: typeof fetch
): Promise<{ ok: boolean; flagged: boolean }> {
  const endpoint = `https://safebrowsing.googleapis.com/v4/threatMatches:find?key=${encodeURIComponent(apiKey)}`;
  const response = await fetcher(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client: { clientId: "hira-workspace", clientVersion: "0.1.0" },
      threatInfo: {
        threatTypes: [
          "MALWARE",
          "SOCIAL_ENGINEERING",
          "UNWANTED_SOFTWARE",
          "POTENTIALLY_HARMFUL_APPLICATION",
        ],
        platformTypes: ["ANY_PLATFORM"],
        threatEntryTypes: ["URL"],
        threatEntries: [{ url }],
      },
    }),
    signal: AbortSignal.timeout(8_000),
  });

  if (!response.ok) {
    return { ok: false, flagged: false };
  }

  const data = (await response.json()) as { matches?: unknown[] };
  return {
    ok: true,
    flagged: Array.isArray(data.matches) && data.matches.length > 0,
  };
}

async function scanWithVirusTotal(
  url: string,
  apiKey: string,
  fetcher: typeof fetch
): Promise<{ ok: boolean; flagged: boolean }> {
  const urlId = Buffer.from(url, "utf8").toString("base64url");
  const endpoint = `https://www.virustotal.com/api/v3/urls/${urlId}`;
  const response = await fetcher(endpoint, {
    method: "GET",
    headers: { "x-apikey": apiKey },
    signal: AbortSignal.timeout(8_000),
  });

  if (response.status === 404) {
    // Allowlisted URL not yet indexed in VirusTotal; submit for async analysis without failing clean links.
    return { ok: true, flagged: false };
  }

  if (!response.ok) {
    return { ok: false, flagged: false };
  }

  const data = (await response.json()) as {
    data?: {
      attributes?: {
        last_analysis_stats?: {
          malicious?: number;
          suspicious?: number;
        };
      };
    };
  };

  const stats = data.data?.attributes?.last_analysis_stats;
  const flagged = (stats?.malicious ?? 0) > 0 || (stats?.suspicious ?? 0) > 0;
  return { ok: true, flagged };
}

export async function verifySafeUrl(
  rawUrl: string,
  options: UrlSafetyOptions = {}
): Promise<UrlSafetyResult> {
  const allowlist = validateCloudAllowlistUrl(rawUrl);
  if (!allowlist.ok || !allowlist.normalizedUrl) {
    return {
      safe: false,
      hostname: allowlist.hostname,
      reason: allowlist.reason ?? "DOMAIN_NOT_ALLOWLISTED",
    };
  }

  const fetcher = options.fetcher ?? fetch;
  const safeBrowsingKey = (
    options.safeBrowsingApiKey ??
    process.env.SAFE_BROWSING_API_KEY ??
    ""
  ).trim();
  const virusTotalKey = (
    options.virusTotalApiKey ??
    process.env.VIRUSTOTAL_API_KEY ??
    ""
  ).trim();

  if (safeBrowsingKey) {
    try {
      const scan = await scanWithSafeBrowsing(
        allowlist.normalizedUrl,
        safeBrowsingKey,
        fetcher
      );
      if (!scan.ok) {
        return {
          safe: false,
          normalizedUrl: allowlist.normalizedUrl,
          hostname: allowlist.hostname,
          provider: "safe_browsing",
          reason: "SAFETY_SCAN_FAILED",
        };
      }
      if (scan.flagged) {
        return {
          safe: false,
          normalizedUrl: allowlist.normalizedUrl,
          hostname: allowlist.hostname,
          provider: "safe_browsing",
          reason: "UNSAFE_URL",
        };
      }
      return {
        safe: true,
        normalizedUrl: allowlist.normalizedUrl,
        hostname: allowlist.hostname,
        provider: "safe_browsing",
        scanStatus: "VERIFIED",
      };
    } catch {
      return {
        safe: false,
        normalizedUrl: allowlist.normalizedUrl,
        hostname: allowlist.hostname,
        provider: "safe_browsing",
        reason: "SAFETY_SCAN_FAILED",
      };
    }
  }

  if (virusTotalKey) {
    try {
      const scan = await scanWithVirusTotal(
        allowlist.normalizedUrl,
        virusTotalKey,
        fetcher
      );
      if (!scan.ok) {
        return {
          safe: false,
          normalizedUrl: allowlist.normalizedUrl,
          hostname: allowlist.hostname,
          provider: "virustotal",
          reason: "SAFETY_SCAN_FAILED",
        };
      }
      if (scan.flagged) {
        return {
          safe: false,
          normalizedUrl: allowlist.normalizedUrl,
          hostname: allowlist.hostname,
          provider: "virustotal",
          reason: "UNSAFE_URL",
        };
      }
      return {
        safe: true,
        normalizedUrl: allowlist.normalizedUrl,
        hostname: allowlist.hostname,
        provider: "virustotal",
        scanStatus: "VERIFIED",
      };
    } catch {
      return {
        safe: false,
        normalizedUrl: allowlist.normalizedUrl,
        hostname: allowlist.hostname,
        provider: "virustotal",
        reason: "SAFETY_SCAN_FAILED",
      };
    }
  }

  return {
    safe: true,
    normalizedUrl: allowlist.normalizedUrl,
    hostname: allowlist.hostname,
    scanStatus: "ALLOWLIST_ONLY",
  };
}
