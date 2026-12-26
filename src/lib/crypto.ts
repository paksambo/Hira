import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

const AES_ALGORITHM = "aes-256-gcm";
const IV_BYTE_LENGTH = 12;
const AUTH_TAG_BYTE_LENGTH = 16;
const DEFAULT_KEY_VERSION = "v1";
const HEX_KEY_REGEX = /^[0-9a-fA-F]{64}$/;
const HEX_REGEX = /^[0-9a-fA-F]*$/;
const KEY_VERSION_REGEX = /^[a-zA-Z0-9_-]{1,16}$/;
const VERSIONED_CIPHERTEXT_REGEX = /^([a-zA-Z0-9_-]{1,16}):([0-9a-fA-F]*)$/;

export interface EncryptedPayload {
  readonly ciphertext: string;
  readonly iv: string;
  readonly authTag: string;
  readonly keyVersion?: string;
}

export interface EncryptOptions {
  readonly keyHex?: string;
  readonly keyVersion?: string;
  readonly aad?: string;
}

export interface DecryptOptions {
  readonly keyHex?: string;
  readonly aad?: string;
  /**
   * Permits decrypting pre-versioned legacy raw-hex ciphertexts (created without AAD).
   * Versioned ciphertexts (`<version>:<hex>`) ALWAYS enforce strict AAD verification.
   */
  readonly allowLegacyUnbound?: boolean;
}

interface ResolvedKeyRing {
  readonly activeVersion: string;
  readonly keys: ReadonlyMap<string, Buffer>;
}

function parseKeyHex(raw: string, label: string): Buffer {
  const trimmed = raw.trim();
  if (!HEX_KEY_REGEX.test(trimmed)) {
    throw new Error(
      `${label} must be a 64-character hex string (32 bytes)`
    );
  }
  return Buffer.from(trimmed, "hex");
}

function validateKeyVersion(version: string): string {
  const trimmed = version.trim();
  if (!KEY_VERSION_REGEX.test(trimmed)) {
    throw new Error(
      `Invalid encryption key version "${version}": expected 1-16 alphanumeric/underscore/hyphen characters`
    );
  }
  return trimmed;
}

function resolveKeyRingFromEnv(): ResolvedKeyRing {
  const keys = new Map<string, Buffer>();
  const rawKeyRing = (process.env.HANDOVER_ENCRYPTION_KEYS ?? "").trim();
  const explicitVersionRaw = (process.env.HANDOVER_ENCRYPTION_KEY_VERSION ?? "").trim();
  const rawLegacyKey = (process.env.HANDOVER_ENCRYPTION_KEY ?? "").trim();

  let firstKeyRingVersion: string | undefined;

  if (rawKeyRing) {
    const entries = rawKeyRing
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);

    if (entries.length === 0) {
      throw new Error("HANDOVER_ENCRYPTION_KEYS is set but empty");
    }

    for (const entry of entries) {
      const separatorIdx = entry.indexOf(":");
      if (separatorIdx <= 0) {
        throw new Error(
          "HANDOVER_ENCRYPTION_KEYS entries must follow the format <version>:<64-hex-key>"
        );
      }
      const version = validateKeyVersion(entry.slice(0, separatorIdx));
      const keyBuf = parseKeyHex(
        entry.slice(separatorIdx + 1),
        `HANDOVER_ENCRYPTION_KEYS[${version}]`
      );
      if (!firstKeyRingVersion) {
        firstKeyRingVersion = version;
      }
      keys.set(version, keyBuf);
    }

    // Keep HANDOVER_ENCRYPTION_KEY available as fallback v1 for smooth rotation if not already in the ring.
    if (rawLegacyKey && !keys.has(DEFAULT_KEY_VERSION)) {
      keys.set(
        DEFAULT_KEY_VERSION,
        parseKeyHex(rawLegacyKey, "HANDOVER_ENCRYPTION_KEY")
      );
    }

    const activeVersion = explicitVersionRaw
      ? validateKeyVersion(explicitVersionRaw)
      : firstKeyRingVersion!;

    if (!keys.has(activeVersion)) {
      throw new Error(
        `HANDOVER_ENCRYPTION_KEY_VERSION "${activeVersion}" is not present in HANDOVER_ENCRYPTION_KEYS`
      );
    }

    return { activeVersion, keys };
  }

  const activeVersion = explicitVersionRaw
    ? validateKeyVersion(explicitVersionRaw)
    : DEFAULT_KEY_VERSION;
  keys.set(activeVersion, parseKeyHex(rawLegacyKey, "HANDOVER_ENCRYPTION_KEY"));
  return { activeVersion, keys };
}

