import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";

import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "../../apps/api/src/app";
import { flushPendingInlineAnalysisJobs } from "../../apps/api/src/services/analysis-queue.js";
import { aiAnalyses, assets, submissions, users } from "../../packages/database/src/index.js";
import * as schema from "../../packages/database/src/schema.js";
import type { Database } from "@datarights/database";

import { applyMigrations } from "../helpers/apply-schema-pglite";

const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

function sha256(data: Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

type InjectResponse = { headers: Record<string, string | string[] | undefined> };

function setCookiesOf(res: InjectResponse): string[] {
  const raw = res.headers["set-cookie"];
  if (!raw) {
    return [];
  }
  return Array.isArray(raw) ? raw : [raw];
}

function mergeCookieJar(
  ...responses: Array<{ headers: InjectResponse["headers"] }>
): string {
  const map = new Map<string, string>();
  for (const res of responses) {
    for (const line of setCookiesOf(res)) {
      const part = line.split(";")[0];
      const eqIdx = part.indexOf("=");
      if (eqIdx > 0) {
        map.set(part.slice(0, eqIdx), part.slice(eqIdx + 1));
      }
    }
  }
  return [...map.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}

describe("Phase D: AI job pipeline + admin review", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let pglite: PGlite;
  let db: Database;
  let storageDir: string;
  let uploadDir: string;

  const chunkSize = 256 * 1024;

  beforeAll(async () => {
    storageDir = mkdtempSync(path.join(tmpdir(), "datarights-phase-d-storage-"));
    uploadDir = mkdtempSync(path.join(tmpdir(), "datarights-phase-d-uploads-"));

    process.env.NODE_ENV = "test";
    process.env.JWT_SECRET = "phase-d-test-secret-minimum-32-characters!!!!";
    process.env.DATABASE_URL = "postgresql://unused";
    process.env.API_PORT = "3001";
    process.env.API_HOST = "127.0.0.1";
    process.env.AUTH_RATE_LIMIT_PER_MINUTE = "1000";
    process.env.STORAGE_PROVIDER = "local";
    process.env.ASSET_STORAGE_DIR = storageDir;
    process.env.ASSET_UPLOAD_TMP_DIR = uploadDir;
    process.env.ASSET_KEK = "c".repeat(64);
    process.env.ASSET_KEK_VERSION = "1";
    process.env.ASSET_CHUNK_SIZE = String(chunkSize);
    process.env.ASSET_MAX_CHUNK_SIZE = String(1024 * 1024);
    process.env.ASSET_MAX_BYTES = String(10 * 1024 * 1024);
    process.env.WORLD_ID_SIMULATE_VERIFY = "true";
    process.env.WORLD_ID_APP_ID = "app_test_phase_d";
    process.env.WORLD_ID_ACTION = "contributor-verify";
    process.env.AI_PROVIDER = "mock";
    process.env.AI_QUEUE_MODE = "inline";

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

  it("queues MOCK AI, then admin can approve", async () => {
    const reg = await app.inject({
      method: "POST",
      url: "/v1/auth/register",
      payload: { email: "phase-d-owner@example.com", password: "password123" },
    });
    expect(reg.statusCode).toBe(201);
    const regBody = JSON.parse(reg.body) as { user: { id: string } };
    const sessionCookies = mergeCookieJar(reg);

    const verifyRes = await app.inject({
      method: "POST",
      url: "/v1/world-id/verify",
      headers: { cookie: sessionCookies },
      payload: {
        nullifier_hash: `0x${"d".repeat(64)}`,
        merkle_root:
          "0x2264a66d162d7893e12ea8e3c072c51e785bc085ad655f64c10c1a61e00f0bc2",
        proof: "simulated_valid_proof",
        verification_level: "device",
      },
    });
    expect(verifyRes.statusCode).toBe(200);
    const verifiedCookie = mergeCookieJar(reg, verifyRes);

    const payload = PNG_1X1;
    const sessionRes = await app.inject({
      method: "POST",
      url: "/v1/assets/upload-sessions",
      headers: { cookie: verifiedCookie },
      payload: {
        assetType: "image",
        mimeType: "image/png",
        originalFilename: "dot.png",
        sizeBytes: payload.byteLength,
        checksumSha256: sha256(payload),
        chunkSize,
      },
    });
    expect(sessionRes.statusCode).toBe(201);
    const session = JSON.parse(sessionRes.body) as {
      uploadId: string;
      assetId: string;
    };

    const chunk = await app.inject({
      method: "PUT",
      url: `/v1/assets/upload-sessions/${session.uploadId}/chunks/0`,
      headers: {
        cookie: verifiedCookie,
        "content-type": "application/octet-stream",
        "x-chunk-sha256": sha256(payload),
      },
      payload,
    });
    expect(chunk.statusCode).toBe(200);

    const complete = await app.inject({
      method: "POST",
      url: `/v1/assets/upload-sessions/${session.uploadId}/complete`,
      headers: { cookie: verifiedCookie },
    });
    expect(complete.statusCode).toBe(201);

    await flushPendingInlineAnalysisJobs();

    const subs = await db
      .select()
      .from(submissions)
      .where(eq(submissions.assetId, session.assetId));
    expect(subs).toHaveLength(1);
    expect(subs[0]?.status).toBe("needs_review");

    const analyses = await db
      .select()
      .from(aiAnalyses)
      .where(eq(aiAnalyses.submissionId, subs[0]!.id));
    expect(analyses).toHaveLength(1);
    expect(analyses[0]?.status).toBe("completed");
    expect(analyses[0]?.report).toMatchObject({
      providerMode: "MOCK",
    });

    const [assetRow] = await db
      .select()
      .from(assets)
      .where(eq(assets.id, session.assetId));
    expect(assetRow?.status).toBe("ready");

    await db
      .update(users)
      .set({ platformRole: "platform_admin" })
      .where(eq(users.id, regBody.user.id));

    const refresh = await app.inject({
      method: "POST",
      url: "/v1/auth/refresh",
      headers: { cookie: verifiedCookie },
      payload: {},
    });
    expect(refresh.statusCode).toBe(200);
    const adminToken = JSON.parse(refresh.body) as { accessToken: string };

    const queue = await app.inject({
      method: "GET",
      url: "/v1/admin/review-queue",
      headers: { authorization: `Bearer ${adminToken.accessToken}` },
    });
    expect(queue.statusCode).toBe(200);
    const queueJson = JSON.parse(queue.body) as {
      items: Array<{ submission: { id: string } }>;
    };
    expect(queueJson.items.some((i) => i.submission.id === subs[0]!.id)).toBe(
      true,
    );

    const decide = await app.inject({
      method: "POST",
      url: `/v1/admin/submissions/${subs[0]!.id}/review`,
      headers: {
        authorization: `Bearer ${adminToken.accessToken}`,
        "content-type": "application/json",
      },
      payload: { decision: "approved", notes: "ok" },
    });
    expect(decide.statusCode).toBe(200);

    const [subAfter] = await db
      .select()
      .from(submissions)
      .where(eq(submissions.id, subs[0]!.id));
    expect(subAfter?.status).toBe("approved");

    const [assetAfter] = await db
      .select()
      .from(assets)
      .where(eq(assets.id, session.assetId));
    expect(assetAfter?.status).toBe("ready");
  });
});
