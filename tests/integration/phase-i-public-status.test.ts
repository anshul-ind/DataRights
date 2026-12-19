import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "../../apps/api/src/app";
import * as schema from "../../packages/database/src/schema.js";
import type { Database } from "@datarights/database";

import { applyMigrations } from "../helpers/apply-schema-pglite";

describe("Phase I: public integration status", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let pglite: PGlite;

  beforeAll(async () => {
    process.env.JWT_SECRET = "phase-i-test-secret-minimum-32-characters!!";
    process.env.DATABASE_URL = "postgresql://unused";
    pglite = new PGlite();
    await applyMigrations(pglite);
    app = await buildApp({
      db: drizzle(pglite, { schema }) as Database,
      logger: false,
    });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    await pglite.close();
  });

  it("returns known limitations without auth", async () => {
    const res = await app.inject({ method: "GET", url: "/v1/public/integration-status" });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as {
      knownLimitations: { liveLicensePurchaseHcsCheckout: string };
    };
    expect(body.knownLimitations.liveLicensePurchaseHcsCheckout).toBe("unverified");
  });
});