function resolveEncryptKey(options?: EncryptOptions): {
  key: Buffer;
  version: string;
} {
  if (options?.keyHex !== undefined) {
    const version = options.keyVersion
      ? validateKeyVersion(options.keyVersion)
      : DEFAULT_KEY_VERSION;
    return {
      key: parseKeyHex(options.keyHex, "HANDOVER_ENCRYPTION_KEY"),
      version,
    };
  }

  const ring = resolveKeyRingFromEnv();
  const version = options?.keyVersion
    ? validateKeyVersion(options.keyVersion)
    : ring.activeVersion;
  const key = ring.keys.get(version);
  if (!key) {
    throw new Error(`Unknown encryption key version "${version}"`);
  }
  return { key, version };
}

function resolveDecryptKey(version: string | null, keyHex?: string): Buffer {
  if (keyHex !== undefined) {
    return parseKeyHex(keyHex, "HANDOVER_ENCRYPTION_KEY");
  }

  const ring = resolveKeyRingFromEnv();
  if (version !== null) {
    const key = ring.keys.get(version);
    if (!key) {
      throw new Error(`Unknown encryption key version "${version}"`);
    }
    return key;
  }

  // Legacy unversioned payload: prefer explicit legacy key, then v1, then active key.
  const rawLegacyKey = (process.env.HANDOVER_ENCRYPTION_KEY ?? "").trim();
  if (rawLegacyKey) {
    return parseKeyHex(rawLegacyKey, "HANDOVER_ENCRYPTION_KEY");
  }
  const fallback = ring.keys.get(DEFAULT_KEY_VERSION) ?? ring.keys.get(ring.activeVersion);
  if (!fallback) {
    throw new Error("No decryption key available for legacy ciphertext");
  }
  return fallback;
}

function normalizeEncryptOptions(
  keyHexOrOptions?: string | EncryptOptions
): EncryptOptions {
  if (typeof keyHexOrOptions === "string") {
    return { keyHex: keyHexOrOptions };
  }
  return keyHexOrOptions ?? {};
}

