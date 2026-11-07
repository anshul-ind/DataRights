import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";

import {
  assetObjects,
  assets,
  type Database,
} from "@datarights/database";
import type { ApiEnv } from "@datarights/shared";

import {
  decryptEnvelope,
  encryptEnvelope,
  parseKek,
  sha256Hex,
} from "../lib/asset-crypto.js";
import { writeAuditLog } from "./audit-service.js";
import {
  createAnalyzerRegistry,
  UnsupportedAssetTypeError,
  type AnalyzerResult,
  type AnalyzerRegistry,
} from "./analyzers/index.js";
import {
  createStorageAdapter,
  type StorageAdapter,
} from "./storage/index.js";
import { startSubmissionAfterUpload } from "./submission-pipeline.js";
import {
  UploadSessionError,
  UploadSessionStore,
  type UploadManifest,
} from "./upload-session-store.js";

const CHECKSUM_RE = /^[0-9a-f]{64}$/i;
const MIN_CHUNK_BYTES = 256 * 1024;

export type AssetServiceErrorCode =
  | "validation_error"
  | "not_found"
  | "upload_session_not_found"
  | "upload_session_expired"
  | "upload_incomplete"
  | "chunk_checksum_mismatch"
  | "checksum_mismatch"
  | "upload_conflict"
  | "unsupported_asset_type"
  | "object_not_found"
  | "integrity_failure"
  | "encryption_not_configured";

export class AssetServiceError extends Error {
  constructor(
    message: string,
    readonly code: AssetServiceErrorCode,
    readonly statusCode: number,
  ) {
    super(message);
    this.name = "AssetServiceError";
  }
}

export type CreateUploadSessionInput = {
  contributorUserId: string;
  assetType: string;
  mimeType: string;
  originalFilename?: string | null;
  sizeBytes: number;
  checksumSha256: string;
  chunkSize?: number;
};

export type UploadSessionView = {
  uploadId: string;
  assetId: string;
  chunkSize: number;
  totalChunks: number;
  expiresAt: string;
};

export type AssetObjectView = {
  provider: string;
  rootHash: string | null;
  encryptionAlgorithm: string;
  keyVersion: number;
  byteSize: number;
  verifiedAt: Date | null;
};

export type AssetView = {
  id: string;
  assetType: string;
  mimeType: string;
  originalFilename: string | null;
  sizeBytes: number;
  checksumSha256: string;
  status: string;
  createdAt: Date;
  updatedAt: Date;
  object: AssetObjectView | null;
};

type AssetRow = typeof assets.$inferSelect;
type AssetObjectRow = typeof assetObjects.$inferSelect;

export type AssetService = ReturnType<typeof createAssetService>;

