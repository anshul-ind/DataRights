import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "../../apps/api/src/app";
import { finalizeSuccessfulPurchase } from "../../apps/api/src/services/payment-finalize.js";
import {
  blockchainEvents,
  datasetLicenses,
  datasets,
  licenseTemplates,
  paymentIntents,
  purchases,
} from "../../packages/database/src/index.js";
import * as schema from "../../packages/database/src/schema.js";
import type { Database } from "@datarights/database";

import { applyMigrations } from "../helpers/apply-schema-pglite";

describe("Phase G: HCS license purchase recording", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let pglite: PGlite;
  let db: Database;

  beforeAll(async () => {
    process.env.NODE_ENV = "test";
    process.env.JWT_SECRET = "phase-g-test-secret-minimum-32-characters!!!!";
    process.env.DATABASE_URL = "postgresql://unused";
    process.env.HEDERA_HCS_SIMULATE = "true";
    process.env.HEDERA_TOPIC_ID = "0.0.424242";
    process.env.HEDERA_ACCOUNT_ID = "0.0.123";
    process.env.HEDERA_PRIVATE_KEY = "302e020100300506032b657004220420".padEnd(64, "a");

    pglite = new PGlite();
    await applyMigrations(pglite);
    db = drizzle(pglite, { schema }) as Database;
    app = await buildApp({ db, logger: false });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    await pglite.close();
  });

  it("records a confirmed blockchain event on successful purchase finalize", async () => {
    const lt = await db
      .select()
      .from(licenseTemplates)
      .where(eq(licenseTemplates.key, "standard-research-v1"))
      .limit(1);

    const [seller] = await db
      .insert(schema.users)
      .values({
        email: "hcs-seller@example.com",
        passwordHash: "x",
      })
      .returning();

    const [org] = await db
      .insert(schema.organizations)
      .values({ name: "HCS Org", slug: "hcs-org" })
      .returning();
    await db.insert(schema.organizationProfiles).values({
      organizationId: org!.id,
    });

    const [buyer] = await db
      .insert(schema.users)
      .values({
        email: "hcs-buyer@example.com",
        passwordHash: "x",
      })
      .returning();

    const [ds] = await db
      .insert(datasets)
      .values({
        slug: "hcs-ds",
        title: "HCS DS",
        status: "published",
        licenseTemplateId: lt[0]!.id,
        createdByUserId: seller!.id,
        priceCents: 300,
        publishedAt: new Date(),
      })
      .returning();

    const [dl] = await db
      .insert(datasetLicenses)
      .values({
        datasetId: ds!.id,
        licenseTemplateId: lt[0]!.id,
        version: 1,
        termsHash: "c".repeat(64),
        termsSnapshot: {},
      })
      .returning();

    const [purchase] = await db
      .insert(purchases)
      .values({
        organizationId: org!.id,
        datasetId: ds!.id,
        datasetLicenseId: dl!.id,
        purchasedByUserId: buyer!.id,
        status: "pending",
        priceCents: 300,
      })
      .returning();

    const [pi] = await db
      .insert(paymentIntents)
      .values({
        purchaseId: purchase!.id,
        provider: "stripe",
        amountCents: 300,
        currency: "USD",
        status: "requires_payment",
        idempotencyKey: "hcs-idem-1",
      })
      .returning();

    const result = await finalizeSuccessfulPurchase({
      db,
      config: app.config,
      purchaseId: purchase!.id,
      paymentIntentId: pi!.id,
      provider: "stripe",
      providerRef: "mock_hcs_finalize",
    });
    expect("ok" in result && result.ok).toBe(true);

    const events = await db
      .select()
      .from(blockchainEvents)
      .where(eq(blockchainEvents.eventType, "license_purchase"));
    expect(events.length).toBeGreaterThanOrEqual(1);
    expect(events.some((e) => e.status === "confirmed")).toBe(true);

    const dup = await finalizeSuccessfulPurchase({
      db,
      config: app.config,
      purchaseId: purchase!.id,
      paymentIntentId: pi!.id,
      provider: "stripe",
      providerRef: "mock_hcs_finalize_dup",
    });
    expect("alreadyProcessed" in dup && dup.alreadyProcessed).toBe(true);
    const afterDup = await db
      .select()
      .from(blockchainEvents)
      .where(eq(blockchainEvents.eventType, "license_purchase"));
    const forPurchase = afterDup.filter((e) => e.payloadHash === events[0]!.payloadHash);
    expect(forPurchase).toHaveLength(1);
  });

  it("writes not_configured when Hedera HCS is unset", async () => {
    process.env.HEDERA_HCS_SIMULATE = "false";
    process.env.HEDERA_TOPIC_ID = "";
    const app2 = await buildApp({ db, logger: false });
    await app2.ready();

    const eventsBefore = await db.select().from(blockchainEvents);
    const base = eventsBefore.length;

    const lt = await db
      .select()
      .from(licenseTemplates)
      .where(eq(licenseTemplates.key, "standard-research-v1"))
      .limit(1);

    const [seller] = await db
      .insert(schema.users)
      .values({ email: "hcs2@example.com", passwordHash: "x" })
      .returning();
    const [org] = await db
      .insert(schema.organizations)
      .values({ name: "HCS2", slug: "hcs-org-2" })
      .returning();
    const [buyer] = await db
      .insert(schema.users)
      .values({ email: "hcs-buyer-2@example.com", passwordHash: "x" })
      .returning();
    const [ds] = await db
      .insert(datasets)
      .values({
        slug: "hcs-ds-2",
        title: "HCS2",
        status: "published",
        licenseTemplateId: lt[0]!.id,
        createdByUserId: seller!.id,
        priceCents: 100,
        publishedAt: new Date(),
      })
      .returning();
    const [dl] = await db
      .insert(datasetLicenses)
      .values({
        datasetId: ds!.id,
        licenseTemplateId: lt[0]!.id,
        version: 1,
        termsHash: "d".repeat(64),
        termsSnapshot: {},
      })
      .returning();
    const [purchase] = await db
      .insert(purchases)
      .values({
        organizationId: org!.id,
        datasetId: ds!.id,
        datasetLicenseId: dl!.id,
        purchasedByUserId: buyer!.id,
        status: "pending",
        priceCents: 100,
      })
      .returning();
    const [pi] = await db
      .insert(paymentIntents)
      .values({
        purchaseId: purchase!.id,
        provider: "stripe",
        amountCents: 100,
        currency: "USD",
        status: "requires_payment",
        idempotencyKey: "hcs-idem-2",
      })
      .returning();

    await finalizeSuccessfulPurchase({
      db,
      config: app2.config,
      purchaseId: purchase!.id,
      paymentIntentId: pi!.id,
      provider: "stripe",
      providerRef: "mock_hcs_nc",
    });

    const events = await db.select().from(blockchainEvents);
    const latest = events.slice(base);
    expect(latest.some((e) => e.status === "not_configured")).toBe(true);

    await app2.close();
    process.env.HEDERA_HCS_SIMULATE = "true";
    process.env.HEDERA_TOPIC_ID = "0.0.424242";
  });
});
