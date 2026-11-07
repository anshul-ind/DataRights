import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const KEY_BYTES = 32;
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;

export type EnvelopeEncrypted = {
  ciphertext: Buffer;
  encryptionAlgorithm: typeof ALGORITHM;
  keyVersion: number;
  wrappedDek: string;
  dekWrapIv: string;
  dekWrapAuthTag: string;
  fileIv: string;
  fileAuthTag: string;
};

export type EnvelopeMaterial = {
  encryptionAlgorithm: string;
  keyVersion: number;
  wrappedDek: string;
  dekWrapIv: string;
  dekWrapAuthTag: string;
  fileIv: string;
  fileAuthTag: string;
};

/** SHA-256 of the exact bytes, lowercase hex (no prefix). */
export function sha256Hex(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

/**
 * AAD binds ciphertext and wrapped key to one asset + key version, so a wrapped
 * DEK copied onto another asset cannot decrypt.
 */
export function envelopeAad(assetId: string, keyVersion: number): Buffer {
  return Buffer.from(`datarights:asset:${assetId}:kek:v${keyVersion}`, "utf8");
}

/**
 * Parse a 32-byte KEK from either 64 hex characters or base64.
 * The KEK is never logged, persisted, or returned by an API.
 */
export function parseKek(raw: string): Buffer {
  const value = raw.trim();
  if (!value) {
    throw new Error("ASSET_KEK is not configured");
  }

  let key: Buffer;
  if (/^[0-9a-f]{64}$/i.test(value)) {
    key = Buffer.from(value, "hex");
  } else {
    key = Buffer.from(value, "base64");
  }

  if (key.length !== KEY_BYTES) {
    throw new Error(
      "ASSET_KEK must be 64 hex characters or base64 encoding of 32 bytes",
    );
  }
  return key;
}

/** Envelope-encrypt plaintext: file under a fresh DEK, DEK under the KEK. */
export function encryptEnvelope(
  plaintext: Buffer,
  kek: Buffer,
  options: { assetId: string; keyVersion: number },
): EnvelopeEncrypted {
  if (kek.length !== KEY_BYTES) {
    throw new Error("KEK must be 32 bytes");
  }

  const aad = envelopeAad(options.assetId, options.keyVersion);

  const dek = randomBytes(KEY_BYTES);
  const fileIv = randomBytes(IV_BYTES);
  const fileCipher = createCipheriv(ALGORITHM, dek, fileIv);
  fileCipher.setAAD(aad);
  const ciphertext = Buffer.concat([
    fileCipher.update(plaintext),
    fileCipher.final(),
  ]);
  const fileAuthTag = fileCipher.getAuthTag();

  const dekWrapIv = randomBytes(IV_BYTES);
  const wrapCipher = createCipheriv(ALGORITHM, kek, dekWrapIv);
  wrapCipher.setAAD(aad);
  const wrappedDek = Buffer.concat([wrapCipher.update(dek), wrapCipher.final()]);
  const dekWrapAuthTag = wrapCipher.getAuthTag();

  // Best-effort scrub of the plaintext DEK from process memory.
  dek.fill(0);

  return {
    ciphertext,
    encryptionAlgorithm: ALGORITHM,
    keyVersion: options.keyVersion,
    wrappedDek: wrappedDek.toString("base64"),
    dekWrapIv: dekWrapIv.toString("base64"),
    dekWrapAuthTag: dekWrapAuthTag.toString("base64"),
    fileIv: fileIv.toString("base64"),
    fileAuthTag: fileAuthTag.toString("base64"),
  };
}

/**
 * Reverse of {@link encryptEnvelope}. Throws when the KEK, AAD, ciphertext,
 * IV, or tag does not match; callers must treat that as an integrity failure.
 */
export function decryptEnvelope(
  ciphertext: Buffer,
  material: EnvelopeMaterial,
  kek: Buffer,
  options: { assetId: string },
): Buffer {
  if (kek.length !== KEY_BYTES) {
    throw new Error("KEK must be 32 bytes");
  }
  if (material.encryptionAlgorithm !== ALGORITHM) {
    throw new Error(`Unsupported encryption algorithm: ${material.encryptionAlgorithm}`);
  }

  const aad = envelopeAad(options.assetId, material.keyVersion);

  const wrapIv = decodeMaterial(material.dekWrapIv, "dekWrapIv");
  const wrapTag = decodeMaterial(material.dekWrapAuthTag, "dekWrapAuthTag");
  const wrappedDek = decodeMaterial(material.wrappedDek, "wrappedDek");
  assertLength(wrapIv, IV_BYTES, "dekWrapIv");
  assertLength(wrapTag, AUTH_TAG_BYTES, "dekWrapAuthTag");

  const unwrap = createDecipheriv(ALGORITHM, kek, wrapIv);
  unwrap.setAAD(aad);
  unwrap.setAuthTag(wrapTag);
  const dek = Buffer.concat([unwrap.update(wrappedDek), unwrap.final()]);

  try {
    const fileIv = decodeMaterial(material.fileIv, "fileIv");
    const fileTag = decodeMaterial(material.fileAuthTag, "fileAuthTag");
    assertLength(fileIv, IV_BYTES, "fileIv");
    assertLength(fileTag, AUTH_TAG_BYTES, "fileAuthTag");

    const decipher = createDecipheriv(ALGORITHM, dek, fileIv);
    decipher.setAAD(aad);
    decipher.setAuthTag(fileTag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } finally {
    dek.fill(0);
  }
}

function decodeMaterial(value: string, field: string): Buffer {
  const decoded = Buffer.from(value, "base64");
  if (decoded.length === 0) {
    throw new Error(`Invalid encrypted material: ${field}`);
  }
  return decoded;
}

function assertLength(value: Buffer, expected: number, field: string) {
  if (value.length !== expected) {
    throw new Error(`Invalid encrypted material length: ${field}`);
  }
}
