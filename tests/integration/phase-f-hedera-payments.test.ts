import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "../../apps/api/src/app";
import {
  datasetLicenses,
  datasets,
  licenseTemplates,
  paymentIntents,
} from "../../packages/database/src/index.js";
import * as schema from "../../packages/database/src/schema.js";
import type { Database } from "@datarights/database";

import { applyMigrations } from "../helpers/apply-schema-pglite";

function randomSuffix(): string {
  return Math.random().toString(36).slice(2, 10);
}

describe("Phase F: Hedera checkout + mirror receipt verify", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let pglite: PGlite;
  let db: Database;

  beforeAll(async () => {
    process.env.NODE_ENV = "test";
    process.env.JWT_SECRET = "phase-f-hedera-test-secret-minimum-32-chars!!";
    process.env.DATABASE_URL = "postgresql://unused";
    process.env.DATA_MARKETPLACE_DEV_GRANTS = "false";
    process.env.PAYMENT_PROVIDER = "hedera";
    process.env.HEDERA_TREASURY_ACCOUNT_ID = "0.0.99999";
    process.env.HEDERA_PAYMENT_SIMULATE_VERIFY = "true";
    process.env.HEDERA_TINYBARS_PER_USD_CENT = "100000";
    process.env.PAYMENT_MOCK_CONFIRM = "false";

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

  async function seedPurchase(): Promise<{
    orgId: string;
    buyerToken: string;
    purchaseId: string;
    paymentIntentId: string;
  }> {
    const suffix = randomSuffix();
    const lt = await db
      .select()
      .from(licenseTemplates)
      .where(eq(licenseTemplates.key, "standard-research-v1"))
      .limit(1);
    const licenseTemplateId = lt[0]!.id;

    const [org] = await db
      .insert(schema.organizations)
      .values({ name: "Hedera Org", slug: `hedera-org-${suffix}` })
      .returning();
    await db.insert(schema.organizationProfiles).values({
      organizationId: org!.id,
    });

    const buyerReg = await app.inject({
      method: "POST",
      url: "/v1/auth/register",
      payload: {
        email: `hedera-buyer-${suffix}@example.com`,
        password: "password123",
      },
    });
    const buyer = JSON.parse(buyerReg.body) as {
      accessToken: string;
      user: { id: string };
    };

    await db.insert(schema.organizationMemberships).values({
      organizationId: org!.id,
      userId: buyer.user.id,
      role: "owner",
    });

    const [seller] = await db
      .insert(schema.users)
      .values({
        email: `hedera-seller-${suffix}@example.com`,
        passwordHash: "x",
      })
      .returning();

    const [ds] = await db
      .insert(datasets)
      .values({
        slug: `hedera-ds-${suffix}`,
        title: "Hedera DS",
        status: "published",
        licenseTemplateId,
        createdByUserId: seller!.id,
        priceCents: 500,
        publishedAt: new Date(),
      })
      .returning();

    await db.insert(datasetLicenses).values({
      datasetId: ds!.id,
      licenseTemplateId,
      version: 1,
      termsHash: "b".repeat(64),
      termsSnapshot: {},
    });

    const checkout = await app.inject({
      method: "POST",
      url: `/v1/organizations/${org!.id}/checkout`,
      headers: {
        authorization: `Bearer ${buyer.accessToken}`,
        "content-type": "application/json",
      },
      payload: {
        datasetId: ds!.id,
        idempotencyKey: `hedera-idem-${suffix}`,
      },
    });
    expect(checkout.statusCode).toBe(201);
    const checkoutJson = JSON.parse(checkout.body) as {
      purchase: { id: string };
      hedera?: { memo: string; amountTinybars: number; treasuryAccountId: string };
      paymentIntent: { id: string };
      devMode: boolean;
    };
    expect(checkoutJson.devMode).toBe(false);
    expect(checkoutJson.hedera?.treasuryAccountId).toBe("0.0.99999");
    expect(checkoutJson.hedera?.amountTinybars).toBeGreaterThanOrEqual(100_000);

    return {
      orgId: org!.id,
      buyerToken: buyer.accessToken,
      purchaseId: checkoutJson.purchase.id,
      paymentIntentId: checkoutJson.paymentIntent.id,
    };
  }

  it("verifies simulated Hedera transfer and finalizes idempotently", async () => {
    const { buyerToken, paymentIntentId } = await seedPurchase();
    const txId = "sim_hedera_ok_primary";

    const ok = await app.inject({
      method: "POST",
      url: "/v1/payments/hedera/confirm",
      headers: {
        authorization: `Bearer ${buyerToken}`,
        "content-type": "application/json",
      },
      payload: { paymentIntentId, transactionId: txId },
    });
    expect(ok.statusCode).toBe(200);

    const replay = await app.inject({
      method: "POST",
      url: "/v1/payments/hedera/confirm",
      headers: {
        authorization: `Bearer ${buyerToken}`,
        "content-type": "application/json",
      },
      payload: { paymentIntentId, transactionId: txId },
    });
    expect(replay.statusCode).toBe(200);
    expect(JSON.parse(replay.body).alreadyProcessed).toBe(true);

    const intent = await db.query.paymentIntents.findFirst({
      where: eq(paymentIntents.id, paymentIntentId),
    });
    expect(intent?.status).toBe("succeeded");
    expect(intent?.providerRef).toBe(txId);
  });

  it("rejects invalid Hedera receipt", async () => {
    const { buyerToken, paymentIntentId } = await seedPurchase();
    const bad = await app.inject({
      method: "POST",
      url: "/v1/payments/hedera/confirm",
      headers: {
        authorization: `Bearer ${buyerToken}`,
        "content-type": "application/json",
      },
      payload: { paymentIntentId, transactionId: "sim_hedera_invalid" },
    });
    expect(bad.statusCode).toBe(400);
  });

  it("rejects transaction replay across two purchases", async () => {
    const first = await seedPurchase();
    const txId = "sim_hedera_ok_shared_tx";
    const ok = await app.inject({
      method: "POST",
      url: "/v1/payments/hedera/confirm",
      headers: {
        authorization: `Bearer ${first.buyerToken}`,
        "content-type": "application/json",
      },
      payload: { paymentIntentId: first.paymentIntentId, transactionId: txId },
    });
    expect(ok.statusCode).toBe(200);

    const second = await seedPurchase();
    const conflict = await app.inject({
      method: "POST",
      url: "/v1/payments/hedera/confirm",
      headers: {
        authorization: `Bearer ${second.buyerToken}`,
        "content-type": "application/json",
      },
      payload: {
        paymentIntentId: second.paymentIntentId,
        transactionId: txId,
      },
    });
    expect(conflict.statusCode).toBe(409);
  });
});
