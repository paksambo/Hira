import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const AES_ALGORITHM = "aes-256-gcm";
const IV_BYTE_LENGTH = 12;
const AUTH_TAG_BYTE_LENGTH = 16;
const HEX_KEY_REGEX = /^[0-9a-fA-F]{64}$/;
const HEX_REGEX = /^[0-9a-fA-F]*$/;

export interface EncryptedPayload {
  readonly ciphertext: string;
  readonly iv: string;
  readonly authTag: string;
}

function resolveEncryptionKey(keyHex?: string): Buffer {
  const raw = (keyHex ?? process.env.HANDOVER_ENCRYPTION_KEY ?? "").trim();
  if (!HEX_KEY_REGEX.test(raw)) {
    throw new Error(
      "HANDOVER_ENCRYPTION_KEY must be a 64-character hex string (32 bytes)"
    );
  }
  return Buffer.from(raw, "hex");
}

function decodeHex(value: string, fieldName: string, expectedBytes?: number): Buffer {
  if (!HEX_REGEX.test(value) || value.length % 2 !== 0) {
    throw new Error(`Invalid hex encoding for ${fieldName}`);
  }
  const buf = Buffer.from(value, "hex");
  if (expectedBytes !== undefined && buf.length !== expectedBytes) {
    throw new Error(
      `Invalid ${fieldName} length: expected ${expectedBytes} bytes, got ${buf.length}`
    );
  }
  return buf;
}

export function encryptHandover(
  plaintext: string,
  keyHex?: string
): EncryptedPayload {
  const key = resolveEncryptionKey(keyHex);
  const iv = randomBytes(IV_BYTE_LENGTH);
  const cipher = createCipheriv(AES_ALGORITHM, key, iv);

  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return {
    ciphertext: encrypted.toString("hex"),
    iv: iv.toString("hex"),
    authTag: authTag.toString("hex"),
  };
}

export function decryptHandover(
  payload: EncryptedPayload,
  keyHex?: string
): string {
  const key = resolveEncryptionKey(keyHex);
  const iv = decodeHex(payload.iv, "iv", IV_BYTE_LENGTH);
  const authTag = decodeHex(payload.authTag, "authTag", AUTH_TAG_BYTE_LENGTH);
  const ciphertext = decodeHex(payload.ciphertext, "ciphertext");

  const decipher = createDecipheriv(AES_ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function sha256Hex(input: string | Uint8Array): string {
  return createHash("sha256").update(input).digest("hex");
}
