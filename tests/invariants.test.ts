import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "..");

function walkFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkFiles(fullPath));
    } else if (/\.(ts|tsx|css)$/.test(entry.name)) {
      files.push(fullPath);
    }
  }
  return files;
}

const SERVER_ONLY_ENV_KEYS = [
  "DATABASE_URL",
  "PRIVY_APP_SECRET",
  "HANDOVER_ENCRYPTION_KEY",
  "HANDOVER_ENCRYPTION_KEYS",
  "UPSTASH_REDIS_REST_TOKEN",
  "KV_REST_API_TOKEN",
  "TELEGRAM_BOT_TOKEN",
  "TELEGRAM_WEBHOOK_SECRET",
  "SAFE_BROWSING_API_KEY",
  "VIRUSTOTAL_API_KEY",
  "RESEND_API_KEY",
];

describe("Constitutional security & copy invariants (T-21)", () => {
  const srcFiles = walkFiles(path.join(ROOT, "src"));

  it("never uses unlimited ERC-20 approvals (MAX_UINT256)", () => {
    for (const file of srcFiles) {
      const content = fs.readFileSync(file, "utf8");
      expect(content, file).not.toMatch(/maxUint256/i);
      expect(content, file).not.toMatch(/f{32,}/i);
    }
  });

  it("never reads server-only secrets inside client components", () => {
    for (const file of srcFiles) {
      const content = fs.readFileSync(file, "utf8");
      const trimmed = content.trimStart();
      const isClient =
        trimmed.startsWith('"use client"') || trimmed.startsWith("'use client'");
      if (!isClient) continue;

      for (const secretKey of SERVER_ONLY_ENV_KEYS) {
        expect(content, `${file} references process.env.${secretKey}`).not.toContain(
          `process.env.${secretKey}`
        );
      }
    }
  });

  it("contains zero prohibited Web3/crypto/escrow jargon or em dashes in UI files", () => {
    const uiFiles = srcFiles.filter(
      (f) => f.includes(`${path.sep}app${path.sep}`) || f.includes(`${path.sep}components${path.sep}`)
    );

    for (const file of uiFiles) {
      if (file.includes(`${path.sep}api${path.sep}`)) continue;
      const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);

      for (const line of lines) {
        if (
          line.includes('from "wagmi"') ||
          line.includes("from '@privy-io/wagmi'") ||
          line.includes('from "@privy-io/wagmi"') ||
          line.includes("WagmiProvider") ||
          line.includes("globalThis.crypto") ||
          line.includes("/*")
        ) {
          continue;
        }
        expect(line, `${file}: ${line}`).not.toMatch(/\b(web3|crypto|wagmi|escrow)\b/i);
        expect(line, `${file}: ${line}`).not.toContain("—");
      }
    }
  });
});