export function createAssetService(options: {
  db: Database;
  config: ApiEnv;
}) {
  const { db, config } = options;
  const storage: StorageAdapter = createStorageAdapter(config);
  const sessions = new UploadSessionStore(config.ASSET_UPLOAD_TMP_DIR);
  const analyzers: AnalyzerRegistry = createAnalyzerRegistry();
  let kek: Buffer | null = null;

  function getKek(): Buffer {
    if (kek) {
      return kek;
    }
    if (!config.ASSET_KEK) {
      throw new AssetServiceError(
        "ASSET_KEK is not configured; uploads cannot be encrypted",
        "encryption_not_configured",
        503,
      );
    }
    kek = parseKek(config.ASSET_KEK);
    return kek;
  }

  async function createUploadSession(
    input: CreateUploadSessionInput,
  ): Promise<UploadSessionView> {
    const checksum = input.checksumSha256.toLowerCase();
    if (!CHECKSUM_RE.test(checksum)) {
      throw new AssetServiceError(
        "checksumSha256 must be a 64-character SHA-256 hex digest",
        "validation_error",
        400,
      );
    }
    if (!Number.isSafeInteger(input.sizeBytes) || input.sizeBytes <= 0) {
      throw new AssetServiceError(
        "sizeBytes must be a positive integer",
        "validation_error",
        400,
      );
    }
    if (input.sizeBytes > config.ASSET_MAX_BYTES) {
      throw new AssetServiceError(
        `sizeBytes exceeds the ${config.ASSET_MAX_BYTES} byte limit`,
        "validation_error",
        400,
      );
    }

    const chunkSize = input.chunkSize ?? config.ASSET_CHUNK_SIZE;
    if (
      !Number.isSafeInteger(chunkSize) ||
      chunkSize < MIN_CHUNK_BYTES ||
      chunkSize > config.ASSET_MAX_CHUNK_SIZE
    ) {
      throw new AssetServiceError(
        `chunkSize must be between ${MIN_CHUNK_BYTES} and ${config.ASSET_MAX_CHUNK_SIZE} bytes`,
        "validation_error",
        400,
      );
    }

    const [asset] = await db
      .insert(assets)
      .values({
        contributorUserId: input.contributorUserId,
        assetType: input.assetType as AssetRow["assetType"],
        mimeType: input.mimeType,
        originalFilename: input.originalFilename ?? null,
        sizeBytes: input.sizeBytes,
        checksumSha256: checksum,
        status: "pending_upload",
      })
      .returning();

    const uploadId = asset.id;
    const createdAt = new Date();
    const expiresAt = new Date(
      createdAt.getTime() + config.ASSET_UPLOAD_SESSION_TTL_SECONDS * 1000,
    );
    const totalChunks = Math.ceil(input.sizeBytes / chunkSize);

    const manifest: UploadManifest = {
      uploadId,
      assetId: asset.id,
      contributorUserId: input.contributorUserId,
      assetType: input.assetType,
      mimeType: input.mimeType,
      originalFilename: input.originalFilename ?? null,
      sizeBytes: input.sizeBytes,
      checksumSha256: checksum,
      chunkSize,
      totalChunks,
      createdAt: createdAt.toISOString(),
      expiresAt: expiresAt.toISOString(),
    };

    try {
      await sessions.create(manifest);
    } catch (error) {
      await db
        .update(assets)
        .set({ status: "rejected", updatedAt: new Date() })
        .where(eq(assets.id, asset.id));
      throw error;
    }

    await writeAuditLog(db, {
      actorUserId: input.contributorUserId,
      action: "asset.upload.started",
      resourceType: "asset",
      resourceId: asset.id,
      metadata: {
        assetType: input.assetType,
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes,
        totalChunks,
      },
    });

    return {
      uploadId,
      assetId: asset.id,
      chunkSize,
      totalChunks,
      expiresAt: expiresAt.toISOString(),
    };
  }

  async function storeChunk(params: {
    contributorUserId: string;
    uploadId: string;
    index: number;
    data: Buffer;
    chunkChecksumSha256: string;
  }): Promise<{ received: number; totalChunks: number; index: number }> {
    const manifest = await loadSession(params.uploadId, params.contributorUserId);

    if (!Number.isInteger(params.index) || params.index < 0) {
      throw new AssetServiceError("Invalid chunk index", "validation_error", 400);
    }
    if (params.index >= manifest.totalChunks) {
      throw new AssetServiceError(
        `Chunk index ${params.index} is outside 0..${manifest.totalChunks - 1}`,
        "validation_error",
        400,
      );
    }

    const expectedSize =
      params.index === manifest.totalChunks - 1
        ? manifest.sizeBytes - manifest.chunkSize * params.index
        : manifest.chunkSize;
    if (params.data.byteLength !== expectedSize) {
      throw new AssetServiceError(
        `Chunk ${params.index} has ${params.data.byteLength} bytes, expected ${expectedSize}`,
        "validation_error",
        400,
      );
    }

    const declared = params.chunkChecksumSha256.toLowerCase();
    if (!CHECKSUM_RE.test(declared)) {
      throw new AssetServiceError(
        "x-chunk-sha256 must be a 64-character SHA-256 hex digest",
        "validation_error",
        400,
      );
    }
    const actual = sha256Hex(params.data);
    if (actual !== declared) {
      throw new AssetServiceError(
        "Chunk checksum does not match x-chunk-sha256",
        "chunk_checksum_mismatch",
        400,
      );
    }

    await sessions.writeChunk(params.uploadId, params.index, params.data);
    const received = await sessions.receivedChunks(params.uploadId);

    return {
      received,
      totalChunks: manifest.totalChunks,
      index: params.index,
    };
  }

  async function completeUpload(params: {
    contributorUserId: string;
    uploadId: string;
  }): Promise<AssetView> {
    const manifest = await loadSession(params.uploadId, params.contributorUserId);
    getKek();

    const [claimed] = await db
      .update(assets)
      .set({ status: "scanning", updatedAt: new Date() })
      .where(
        and(
          eq(assets.id, manifest.assetId),
          eq(assets.status, "pending_upload"),
        ),
      )
      .returning();

    if (!claimed) {
      throw new AssetServiceError(
        "Upload is already being completed or is no longer pending",
        "upload_conflict",
        409,
      );
    }

    let plaintext: Buffer;
    try {
      plaintext = await sessions.assemble(params.uploadId, manifest);
    } catch (error) {
      await rejectAsset(manifest.assetId, "upload_incomplete");
      await sessions.remove(params.uploadId);
      throw toAssetError(error, "upload_incomplete");
    }

    const actualChecksum = sha256Hex(plaintext);
    if (actualChecksum !== manifest.checksumSha256) {
      await rejectAsset(manifest.assetId, "checksum_mismatch");
      await sessions.remove(params.uploadId);
      throw new AssetServiceError(
        "Uploaded bytes do not match the declared checksum",
        "checksum_mismatch",
        422,
      );
    }

    let encrypted;
    try {
      encrypted = encryptEnvelope(plaintext, getKek(), {
        assetId: manifest.assetId,
        keyVersion: config.ASSET_KEK_VERSION,
      });
    } catch (error) {
      await releaseAsset(manifest.assetId);
      throw error;
    }

    const objectKey = `assets/${manifest.assetId}/${randomUUID()}.enc`;
    let stored;
    try {
      stored = await storage.put({ objectKey, data: encrypted.ciphertext });
    } catch (error) {
      // Storage outage is retryable: return the asset to pending and keep chunks.
      await releaseAsset(manifest.assetId);
      throw new AssetServiceError(
        `Storage upload failed: ${(error as Error).message}`,
        "integrity_failure",
        502,
      );
    }

    try {
      await db.insert(assetObjects).values({
        assetId: manifest.assetId,
        provider: storage.provider,
        objectKey,
        rootHash: stored.rootHash,
        encryptionAlgorithm: encrypted.encryptionAlgorithm,
        keyVersion: encrypted.keyVersion,
        wrappedDek: encrypted.wrappedDek,
        dekWrapIv: encrypted.dekWrapIv,
        dekWrapAuthTag: encrypted.dekWrapAuthTag,
        fileIv: encrypted.fileIv,
        fileAuthTag: encrypted.fileAuthTag,
        checksumSha256: manifest.checksumSha256,
        byteSize: encrypted.ciphertext.byteLength,
      });
    } catch (error) {
      await rejectAsset(manifest.assetId, "object_persist_failed");
      throw error;
    }

    await db
      .update(assets)
      .set({ status: "uploaded", updatedAt: new Date() })
      .where(eq(assets.id, manifest.assetId));

    if (storage.provider === "local") {
      // Local storage is synchronous; prove read-back integrity immediately.
      try {
        await verifyObject(manifest.assetId);
      } catch (error) {
        await rejectAsset(manifest.assetId, "integrity_failure");
        await sessions.remove(params.uploadId);
        throw error;
      }
    }

    await sessions.remove(params.uploadId);

    await writeAuditLog(db, {
      actorUserId: params.contributorUserId,
      action: "asset.upload.completed",
      resourceType: "asset",
      resourceId: manifest.assetId,
      metadata: {
        provider: storage.provider,
        rootHash: stored.rootHash,
        keyVersion: encrypted.keyVersion,
        byteSize: encrypted.ciphertext.byteLength,
      },
    });

    try {
      await startSubmissionAfterUpload({
        db,
        config,
        assetService: {
          retrieveAssetBytes,
        },
        contributorUserId: params.contributorUserId,
        assetId: manifest.assetId,
      });
    } catch (error) {
      // Upload succeeded; submission/analysis enqueue is best-effort and retriable via admin.
      console.error("[asset] startSubmissionAfterUpload failed", error);
    }

    return getAssetForContributor(
      manifest.assetId,
      params.contributorUserId,
    );
  }

  async function cancelUpload(params: {
    contributorUserId: string;
    uploadId: string;
  }): Promise<void> {
    const manifest = await loadSession(params.uploadId, params.contributorUserId);
    await db.delete(assets).where(eq(assets.id, manifest.assetId));
    await sessions.remove(params.uploadId);
    await writeAuditLog(db, {
      actorUserId: params.contributorUserId,
      action: "asset.upload.cancelled",
      resourceType: "asset",
      resourceId: manifest.assetId,
    });
  }

  async function getAssetForContributor(
    assetId: string,
    contributorUserId: string,
  ): Promise<AssetView> {
    const [asset] = await db
      .select()
      .from(assets)
      .where(
        and(
          eq(assets.id, assetId),
          eq(assets.contributorUserId, contributorUserId),
        ),
      )
      .limit(1);

    if (!asset) {
      throw new AssetServiceError("Asset not found", "not_found", 404);
    }

    return serializeAsset(asset, await findObject(assetId));
  }

  /**
   * Internal read path. Not exposed as an HTTP download route: future phases
   * release bytes only through access grants. Verifies storage integrity and
   * the plaintext SHA-256 before returning anything.
   */
  async function retrieveAssetBytes(assetId: string): Promise<{
    bytes: Buffer;
    asset: AssetRow;
    object: AssetObjectRow;
  }> {
    const [asset] = await db
      .select()
      .from(assets)
      .where(eq(assets.id, assetId))
      .limit(1);
    if (!asset) {
      throw new AssetServiceError("Asset not found", "not_found", 404);
    }

    const object = await findObject(assetId);
    if (!object) {
      throw new AssetServiceError(
        "Asset has no stored object",
        "object_not_found",
        404,
      );
    }
    if (!object.rootHash) {
      throw new AssetServiceError(
        "Stored object has no root hash",
        "integrity_failure",
        500,
      );
    }

    let ciphertext: Buffer;
    try {
      ciphertext = await storage.get({
        objectKey: object.objectKey,
        rootHash: object.rootHash,
      });
    } catch (error) {
      throw new AssetServiceError(
        `Storage read failed: ${(error as Error).message}`,
        "integrity_failure",
        502,
      );
    }

    let plaintext: Buffer;
    try {
      plaintext = decryptEnvelope(
        ciphertext,
        {
          encryptionAlgorithm: object.encryptionAlgorithm,
          keyVersion: object.keyVersion,
          wrappedDek: object.wrappedDek,
          dekWrapIv: object.dekWrapIv,
          dekWrapAuthTag: object.dekWrapAuthTag,
          fileIv: object.fileIv,
          fileAuthTag: object.fileAuthTag,
        },
        getKek(),
        { assetId },
      );
    } catch (error) {
      throw new AssetServiceError(
        `Decryption failed: ${(error as Error).message}`,
        "integrity_failure",
        500,
      );
    }

    const actual = sha256Hex(plaintext);
    if (actual !== asset.checksumSha256) {
      throw new AssetServiceError(
        "Decrypted bytes do not match the stored checksum",
        "integrity_failure",
        500,
      );
    }

    await db
      .update(assetObjects)
      .set({ verifiedAt: new Date() })
      .where(eq(assetObjects.id, object.id));

    return { bytes: plaintext, asset, object };
  }

  async function verifyObject(assetId: string): Promise<void> {
    await retrieveAssetBytes(assetId);
  }

  async function analyzeAsset(params: {
    assetId: string;
    contributorUserId: string;
  }): Promise<AnalyzerResult> {
    const asset = await getAssetForContributor(
      params.assetId,
      params.contributorUserId,
    );
    const analyzer = (() => {
      try {
        return analyzers.get(asset.assetType);
      } catch (error) {
        if (error instanceof UnsupportedAssetTypeError) {
          throw new AssetServiceError(
            error.message,
            "unsupported_asset_type",
            415,
          );
        }
        throw error;
      }
    })();

    const { bytes } = await retrieveAssetBytes(params.assetId);
    const result = await analyzer.analyze({
      bytes,
      mimeType: asset.mimeType,
      filename: asset.originalFilename,
    });

    await writeAuditLog(db, {
      actorUserId: params.contributorUserId,
      action: "asset.analyzed",
      resourceType: "asset",
      resourceId: params.assetId,
      metadata: {
        analyzer: result.analyzer,
        analyzerVersion: result.analyzerVersion,
        verdict: result.verdict,
      },
    });

    return result;
  }

  async function loadSession(
    uploadId: string,
    contributorUserId: string,
  ): Promise<UploadManifest> {
    let manifest: UploadManifest;
    try {
      manifest = await sessions.readManifest(uploadId);
    } catch (error) {
      throw toAssetError(error, "upload_session_not_found");
    }

    if (manifest.contributorUserId !== contributorUserId) {
      // Do not reveal that another user's session exists.
      throw new AssetServiceError(
        "Upload session not found",
        "upload_session_not_found",
        404,
      );
    }

    if (Date.parse(manifest.expiresAt) <= Date.now()) {
      await rejectAsset(manifest.assetId, "upload_session_expired");
      await sessions.remove(uploadId);
      throw new AssetServiceError(
        "Upload session has expired",
        "upload_session_expired",
        410,
      );
    }

    return manifest;
  }

  async function findObject(
    assetId: string,
  ): Promise<AssetObjectRow | null> {
    const [object] = await db
      .select()
      .from(assetObjects)
      .where(eq(assetObjects.assetId, assetId))
      .limit(1);
    return object ?? null;
  }

  async function rejectAsset(assetId: string, reason: string) {
    await db
      .update(assets)
      .set({ status: "rejected", updatedAt: new Date() })
      .where(eq(assets.id, assetId));
    await writeAuditLog(db, {
      action: "asset.upload.rejected",
      resourceType: "asset",
      resourceId: assetId,
      metadata: { reason },
    });
  }

  async function releaseAsset(assetId: string) {
    await db
      .update(assets)
      .set({ status: "pending_upload", updatedAt: new Date() })
      .where(eq(assets.id, assetId));
  }

  return {
    provider: storage.provider,
    createUploadSession,
    storeChunk,
    completeUpload,
    cancelUpload,
    getAssetForContributor,
    retrieveAssetBytes,
    verifyObject,
    analyzeAsset,
    registeredAnalyzerTypes: () => analyzers.registeredTypes(),
  };
}

