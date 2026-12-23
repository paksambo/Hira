export const CLOUD_DOMAIN_ALLOWLIST = [
  "drive.google.com",
  "dropbox.com",
  "figma.com",
  "github.com",
  "notion.so",
  "loom.com",
  "vimeo.com",
] as const;

export type AllowlistedDomain = (typeof CLOUD_DOMAIN_ALLOWLIST)[number];

export interface AllowlistValidationResult {
  readonly ok: boolean;
  readonly normalizedUrl?: string;
  readonly hostname?: string;
  readonly reason?:
    | "INVALID_URL"
    | "HTTPS_REQUIRED"
    | "CREDENTIALS_NOT_ALLOWED"
    | "DOMAIN_NOT_ALLOWLISTED";
}

export function validateCloudAllowlistUrl(rawUrl: string): AllowlistValidationResult {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: "INVALID_URL" };
  }

  if (parsed.protocol !== "https:") {
    return { ok: false, reason: "HTTPS_REQUIRED" };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, reason: "CREDENTIALS_NOT_ALLOWED" };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, "");
  const isAllowed = CLOUD_DOMAIN_ALLOWLIST.some(
    (domain) => hostname === domain || hostname.endsWith(`.${domain}`)
  );

  if (!isAllowed) {
    return { ok: false, hostname, reason: "DOMAIN_NOT_ALLOWLISTED" };
  }

  return {
    ok: true,
    normalizedUrl: parsed.toString(),
    hostname,
  };
}

export function isAllowlistedCloudUrl(rawUrl: string): boolean {
  return validateCloudAllowlistUrl(rawUrl).ok;
}