function normalizeDecryptOptions(
  keyHexOrOptions?: string | DecryptOptions
): DecryptOptions {
  if (typeof keyHexOrOptions === "string") {
    return { keyHex: keyHexOrOptions };
  }
  return keyHexOrOptions ?? {};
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

function buildVersionedAad(version: string, aad?: string): Buffer {
  return Buffer.from(aad ? `${version}|${aad}` : `${version}|`, "utf8");
}

export function buildMilestoneHandoverAad(milestoneId: string): string {
  const normalized = milestoneId.trim();
  if (!normalized) {
    throw new Error("milestoneId is required for handover AAD");
  }
  return `hira:handover:milestone:${normalized}`;
}

export function buildSubmissionMasterAad(submissionId: string): string {
  const normalized = submissionId.trim();
  if (!normalized) {
    throw new Error("submissionId is required for submission master AAD");
  }
  return `hira:submission-master:submission:${normalized}`;
}

export function encryptHandover(
  plaintext: string,
  keyHexOrOptions?: string | EncryptOptions
): EncryptedPayload {
  const options = normalizeEncryptOptions(keyHexOrOptions);
  const { key, version } = resolveEncryptKey(options);
  const iv = randomBytes(IV_BYTE_LENGTH);
  const cipher = createCipheriv(AES_ALGORITHM, key, iv);
  cipher.setAAD(buildVersionedAad(version, options.aad));

  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return {
    ciphertext: `${version}:${encrypted.toString("hex")}`,
    iv: iv.toString("hex"),
    authTag: authTag.toString("hex"),
    keyVersion: version,
  };
}

export function decryptHandover(
  payload: EncryptedPayload,
  keyHexOrOptions?: string | DecryptOptions
): string {
  const options = normalizeDecryptOptions(keyHexOrOptions);
  const iv = decodeHex(payload.iv, "iv", IV_BYTE_LENGTH);
  const authTag = decodeHex(payload.authTag, "authTag", AUTH_TAG_BYTE_LENGTH);

  const hasVersionSeparator = payload.ciphertext.includes(":");
  if (hasVersionSeparator) {
    const match = VERSIONED_CIPHERTEXT_REGEX.exec(payload.ciphertext);
    if (!match) {
      throw new Error("Invalid versioned ciphertext format");
    }
    const version = match[1]!;
    const rawCiphertextHex = match[2]!;
    const key = resolveDecryptKey(version, options.keyHex);
    const ciphertext = decodeHex(rawCiphertextHex, "ciphertext");

    const decipher = createDecipheriv(AES_ALGORITHM, key, iv);
    decipher.setAAD(buildVersionedAad(version, options.aad));
    decipher.setAuthTag(authTag);

    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]);
    return decrypted.toString("utf8");
  }

  // Legacy unversioned raw-hex payload (pre-AAD).
  // Note: Versioned ciphertexts cannot be downgraded by stripping the prefix because
  // their GCM tag authenticates `${version}|${aad}` rather than empty AAD.
  if (options.aad && !options.allowLegacyUnbound) {
    throw new Error(
      "Legacy unversioned ciphertext is not bound to the required AAD"
    );
  }

  const key = resolveDecryptKey(null, options.keyHex);
  const ciphertext = decodeHex(payload.ciphertext, "ciphertext");
  const decipher = createDecipheriv(AES_ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function reencryptHandover(
  payload: EncryptedPayload,
  fromOptions: DecryptOptions,
  toOptions: EncryptOptions
): EncryptedPayload {
  const plaintext = decryptHandover(payload, fromOptions);
  return encryptHandover(plaintext, toOptions);
}

export function sha256Hex(input: string | Uint8Array): string {
  return createHash("sha256").update(input).digest("hex");
}

export const HANDOVER_PROOF_HEADER = "x-hira-handover-proof";

export interface HandoverProofClaims {
  readonly slug: string;
  readonly milestoneId: string;
  readonly senderAddress: string;
  readonly sourceTxHash: string;
}

function buildHandoverProofPayload(claims: HandoverProofClaims): string {
  return [
    "hira:handover-proof:v1",
    claims.slug.trim(),
    claims.milestoneId.trim(),
    claims.senderAddress.trim().toLowerCase(),
    claims.sourceTxHash.trim().toLowerCase(),
  ].join("|");
}

export function createHandoverProofToken(
  claims: HandoverProofClaims,
  options?: { readonly keyHex?: string; readonly keyVersion?: string }
): string {
  const { key, version } = resolveEncryptKey(options);
  const digest = createHmac("sha256", key)
    .update(buildHandoverProofPayload(claims), "utf8")
    .digest("hex");
  return `${version}:${digest}`;
}

export function tryCreateHandoverProofToken(
  claims: HandoverProofClaims,
  options?: { readonly keyHex?: string; readonly keyVersion?: string }
): string | undefined {
  try {
    return createHandoverProofToken(claims, options);
  } catch {
    return undefined;
  }
}

export function verifyHandoverProofToken(
  token: string | null | undefined,
  claims: HandoverProofClaims,
  options?: { readonly keyHex?: string }
): boolean {
  if (!token) return false;
  const trimmed = token.trim();
  const match = VERSIONED_CIPHERTEXT_REGEX.exec(trimmed);
  if (!match) return false;

  const version = match[1]!;
  const providedHex = match[2]!;
  if (providedHex.length !== 64) return false;

  try {
    const key = resolveDecryptKey(version, options?.keyHex);
    const expected = createHmac("sha256", key)
      .update(buildHandoverProofPayload(claims), "utf8")
      .digest();
    const provided = Buffer.from(providedHex, "hex");
    if (expected.length !== provided.length) return false;
    return timingSafeEqual(expected, provided);
  } catch {
    return false;
  }
}
