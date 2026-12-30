import { createCipheriv, createHmac, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  auditEncryptionKeyConfig,
  buildMilestoneHandoverAad,
  buildSubmissionMasterAad,
  createHandoverProofToken,
  decryptHandover,
  encryptHandover,
  reencryptHandover,
  sha256Hex,
  verifyHandoverProofToken,
} from "@/lib/crypto";

const TEST_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const TEST_KEY_V2 = "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210";

describe("AES-256-GCM handover encryption & SHA-256 (T-06 + Sec 3 #1)", () => {
  it("encrypts and decrypts handover JSON payload round-trip", () => {
    const handover = JSON.stringify({
      url: "https://github.com/hira-org/deliverable/releases/tag/v1.0",
      note: "Password archive: hira-2026-unlock",
    });

    const first = encryptHandover(handover, TEST_KEY);
    const second = encryptHandover(handover, TEST_KEY);

    // Fresh random IV per call prevents deterministic ciphertext leakage.
    expect(first.iv).not.toBe(second.iv);
    expect(first.ciphertext).not.toBe(second.ciphertext);
    expect(first.ciphertext.startsWith("v1:")).toBe(true);
    expect(first.keyVersion).toBe("v1");
    expect(decryptHandover(first, TEST_KEY)).toBe(handover);
    expect(decryptHandover(second, TEST_KEY)).toBe(handover);
  });

  it("fails decryption if authTag, ciphertext, or iv is tampered with", () => {
    const payload = encryptHandover("https://figma.com/file/abc123", TEST_KEY);

    const flippedAuthTag =
      (payload.authTag.startsWith("0") ? "1" : "0") + payload.authTag.slice(1);
    expect(() =>
      decryptHandover({ ...payload, authTag: flippedAuthTag }, TEST_KEY)
    ).toThrow();

    const [version, hexBody] = payload.ciphertext.split(":");
    const flippedBody =
      (hexBody!.startsWith("a") ? "b" : "a") + hexBody!.slice(1);
    expect(() =>
      decryptHandover(
        { ...payload, ciphertext: `${version}:${flippedBody}` },
        TEST_KEY
      )
    ).toThrow();

    // Tampering the version header also fails authentication
    expect(() =>
      decryptHandover(
        { ...payload, ciphertext: `v2:${hexBody}` },
        TEST_KEY
      )
    ).toThrow();

    const wrongKey = "f".repeat(64);
    expect(() => decryptHandover(payload, wrongKey)).toThrow();
  });

  it("binds ciphertext to record-scoped AAD and blocks cross-record transplantation", () => {
    const aadMs1 = buildMilestoneHandoverAad("ms_1");
    const aadMs2 = buildMilestoneHandoverAad("ms_2");
    const aadSub1 = buildSubmissionMasterAad("sub_1");

    const encrypted = encryptHandover("secret-deliverable-link", {
      keyHex: TEST_KEY,
      aad: aadMs1,
    });

    // Valid decryption with matching AAD
    expect(
      decryptHandover(encrypted, { keyHex: TEST_KEY, aad: aadMs1 })
    ).toBe("secret-deliverable-link");

    // Cross-record transplant to another milestone fails
    expect(() =>
      decryptHandover(encrypted, { keyHex: TEST_KEY, aad: aadMs2 })
    ).toThrow();

    // Cross-type transplant to a submission fails
    expect(() =>
      decryptHandover(encrypted, { keyHex: TEST_KEY, aad: aadSub1 })
    ).toThrow();

    // Omitting AAD fails
    expect(() => decryptHandover(encrypted, TEST_KEY)).toThrow();

    // Stripping version prefix to attempt legacy downgrade ALSO fails GCM auth
    const strippedHex = encrypted.ciphertext.split(":")[1]!;
    expect(() =>
      decryptHandover(
        { ...encrypted, ciphertext: strippedHex },
        { keyHex: TEST_KEY, aad: aadMs2, allowLegacyUnbound: true }
      )
    ).toThrow();
  });

  it("supports multi-version keyring rotation via HANDOVER_ENCRYPTION_KEYS", () => {
    const prevKey = process.env.HANDOVER_ENCRYPTION_KEY;
    const prevKeys = process.env.HANDOVER_ENCRYPTION_KEYS;
    const prevVersion = process.env.HANDOVER_ENCRYPTION_KEY_VERSION;

    try {
      // Encrypt under v1 initially
      delete process.env.HANDOVER_ENCRYPTION_KEYS;
      delete process.env.HANDOVER_ENCRYPTION_KEY_VERSION;
      process.env.HANDOVER_ENCRYPTION_KEY = TEST_KEY;

      const aad = buildMilestoneHandoverAad("ms_rotate");
      const v1Payload = encryptHandover("v1-secret", { aad });
      expect(v1Payload.ciphertext.startsWith("v1:")).toBe(true);

      // Rotate active key to v2 while retaining v1 in keyring
      process.env.HANDOVER_ENCRYPTION_KEYS = `v2:${TEST_KEY_V2},v1:${TEST_KEY}`;
      const v2Payload = encryptHandover("v2-secret", { aad });
      expect(v2Payload.ciphertext.startsWith("v2:")).toBe(true);
      expect(v2Payload.keyVersion).toBe("v2");

      // Both old v1 and new v2 ciphertexts decrypt seamlessly
      expect(decryptHandover(v1Payload, { aad })).toBe("v1-secret");
      expect(decryptHandover(v2Payload, { aad })).toBe("v2-secret");

      // Re-encrypt upgrades v1 + submission AAD to v2 + milestone AAD
      const subAad = buildSubmissionMasterAad("sub_old");
      const msAad = buildMilestoneHandoverAad("ms_new");
      const oldSub = encryptHandover("master-url", {
        keyVersion: "v1",
        aad: subAad,
      });
      const upgraded = reencryptHandover(
        oldSub,
        { aad: subAad, allowLegacyUnbound: true },
        { aad: msAad }
      );
      expect(upgraded.ciphertext.startsWith("v2:")).toBe(true);
      expect(decryptHandover(upgraded, { aad: msAad })).toBe("master-url");
      expect(() => decryptHandover(upgraded, { aad: subAad })).toThrow();
    } finally {
      if (prevKey === undefined) delete process.env.HANDOVER_ENCRYPTION_KEY;
      else process.env.HANDOVER_ENCRYPTION_KEY = prevKey;
      if (prevKeys === undefined) delete process.env.HANDOVER_ENCRYPTION_KEYS;
      else process.env.HANDOVER_ENCRYPTION_KEYS = prevKeys;
      if (prevVersion === undefined) delete process.env.HANDOVER_ENCRYPTION_KEY_VERSION;
      else process.env.HANDOVER_ENCRYPTION_KEY_VERSION = prevVersion;
    }
  });

  it("handles pre-AAD legacy raw-hex ciphertexts only when allowLegacyUnbound is opted in", () => {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", Buffer.from(TEST_KEY, "hex"), iv);
    const encrypted = Buffer.concat([
      cipher.update("legacy-handover", "utf8"),
      cipher.final(),
    ]);
    const legacyPayload = {
      ciphertext: encrypted.toString("hex"),
      iv: iv.toString("hex"),
      authTag: cipher.getAuthTag().toString("hex"),
    };

    const aad = buildMilestoneHandoverAad("ms_legacy");
    // Fails closed if caller requires AAD without opting into legacy compatibility
    expect(() =>
      decryptHandover(legacyPayload, { keyHex: TEST_KEY, aad })
    ).toThrow();
    // Succeeds when allowLegacyUnbound is explicitly set for DB backward-compatibility
    expect(
      decryptHandover(legacyPayload, {
        keyHex: TEST_KEY,
        aad,
        allowLegacyUnbound: true,
      })
    ).toBe("legacy-handover");
  });

  it("throws when encryption key is missing or invalid", () => {
    const prev = process.env.HANDOVER_ENCRYPTION_KEY;
    const prevKeys = process.env.HANDOVER_ENCRYPTION_KEYS;
    delete process.env.HANDOVER_ENCRYPTION_KEY;
    delete process.env.HANDOVER_ENCRYPTION_KEYS;
    try {
      expect(() => encryptHandover("secret")).toThrow();
      expect(() => encryptHandover("secret", "short-key")).toThrow();
    } finally {
      if (prev !== undefined) {
        process.env.HANDOVER_ENCRYPTION_KEY = prev;
      }
      if (prevKeys !== undefined) {
        process.env.HANDOVER_ENCRYPTION_KEYS = prevKeys;
      }
    }
  });

  it("computes deterministic lowercase SHA-256 hex digests", () => {
    expect(sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
    expect(sha256Hex(new Uint8Array([97, 98, 99]))).toBe(sha256Hex("abc"));
  });

  it("rejects all-zero keys and duplicate versions in HANDOVER_ENCRYPTION_KEYS", () => {
    expect(() => encryptHandover("secret", "0".repeat(64))).toThrow(
      /all-zero/i
    );

    const prevKeys = process.env.HANDOVER_ENCRYPTION_KEYS;
    try {
      process.env.HANDOVER_ENCRYPTION_KEYS = `v1:${TEST_KEY},v1:${TEST_KEY_V2}`;
      expect(() => encryptHandover("secret")).toThrow(/Duplicate/i);
    } finally {
      if (prevKeys === undefined) delete process.env.HANDOVER_ENCRYPTION_KEYS;
      else process.env.HANDOVER_ENCRYPTION_KEYS = prevKeys;
    }
  });

  it("derives HKDF-separated expiring handover proof tokens and rejects expired or raw-key HMAC tokens", () => {
    const claims = {
      slug: "slug-1",
      milestoneId: "ms-1",
      senderAddress: "0x1111111111111111111111111111111111111111",
      sourceTxHash: `0x${"a".repeat(64)}`,
    };
    const nowMs = 1_700_000_000_000;
    const token = createHandoverProofToken(claims, {
      keyHex: TEST_KEY,
      ttlSeconds: 300,
      nowMs,
    });

    expect(
      verifyHandoverProofToken(token, claims, {
        keyHex: TEST_KEY,
        nowMs: nowMs + 100_000,
      })
    ).toBe(true);

    // Expired token must fail
    expect(
      verifyHandoverProofToken(token, claims, {
        keyHex: TEST_KEY,
        nowMs: nowMs + 301_000,
      })
    ).toBe(false);

    // Raw-key HMAC (without HKDF domain separation) must fail
    const rawHmac = createHmac("sha256", Buffer.from(TEST_KEY, "hex"))
      .update(
        `hira:handover-proof:v1|${claims.slug}|${claims.milestoneId}|${claims.senderAddress}|${claims.sourceTxHash}`,
        "utf8"
      )
      .digest("hex");
    expect(
      verifyHandoverProofToken(`v1:${rawHmac}`, claims, {
        keyHex: TEST_KEY,
        nowMs,
      })
    ).toBe(false);
  });

  it("audits encryption key configuration without leaking key material", () => {
    const singleReport = auditEncryptionKeyConfig({
      NODE_ENV: "test",
      HANDOVER_ENCRYPTION_KEY: TEST_KEY,
    });
    expect(singleReport.ok).toBe(true);
    expect(singleReport.usingKeyRing).toBe(false);
    expect(singleReport.warnings.length).toBeGreaterThan(0);

    const ringReport = auditEncryptionKeyConfig({
      NODE_ENV: "test",
      HANDOVER_ENCRYPTION_KEYS: `v2:${TEST_KEY_V2},v1:${TEST_KEY}`,
      HANDOVER_ENCRYPTION_KEY_VERSION: "v2",
    });
    expect(ringReport.ok).toBe(true);
    expect(ringReport.usingKeyRing).toBe(true);
    expect(ringReport.activeVersion).toBe("v2");
    expect(ringReport.versions).toEqual(["v2", "v1"]);
    expect(JSON.stringify(ringReport)).not.toContain(TEST_KEY);
    expect(JSON.stringify(ringReport)).not.toContain(TEST_KEY_V2);

    const weakReport = auditEncryptionKeyConfig({
      NODE_ENV: "test",
      HANDOVER_ENCRYPTION_KEY: "a".repeat(64),
    });
    expect(weakReport.ok).toBe(false);
    expect(weakReport.errors[0]).toMatch(/low-entropy/i);
  });
});
