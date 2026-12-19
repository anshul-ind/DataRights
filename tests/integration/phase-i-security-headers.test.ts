import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "../../apps/api/src/app";
import * as schema from "../../packages/database/src/schema.js";
import type { Database } from "@datarights/database";

import { applyMigrations } from "../helpers/apply-schema-pglite";

describe("Phase I: API security headers", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    process.env.JWT_SECRET = "phase-i-headers-secret-minimum-32-characters";
    const pglite = new PGlite();
    await applyMigrations(pglite);
    app = await buildApp({
      db: drizzle(pglite, { schema }) as Database,
      logger: false,
    });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it("adds X-Frame-Options on /health", async () => {
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.headers["x-frame-options"]).toBe("DENY");
  });
});