export function serializeAsset(
  asset: AssetRow,
  object: AssetObjectRow | null,
): AssetView {
  return {
    id: asset.id,
    assetType: asset.assetType,
    mimeType: asset.mimeType,
    originalFilename: asset.originalFilename,
    sizeBytes: asset.sizeBytes,
    checksumSha256: asset.checksumSha256,
    status: asset.status,
    createdAt: asset.createdAt,
    updatedAt: asset.updatedAt,
    object: object
      ? {
          provider: object.provider,
          rootHash: object.rootHash,
          encryptionAlgorithm: object.encryptionAlgorithm,
          keyVersion: object.keyVersion,
          byteSize: object.byteSize,
          verifiedAt: object.verifiedAt,
        }
      : null,
  };
}

function toAssetError(
  error: unknown,
  fallback: AssetServiceErrorCode,
): AssetServiceError {
  if (error instanceof AssetServiceError) {
    return error;
  }
  if (error instanceof UploadSessionError) {
    const map: Record<
      UploadSessionError["code"],
      { code: AssetServiceErrorCode; status: number }
    > = {
      not_found: { code: "upload_session_not_found", status: 404 },
      expired: { code: "upload_session_expired", status: 410 },
      invalid_chunk: { code: "validation_error", status: 400 },
      incomplete: { code: "upload_incomplete", status: 409 },
      checksum_mismatch: { code: "checksum_mismatch", status: 422 },
    };
    const mapped = map[error.code];
    return new AssetServiceError(error.message, mapped.code, mapped.status);
  }
  return new AssetServiceError(
    (error as Error).message || "Asset operation failed",
    fallback,
    500,
  );
}
