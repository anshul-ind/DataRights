import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";

import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "../../apps/api/src/app";
import type { Database } from "@datarights/database";
import * as schema from "../../packages/database/src/schema.js";

import { applyMigrations } from "../helpers/apply-schema-pglite";

function sha256Hex(data: Buffer): string {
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

describe("Phase C World ID: verify, replay gate, upload gate", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let pglite: PGlite;
  let db: Database;
  let storageDir: string;
  let uploadDir: string;

  const chunkSize = 256 * 1024;

  beforeAll(async () => {
    storageDir = mkdtempSync(path.join(tmpdir(), "datarights-phasec-storage-"));
    uploadDir = mkdtempSync(path.join(tmpdir(), "datarights-phasec-uploads-"));

    process.env.NODE_ENV = "test";
    process.env.JWT_SECRET = "phase-c-test-secret-minimum-32-characters!!!";
    process.env.DATABASE_URL = "postgresql://unused";
    process.env.API_PORT = "3001";
    process.env.API_HOST = "127.0.0.1";
    process.env.AUTH_RATE_LIMIT_PER_MINUTE = "1000";
    process.env.STORAGE_PROVIDER = "local";
    process.env.ASSET_STORAGE_DIR = storageDir;
    process.env.ASSET_UPLOAD_TMP_DIR = uploadDir;
    process.env.ASSET_KEK = "b".repeat(64);
    process.env.ASSET_KEK_VERSION = "1";
    process.env.ASSET_CHUNK_SIZE = String(chunkSize);
    process.env.ASSET_MAX_CHUNK_SIZE = String(1024 * 1024);
    process.env.ASSET_MAX_BYTES = String(10 * 1024 * 1024);
    process.env.WORLD_ID_SIMULATE_VERIFY = "true";
    process.env.WORLD_ID_APP_ID = "app_test_phase_c";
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
    const body = JSON.parse(res.body) as { accessToken: string; user: { id: string } };
    const cookies = setCookiesOf(res);
    const accessCookie = cookieValue(cookies, "dr_access");
    expect(accessCookie).toBeTruthy();
    return {
      user: body.user,
      bearer: `Bearer ${body.accessToken}`,
      cookie: `dr_access=${accessCookie}`,
    };
  }

  it("returns 403 verification_required for asset upload before World ID", async () => {
    const session = await register("phase-c-noverify@example.com");
    const payload = Buffer.alloc(1024, 7);

    const res = await app.inject({
      method: "POST",
      url: "/v1/assets/upload-sessions",
      headers: { authorization: session.bearer },
      payload: {
        assetType: "image",
        mimeType: "image/png",
        originalFilename: "x.png",
        sizeBytes: payload.byteLength,
        checksumSha256: sha256Hex(payload),
        chunkSize,
      },
    });
    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.body)).toMatchObject({
      error: { code: "verification_required" },
    });
  });

  it("accepts upload after successful simulated World ID verification", async () => {
    const session = await register("phase-c-verified@example.com");
    const nullifierSuffix = session.user.id.replace(/-/g, "").slice(0, 16);

    const verifyRes = await app.inject({
      method: "POST",
      url: "/v1/world-id/verify",
      headers: { cookie: session.cookie },
      payload: {
        nullifier_hash: `0x${nullifierSuffix.padEnd(64, "c")}`,
        merkle_root:
          "0x2264a66d162d7893e12ea8e3c072c51e785bc085ad655f64c10c1a61e00f0bc2",
        proof: "simulated_valid_proof",
        verification_level: "device",
      },
    });
    expect(verifyRes.statusCode).toBe(200);

    const newCookie = cookieValue(setCookiesOf(verifyRes), "dr_access");
    expect(newCookie).toBeTruthy();

    const payload = Buffer.alloc(1024, 9);
    const up = await app.inject({
      method: "POST",
      url: "/v1/assets/upload-sessions",
      headers: { cookie: `dr_access=${newCookie}` },
      payload: {
        assetType: "image",
        mimeType: "image/png",
        originalFilename: "ok.png",
        sizeBytes: payload.byteLength,
        checksumSha256: sha256Hex(payload),
        chunkSize,
      },
    });
    expect(up.statusCode).toBe(201);
  });

  it("rejects replay of the same nullifier for another user", async () => {
    const sharedNullifier =
      "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

    const first = await register("phase-c-replay-a@example.com");
    const v1 = await app.inject({
      method: "POST",
      url: "/v1/world-id/verify",
      headers: { cookie: first.cookie },
      payload: {
        nullifier_hash: sharedNullifier,
        merkle_root:
          "0x2264a66d162d7893e12ea8e3c072c51e785bc085ad655f64c10c1a61e00f0bc2",
        proof: "simulated_valid_proof",
        verification_level: "device",
      },
    });
    expect(v1.statusCode).toBe(200);

    const second = await register("phase-c-replay-b@example.com");
    const v2 = await app.inject({
      method: "POST",
      url: "/v1/world-id/verify",
      headers: { cookie: second.cookie },
      payload: {
        nullifier_hash: sharedNullifier,
        merkle_root:
          "0x2264a66d162d7893e12ea8e3c072c51e785bc085ad655f64c10c1a61e00f0bc2",
        proof: "simulated_valid_proof",
        verification_level: "device",
      },
    });
    expect(v2.statusCode).toBe(409);
    expect(JSON.parse(v2.body)).toMatchObject({
      error: { code: "world_id_replay" },
    });
  });
});
