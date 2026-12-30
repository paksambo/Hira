import { config } from "dotenv";
import { SUPPORTED_CHAIN_IDS } from "../src/config/chains";
import { auditEncryptionKeyConfig } from "../src/lib/crypto";

config({ path: ".env.local" });
config({ path: ".env" });

type Severity = "CRITICAL" | "HIGH" | "MEDIUM" | "OK";

interface CheckFinding {
  readonly area: string;
  readonly severity: Severity;
  readonly message: string;
}

function runConfigAudit(env: NodeJS.ProcessEnv = process.env): CheckFinding[] {
  const findings: CheckFinding[] = [];

  // 1. Handover encryption & rotation keyring
  const enc = auditEncryptionKeyConfig(env);
  if (!enc.ok) {
    for (const err of enc.errors) {
      findings.push({ area: "encryption", severity: "CRITICAL", message: err });
    }
  } else {
    findings.push({
      area: "encryption",
      severity: enc.usingKeyRing ? "OK" : "HIGH",
      message: enc.usingKeyRing
        ? `Keyring active (version=${enc.activeVersion}, versions=[${enc.versions.join(", ")}]).`
        : `Single legacy HANDOVER_ENCRYPTION_KEY active (${enc.activeVersion}); configure HANDOVER_ENCRYPTION_KEYS for zero-downtime rotation.`,
    });
    for (const warning of enc.warnings) {
      findings.push({
        area: "encryption",
        severity: "MEDIUM",
        message: warning,
      });
    }
  }

  // 2. Database URL & SSL requirement
  const dbUrl = (env.DATABASE_URL ?? "").trim();
  if (!dbUrl) {
    findings.push({
      area: "database",
      severity: "CRITICAL",
      message: "DATABASE_URL is missing.",
    });
  } else if (!/sslmode=(require|verify-ca|verify-full)/i.test(dbUrl)) {
    findings.push({
      area: "database",
      severity: "HIGH",
      message: "DATABASE_URL does not explicitly enforce sslmode=require or stronger.",
    });
  } else {
    findings.push({
      area: "database",
      severity: "OK",
      message: "DATABASE_URL configured with TLS sslmode.",
    });
  }

  // 3. Dedicated EVM RPC endpoints
  const missingRpcs = SUPPORTED_CHAIN_IDS.filter(
    (id) => !(env[`RPC_URL_${id}`] ?? "").trim()
  );
  if (missingRpcs.length > 0) {
    findings.push({
      area: "rpc",
      severity: "HIGH",
      message: `Missing dedicated RPC_URL_* for chains: ${missingRpcs.join(", ")}. Public RPCs risk rate-limit 503s on Sanctions Oracle and settlement verification.`,
    });
  } else {
    findings.push({
      area: "rpc",
      severity: "OK",
      message: "Dedicated RPC URLs configured for all 5 supported EVM chains.",
    });
  }

  // 4. Distributed rate limiting
  const hasRedis = Boolean(
    (env.UPSTASH_REDIS_REST_URL ?? env.KV_REST_API_URL ?? "").trim() &&
      (env.UPSTASH_REDIS_REST_TOKEN ?? env.KV_REST_API_TOKEN ?? "").trim()
  );
  if (!hasRedis) {
    findings.push({
      area: "rate-limit",
      severity: "HIGH",
      message:
        "UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN missing; serverless rate limits fall back to per-isolate memory.",
    });
  } else if ((env.RATE_LIMIT_FAIL_CLOSED ?? "").trim().toLowerCase() !== "true") {
    findings.push({
      area: "rate-limit",
      severity: "MEDIUM",
      message:
        "Upstash Redis configured, but RATE_LIMIT_FAIL_CLOSED is not set to 'true' (falls back to in-memory on Redis error).",
    });
  } else {
    findings.push({
      area: "rate-limit",
      severity: "OK",
      message: "Distributed Upstash rate limiting configured with fail-closed enabled.",
    });
  }

  // 5. URL safety scanning redundancy
  const hasSb = Boolean((env.SAFE_BROWSING_API_KEY ?? "").trim());
  const hasVt = Boolean((env.VIRUSTOTAL_API_KEY ?? "").trim());
  if (!hasSb && !hasVt) {
    findings.push({
      area: "url-safety",
      severity: "CRITICAL",
      message:
        "Neither SAFE_BROWSING_API_KEY nor VIRUSTOTAL_API_KEY is configured; handover/submission creation fails closed in production.",
    });
  } else if (!hasSb && hasVt) {
    findings.push({
      area: "url-safety",
      severity: "MEDIUM",
      message:
        "Only VIRUSTOTAL_API_KEY is configured (subject to 4 req/min free-tier quota and async 404 queueing). Add SAFE_BROWSING_API_KEY as primary low-latency scanner.",
    });
  } else {
    findings.push({
      area: "url-safety",
      severity: "OK",
      message: "Google Safe Browsing URL safety scanner configured.",
    });
  }

  // 6. Privy Auth & LI.FI Treasury / Integrator
  if (
    !(env.NEXT_PUBLIC_PRIVY_APP_ID ?? "").trim() ||
    !(env.PRIVY_APP_SECRET ?? "").trim()
  ) {
    findings.push({
      area: "auth",
      severity: "CRITICAL",
      message: "NEXT_PUBLIC_PRIVY_APP_ID or PRIVY_APP_SECRET is missing.",
    });
  }
  if (!(env.TREASURY_WALLET_ADDRESS ?? "").trim()) {
    findings.push({
      area: "fees",
      severity: "HIGH",
      message: "TREASURY_WALLET_ADDRESS is missing for LI.FI integrator fee routing.",
    });
  }
  if (
    (env.TELEGRAM_BOT_TOKEN ?? "").trim() &&
    !(env.TELEGRAM_WEBHOOK_SECRET ?? "").trim()
  ) {
    findings.push({
      area: "telegram",
      severity: "CRITICAL",
      message: "TELEGRAM_BOT_TOKEN is set without TELEGRAM_WEBHOOK_SECRET.",
    });
  }

  return findings;
}

const findings = runConfigAudit();
for (const item of findings) {
  console.log(`[${item.severity.padEnd(8)}] (${item.area}) ${item.message}`);
}

const criticalCount = findings.filter((f) => f.severity === "CRITICAL").length;
if (criticalCount > 0) {
  process.exit(1);
}
