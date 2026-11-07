import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";

import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "../../apps/api/src/app";
import { flushPendingInlineAnalysisJobs } from "../../apps/api/src/services/analysis-queue.js";
import {
  assetObjects,
  assets,
  submissions,
} from "../../packages/database/src/index.js";
import * as schema from "../../packages/database/src/schema.js";
import type { Database } from "@datarights/database";

import { applyMigrations } from "../helpers/apply-schema-pglite";

const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

function pngPayload(size: number): Buffer {
  const buffer = Buffer.alloc(size);
  PNG_1X1.copy(buffer, 0);
  for (let index = PNG_1X1.length; index < size; index += 1) {
    buffer[index] = index % 251;
  }
  return buffer;
}

function sha256(data: Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

type InjectResponse = {
  headers: Record<string, string | string[] | undefined>;
};

function setCookiesOf(res: InjectResponse): string[] {
  const raw = res.headers["set-cookie"];
  if (!raw) {
    return [];
  }
  return Array.isArray(raw) ? raw : [raw];
}

function cookieValue(setCookies: string[], name: string): string | null {
  for (const line of setCookies) {
    const prefix = `${name}=`;
    if (line.startsWith(prefix)) {
      const value = line.slice(prefix.length).split(";")[0];
      return value ?? null;
    }
  }
  return null;
}

describe("Phase B assets: chunked upload, envelope encryption, integrity", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let pglite: PGlite;
  let db: Database;
  let storageDir: string;
  let uploadDir: string;

  const chunkSize = 256 * 1024;

  beforeAll(async () => {
    storageDir = mkdtempSync(path.join(tmpdir(), "datarights-storage-"));
    uploadDir = mkdtempSync(path.join(tmpdir(), "datarights-uploads-"));

    process.env.NODE_ENV = "test";
    process.env.JWT_SECRET = "phase-b-test-secret-minimum-32-characters!!";
    process.env.DATABASE_URL = "postgresql://unused";
    process.env.API_PORT = "3001";
    process.env.API_HOST = "127.0.0.1";
    process.env.AUTH_RATE_LIMIT_PER_MINUTE = "1000";
    process.env.STORAGE_PROVIDER = "local";
    process.env.ASSET_STORAGE_DIR = storageDir;
    process.env.ASSET_UPLOAD_TMP_DIR = uploadDir;
    process.env.ASSET_KEK = "a".repeat(64);
    process.env.ASSET_KEK_VERSION = "1";
    process.env.ASSET_CHUNK_SIZE = String(chunkSize);
    process.env.ASSET_MAX_CHUNK_SIZE = String(1024 * 1024);
    process.env.ASSET_MAX_BYTES = String(10 * 1024 * 1024);
    process.env.WORLD_ID_SIMULATE_VERIFY = "true";
    process.env.WORLD_ID_APP_ID = "app_test_phase_b";
    process.env.WORLD_ID_ACTION = "contributor-verify";

    pglite = new PGlite();
    await applyMigrations(pglite);
    db = drizzle(pglite, { schema }) as Database;

    app = await buildApp({ db, logger: false });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    await pglite.close();
    rmSync(storageDir, { recursive: true, force: true });
    rmSync(uploadDir, { recursive: true, force: true });
  });

  async function register(email: string) {
    const res = await app.inject({
      method: "POST",
      url: "/v1/auth/register",
      payload: { email, password: "password123" },
    });
    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.body) as {
      accessToken: string;
      user: { id: string };
    };
    const cookies = setCookiesOf(res);
    const accessCookie = cookieValue(cookies, "dr_access");
    expect(accessCookie).toBeTruthy();

    const nullifierSuffix = body.user.id.replace(/-/g, "").slice(0, 16);
    const verifyRes = await app.inject({
      method: "POST",
      url: "/v1/world-id/verify",
      headers: { cookie: `dr_access=${accessCookie}` },
      payload: {
        nullifier_hash: `0x${nullifierSuffix.padEnd(64, "a")}`,
        merkle_root:
          "0x2264a66d162d7893e12ea8e3c072c51e785bc085ad655f64c10c1a61e00f0bc2",
        proof: "simulated_valid_proof",
        verification_level: "device",
      },
    });
    expect(verifyRes.statusCode).toBe(200);
    const verifyCookies = setCookiesOf(verifyRes);
    const verifiedAccess = cookieValue(verifyCookies, "dr_access");
    expect(verifiedAccess).toBeTruthy();

    return {
      ...body,
      cookies,
      auth: {
        authorization: `Bearer ${verifiedAccess}`,
        cookie: `dr_access=${verifiedAccess}`,
      },
    };
  }

  async function createSession(
    auth: Record<string, string>,
    payload: Buffer,
    overrides: Record<string, unknown> = {},
  ) {
    const res = await app.inject({
      method: "POST",
      url: "/v1/assets/upload-sessions",
      headers: auth,
      payload: {
        assetType: "image",
        mimeType: "image/png",
        originalFilename: "photo.png",
        sizeBytes: payload.byteLength,
        checksumSha256: sha256(payload),
        chunkSize,
        ...overrides,
      },
    });
    return res;
  }

  async function uploadChunk(
    auth: Record<string, string>,
    uploadId: string,
    index: number,
    data: Buffer,
    checksum = sha256(data),
  ) {
    return app.inject({
      method: "PUT",
      url: `/v1/assets/upload-sessions/${uploadId}/chunks/${index}`,
      headers: {
        ...auth,
        "content-type": "application/octet-stream",
        "x-chunk-sha256": checksum,
      },
      payload: data,
    });
  }

  it("uploads in chunks, encrypts at rest, and retrieves identical bytes", async () => {
    const user = await register("phase-b-owner@example.com");
    const payload = pngPayload(chunkSize * 1 + 40_000);
    const sessionRes = await createSession(user.auth, payload);
    expect(sessionRes.statusCode).toBe(201);

    const session = JSON.parse(sessionRes.body) as {
      uploadId: string;
      assetId: string;
      chunkSize: number;
      totalChunks: number;
    };
    expect(session.chunkSize).toBe(chunkSize);
    expect(session.totalChunks).toBe(2);

    const first = await uploadChunk(
      user.auth,
      session.uploadId,
      0,
      payload.subarray(0, chunkSize),
    );
    expect(first.statusCode).toBe(200);
    expect(JSON.parse(first.body)).toMatchObject({
      received: 1,
      totalChunks: 2,
      index: 0,
    });

    const second = await uploadChunk(
      user.auth,
      session.uploadId,
      1,
      payload.subarray(chunkSize),
    );
    expect(second.statusCode).toBe(200);

    const complete = await app.inject({
      method: "POST",
      url: `/v1/assets/upload-sessions/${session.uploadId}/complete`,
      headers: user.auth,
    });
    expect(complete.statusCode).toBe(201);

    for (let i = 0; i < 200; i++) {
      await flushPendingInlineAnalysisJobs();
      const [row] = await db
        .select({ status: assets.status })
        .from(assets)
        .where(eq(assets.id, session.assetId));
      if (row?.status === "ready") {
        break;
      }
      await new Promise((r) => setTimeout(r, 15));
    }

    const body = JSON.parse(complete.body) as {
      asset: {
        id: string;
        status: string;
        checksumSha256: string;
        object: {
          provider: string;
          rootHash: string;
          encryptionAlgorithm: string;
          keyVersion: number;
          byteSize: number;
          verifiedAt: string | null;
        };
      };
    };
    expect(body.asset.id).toBe(session.assetId);
    expect(body.asset.status).toBe("uploaded");

    const [assetAfterPipeline] = await db
      .select()
      .from(assets)
      .where(eq(assets.id, session.assetId));
    expect(assetAfterPipeline?.status).toBe("ready");

    const subs = await db
      .select()
      .from(submissions)
      .where(eq(submissions.assetId, session.assetId));
    expect(subs).toHaveLength(1);
    expect(subs[0]?.status).toBe("needs_review");
    expect(body.asset.checksumSha256).toBe(sha256(payload));
    expect(body.asset.object.provider).toBe("local");
    expect(body.asset.object.rootHash).toMatch(/^0x[0-9a-f]{64}$/);
    expect(body.asset.object.encryptionAlgorithm).toBe("aes-256-gcm");
    expect(body.asset.object.keyVersion).toBe(1);
    expect(body.asset.object.verifiedAt).not.toBeNull();

    // No key material may cross the API boundary.
    expect(complete.body).not.toMatch(
      /wrappedDek|wrapped_dek|dekWrap|fileIv|fileAuthTag|ASSET_KEK/i,
    );

    const retrieved = await app.assetService.retrieveAssetBytes(
      session.assetId,
    );
    expect(sha256(retrieved.bytes)).toBe(sha256(payload));
    expect(retrieved.bytes.equals(payload)).toBe(true);

    const [object] = await db
      .select()
      .from(assetObjects)
      .where(eq(assetObjects.assetId, session.assetId));
    expect(object).toBeDefined();
    expect(object.wrappedDek.length).toBeGreaterThan(0);

    const onDisk = readFileSync(path.join(storageDir, object.objectKey));
    expect(onDisk.equals(payload)).toBe(false);
    expect(onDisk.subarray(0, 8).equals(PNG_1X1.subarray(0, 8))).toBe(false);

    // The plaintext temp chunks are gone after completion.
    const sessionDir = path.join(uploadDir, session.uploadId);
    expect(() => readFileSync(path.join(sessionDir, "manifest.json"))).toThrow();
  });

  it("rejects a tampered payload whose checksum does not match", async () => {
    const user = await register("phase-b-tamper@example.com");
    const original = pngPayload(chunkSize + 1234);
    const tampered = Buffer.from(original);
    tampered[Math.floor(tampered.length / 2)] ^= 0xff;

    const sessionRes = await createSession(user.auth, original);
    expect(sessionRes.statusCode).toBe(201);
    const session = JSON.parse(sessionRes.body) as { uploadId: string; assetId: string };

    expect(
      (
        await uploadChunk(
          user.auth,
          session.uploadId,
          0,
          tampered.subarray(0, chunkSize),
        )
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await uploadChunk(
          user.auth,
          session.uploadId,
          1,
          tampered.subarray(chunkSize),
        )
      ).statusCode,
    ).toBe(200);

    const complete = await app.inject({
      method: "POST",
      url: `/v1/assets/upload-sessions/${session.uploadId}/complete`,
      headers: user.auth,
    });
    expect(complete.statusCode).toBe(422);
    expect(JSON.parse(complete.body)).toMatchObject({
      error: { code: "checksum_mismatch" },
    });

    const [asset] = await db
      .select()
      .from(assets)
      .where(eq(assets.id, session.assetId));
    expect(asset.status).toBe("rejected");

    const objects = await db
      .select()
      .from(assetObjects)
      .where(eq(assetObjects.assetId, session.assetId));
    expect(objects).toHaveLength(0);
  });

  it("rejects a chunk whose x-chunk-sha256 does not match its bytes", async () => {
    const user = await register("phase-b-bad-chunk@example.com");
    const payload = pngPayload(chunkSize);
    const sessionRes = await createSession(user.auth, payload);
    const session = JSON.parse(sessionRes.body) as { uploadId: string };

    const res = await uploadChunk(
      user.auth,
      session.uploadId,
      0,
      payload,
      "0".repeat(64),
    );
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body)).toMatchObject({
      error: { code: "chunk_checksum_mismatch" },
    });

    const missing = await app.inject({
      method: "POST",
      url: `/v1/assets/upload-sessions/${session.uploadId}/complete`,
      headers: user.auth,
    });
    expect(missing.statusCode).toBe(409);
    expect(JSON.parse(missing.body)).toMatchObject({
      error: { code: "upload_incomplete" },
    });
  });

  it("isolates assets by contributor and analyzes without releasing keys", async () => {
    const owner = await register("phase-b-isolation-owner@example.com");
    const stranger = await register("phase-b-isolation-stranger@example.com");
    const payload = pngPayload(chunkSize);
    const sessionRes = await createSession(owner.auth, payload);
    const session = JSON.parse(sessionRes.body) as { uploadId: string };

    expect(
      (
        await uploadChunk(
          owner.auth,
          session.uploadId,
          0,
          payload.subarray(0, chunkSize),
        )
      ).statusCode,
    ).toBe(200);

    const complete = await app.inject({
      method: "POST",
      url: `/v1/assets/upload-sessions/${session.uploadId}/complete`,
      headers: owner.auth,
    });
    expect(complete.statusCode).toBe(201);
    await flushPendingInlineAnalysisJobs();
    const { asset } = JSON.parse(complete.body) as { asset: { id: string } };

    const guest = await app.inject({
      method: "GET",
      url: `/v1/assets/${asset.id}`,
    });
    expect(guest.statusCode).toBe(401);

    const crossUser = await app.inject({
      method: "GET",
      url: `/v1/assets/${asset.id}`,
      headers: stranger.auth,
    });
    expect(crossUser.statusCode).toBe(404);

    const crossAnalyze = await app.inject({
      method: "POST",
      url: `/v1/assets/${asset.id}/analyze`,
      headers: stranger.auth,
    });
    expect(crossAnalyze.statusCode).toBe(404);

    const analysis = await app.inject({
      method: "POST",
      url: `/v1/assets/${asset.id}/analyze`,
      headers: owner.auth,
    });
    expect(analysis.statusCode).toBe(200);
    const parsed = JSON.parse(analysis.body) as {
      analysis: {
        assetType: string;
        detectedMimeType: string;
        width: number;
        height: number;
        verdict: string;
      };
    };
    expect(parsed.analysis).toMatchObject({
      assetType: "image",
      detectedMimeType: "image/png",
      width: 1,
      height: 1,
      verdict: "pass",
    });
    expect(analysis.body).not.toMatch(
      /wrappedDek|wrapped_dek|dekWrap|fileIv|fileAuthTag|ASSET_KEK/i,
    );
  });

  it("provider is local", () => {
    expect(app.assetService.provider).toBe("local");
  });
});
