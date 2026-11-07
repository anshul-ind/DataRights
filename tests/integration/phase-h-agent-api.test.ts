import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "../../apps/api/src/app";
import {
  agentApiKeys,
  datasetLicenses,
  datasets,
  licenseTemplates,
} from "../../packages/database/src/index.js";
import * as schema from "../../packages/database/src/schema.js";
import type { Database } from "@datarights/database";

import { applyMigrations } from "../helpers/apply-schema-pglite";

describe("Phase H: org agent API keys and purchase flow", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let pglite: PGlite;
  let db: Database;

  beforeAll(async () => {
    process.env.NODE_ENV = "test";
    process.env.JWT_SECRET = "phase-h-test-secret-minimum-32-characters!!!!!";
    process.env.DATABASE_URL = "postgresql://unused";
    process.env.DATA_MARKETPLACE_DEV_GRANTS = "false";
    process.env.PAYMENT_PROVIDER = "mock";
    process.env.PAYMENT_MOCK_CONFIRM = "true";
    process.env.HEDERA_HCS_SIMULATE = "true";
    process.env.HEDERA_TOPIC_ID = "0.0.424242";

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

  async function seedPublishedDataset(priceCents: number) {
    const lt = await db
      .select()
      .from(licenseTemplates)
      .where(eq(licenseTemplates.key, "standard-research-v1"))
      .limit(1);

    const buyerReg = await app.inject({
      method: "POST",
      url: "/v1/auth/register",
      payload: { email: `agent-owner-${priceCents}@example.com`, password: "password123" },
    });
    const buyer = JSON.parse(buyerReg.body) as {
      accessToken: string;
      user: { id: string };
    };

    const orgRes = await app.inject({
      method: "POST",
      url: "/v1/organizations",
      headers: { authorization: `Bearer ${buyer.accessToken}` },
      payload: { name: "Agent Org" },
    });
    const orgId = (JSON.parse(orgRes.body) as { organization: { id: string } })
      .organization.id;

    const [seller] = await db
      .insert(schema.users)
      .values({
        email: `seller-${priceCents}@example.com`,
        passwordHash: "x",
      })
      .returning();

    const [ds] = await db
      .insert(datasets)
      .values({
        slug: `agent-ds-${priceCents}`,
        title: "Agent DS",
        status: "published",
        licenseTemplateId: lt[0]!.id,
        createdByUserId: seller!.id,
        priceCents,
        publishedAt: new Date(),
      })
      .returning();

    await db.insert(datasetLicenses).values({
      datasetId: ds!.id,
      licenseTemplateId: lt[0]!.id,
      version: 1,
      termsHash: "e".repeat(64),
      termsSnapshot: {},
    });

    const keyRes = await app.inject({
      method: "POST",
      url: `/v1/organizations/${orgId}/agent-keys`,
      headers: {
        authorization: `Bearer ${buyer.accessToken}`,
        "content-type": "application/json",
      },
      payload: {
        name: "Test agent",
        scopes: [
          "marketplace:read",
          "quote:create",
          "purchase:create",
          "grant:accept",
        ],
        spendCapCents: 10_000,
      },
    });
    expect(keyRes.statusCode).toBe(201);
    const keyBody = JSON.parse(keyRes.body) as {
      apiKey: string;
      key: { id: string; spendCapCents: number };
    };

    return { orgId, datasetId: ds!.id, apiKey: keyBody.apiKey, keyId: keyBody.key.id };
  }

  it("completes agent purchase within spend cap", async () => {
    const { datasetId, apiKey, keyId } = await seedPublishedDataset(500);

    const purchase = await app.inject({
      method: "POST",
      url: "/v1/agent/purchase",
      headers: {
        "x-agent-key": apiKey,
        "content-type": "application/json",
      },
      payload: {
        datasetId,
        idempotencyKey: "agent-purchase-1",
        confirmDevPayment: true,
      },
    });
    expect(purchase.statusCode).toBe(200);
    const body = JSON.parse(purchase.body) as { accessToken?: string };
    expect(body.accessToken).toBeTruthy();

    const key = await db.query.agentApiKeys.findFirst({
      where: eq(agentApiKeys.id, keyId),
    });
    expect(key?.spentCents).toBe(500);
  });

  it("blocks agent purchase over spend cap", async () => {
    const { datasetId, apiKey, keyId } = await seedPublishedDataset(50_000);

    await db
      .update(agentApiKeys)
      .set({ spendCapCents: 1000, spentCents: 900 })
      .where(eq(agentApiKeys.id, keyId));

    const purchase = await app.inject({
      method: "POST",
      url: "/v1/agent/purchase",
      headers: {
        "x-agent-key": apiKey,
        "content-type": "application/json",
      },
      payload: {
        datasetId,
        idempotencyKey: "agent-purchase-over-cap",
        confirmDevPayment: true,
      },
    });
    expect(purchase.statusCode).toBe(402);
    expect(JSON.parse(purchase.body).error.code).toBe("spend_cap_exceeded");
  });
});
