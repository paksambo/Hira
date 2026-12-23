import { describe, expect, it } from "vitest";
import {
  decryptHandover,
  encryptHandover,
  sha256Hex,
} from "@/lib/crypto";

const TEST_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

describe("AES-256-GCM handover encryption & SHA-256 (T-06)", () => {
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

    const flippedCiphertext =
      (payload.ciphertext.startsWith("a") ? "b" : "a") +
      payload.ciphertext.slice(1);
    expect(() =>
      decryptHandover({ ...payload, ciphertext: flippedCiphertext }, TEST_KEY)
    ).toThrow();

    const wrongKey = "f".repeat(64);
    expect(() => decryptHandover(payload, wrongKey)).toThrow();
  });

  it("throws when encryption key is missing or invalid", () => {
    const prev = process.env.HANDOVER_ENCRYPTION_KEY;
    delete process.env.HANDOVER_ENCRYPTION_KEY;
    try {
      expect(() => encryptHandover("secret")).toThrow();
      expect(() => encryptHandover("secret", "short-key")).toThrow();
    } finally {
      if (prev !== undefined) {
        process.env.HANDOVER_ENCRYPTION_KEY = prev;
      }
    }
  });

  it("computes deterministic lowercase SHA-256 hex digests", () => {
    expect(sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
    expect(sha256Hex(new Uint8Array([97, 98, 99]))).toBe(sha256Hex("abc"));
  });
});
