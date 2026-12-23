import {
  validateCloudAllowlistUrl,
  type AllowlistValidationResult,
} from "@/config/allowlist";

export interface UrlSafetyResult {
  readonly safe: boolean;
  readonly normalizedUrl?: string;
  readonly hostname?: string;
  readonly scanStatus?: "VERIFIED" | "SUBMITTED_FOR_SCAN" | "ALLOWLIST_ONLY";
  readonly provider?: "safe_browsing" | "virustotal";
  readonly reason?:
    | NonNullable<AllowlistValidationResult["reason"]>
    | "UNSAFE_URL"
    | "SAFETY_SCAN_PENDING"
    | "SAFETY_SCAN_FAILED"
    | "SAFETY_SCAN_UNCONFIGURED";
}

export interface UrlSafetyOptions {
  readonly fetcher?: typeof fetch;
  readonly safeBrowsingApiKey?: string;
  readonly virusTotalApiKey?: string;
  readonly requireScanner?: boolean;
  readonly virusTotalPollAttempts?: number;
  readonly virusTotalPollDelayMs?: number;
}

export function isUrlSafetyScannerConfigured(): boolean {
  return Boolean(
    process.env.SAFE_BROWSING_API_KEY?.trim() ||
      process.env.VIRUSTOTAL_API_KEY?.trim()
  );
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

async function delayMs(ms: number): Promise<void> {
  if (ms <= 0) return;
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function scanWithVirusTotal(
  url: string,
  apiKey: string,
  fetcher: typeof fetch,
  pollAttempts = 3,
  pollDelayMs = 1_500
): Promise<{ ok: boolean; flagged: boolean; pending?: boolean }> {
  const urlId = Buffer.from(url, "utf8").toString("base64url");
  const endpoint = `https://www.virustotal.com/api/v3/urls/${urlId}`;
  const response = await fetcher(endpoint, {
    method: "GET",
    headers: { "x-apikey": apiKey },
    signal: AbortSignal.timeout(8_000),
  });

  if (response.status === 404) {
    // Unindexed URL: submit for analysis and poll bounded times; fail closed if still pending.
    const submitResponse = await fetcher("https://www.virustotal.com/api/v3/urls", {
      method: "POST",
      headers: {
        "x-apikey": apiKey,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ url }).toString(),
      signal: AbortSignal.timeout(8_000),
    });
    if (!submitResponse.ok) {
      return { ok: false, flagged: false };
    }

    const submitData = (await submitResponse.json().catch(() => ({}))) as {
      data?: { id?: string };
    };
    const analysisId = submitData.data?.id?.trim();
    if (!analysisId) {
      return { ok: true, flagged: false, pending: true };
    }

    const maxPolls = Math.max(0, Math.min(pollAttempts, 5));
    for (let attempt = 0; attempt < maxPolls; attempt += 1) {
      if (attempt > 0) {
        await delayMs(pollDelayMs);
      }

      const analysisResponse = await fetcher(
        `https://www.virustotal.com/api/v3/analyses/${encodeURIComponent(analysisId)}`,
        {
          method: "GET",
          headers: { "x-apikey": apiKey },
          signal: AbortSignal.timeout(8_000),
        }
      );

      if (!analysisResponse.ok) {
        return { ok: false, flagged: false };
      }

      const analysisData = (await analysisResponse.json()) as {
        data?: {
          attributes?: {
            status?: string;
            stats?: {
              malicious?: number;
              suspicious?: number;
              harmless?: number;
              undetected?: number;
            };
          };
        };
      };

      const attrs = analysisData.data?.attributes;
      if (attrs?.status === "completed") {
        const stats = attrs.stats;
        const flagged =
          (stats?.malicious ?? 0) > 0 || (stats?.suspicious ?? 0) > 0;
        if (flagged) {
          return { ok: true, flagged: true };
        }
        const totalChecked =
          (stats?.harmless ?? 0) + (stats?.undetected ?? 0);
        if (totalChecked > 0) {
          return { ok: true, flagged: false };
        }
        return { ok: true, flagged: false, pending: true };
      }
    }

    return { ok: true, flagged: false, pending: true };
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
          harmless?: number;
          undetected?: number;
        };
      };
    };
  };

  const stats = data.data?.attributes?.last_analysis_stats;
  if (!stats) {
    return { ok: true, flagged: false, pending: true };
  }
  const flagged = (stats.malicious ?? 0) > 0 || (stats.suspicious ?? 0) > 0;
  if (flagged) {
    return { ok: true, flagged: true };
  }
  const totalChecked = (stats.harmless ?? 0) + (stats.undetected ?? 0);
  if (totalChecked === 0) {
    return { ok: true, flagged: false, pending: true };
  }
  return { ok: true, flagged: false };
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
        fetcher,
        options.virusTotalPollAttempts,
        options.virusTotalPollDelayMs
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
      if (scan.pending) {
        return {
          safe: false,
          normalizedUrl: allowlist.normalizedUrl,
          hostname: allowlist.hostname,
          provider: "virustotal",
          scanStatus: "SUBMITTED_FOR_SCAN",
          reason: "SAFETY_SCAN_PENDING",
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

  const requireScanner =
    options.requireScanner ??
    (process.env.NODE_ENV === "production" ||
      process.env.VERCEL_ENV === "production");

  if (requireScanner) {
    return {
      safe: false,
      normalizedUrl: allowlist.normalizedUrl,
      hostname: allowlist.hostname,
      scanStatus: "ALLOWLIST_ONLY",
      reason: "SAFETY_SCAN_UNCONFIGURED",
    };
  }

  return {
    safe: true,
    normalizedUrl: allowlist.normalizedUrl,
    hostname: allowlist.hostname,
    scanStatus: "ALLOWLIST_ONLY",
  };
}
