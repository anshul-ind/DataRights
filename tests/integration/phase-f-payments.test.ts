import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq, sql } from "drizzle-orm";
import Stripe from "stripe";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "../../apps/api/src/app";
import { flushPendingInlineAnalysisJobs } from "../../apps/api/src/services/analysis-queue.js";
import {
  datasetLicenses,
  datasets,
  ledgerEntries,
  licenseTemplates,
  paymentIntents,
  purchases,
  submissions,
  users,
} from "../../packages/database/src/index.js";
import * as schema from "../../packages/database/src/schema.js";
import type { Database } from "@datarights/database";

import { applyMigrations } from "../helpers/apply-schema-pglite";

import { createHash } from "node:crypto";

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

describe("Phase F: mock checkout, grant after payment, Stripe webhook idempotency", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let pglite: PGlite;
  let db: Database;
  let storageDir: string;
  let uploadDir: string;

  const chunkSize = 256 * 1024;

  beforeAll(async () => {
    storageDir = mkdtempSync(join(tmpdir(), "datarights-phase-f-storage-"));
    uploadDir = mkdtempSync(join(tmpdir(), "datarights-phase-f-uploads-"));

    process.env.NODE_ENV = "test";
    process.env.JWT_SECRET = "phase-f-test-secret-minimum-32-characters!!!!!";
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
    process.env.WORLD_ID_APP_ID = "app_test_phase_f";
    process.env.WORLD_ID_ACTION = "contributor-verify";
    process.env.AI_PROVIDER = "mock";
    process.env.AI_QUEUE_MODE = "inline";
    process.env.DATA_MARKETPLACE_DEV_GRANTS = "false";
    process.env.PAYMENT_PROVIDER = "mock";
    process.env.PAYMENT_MOCK_CONFIRM = "true";
    process.env.PAYOUT_MOCK_AUTO_SETTLE = "true";
    process.env.STRIPE_SECRET_KEY = "sk_test_phase_f";
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_phase_f_secret_value";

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

  async function waitForNeedsReview(assetId: string) {
    for (let i = 0; i < 200; i++) {
      await flushPendingInlineAnalysisJobs();
      const rows = await db
        .select()
        .from(submissions)
        .where(eq(submissions.assetId, assetId));
      const sub = rows[0];
      if (sub?.status === "needs_review") {
        return sub;
      }
      await new Promise((r) => setTimeout(r, 15));
    }
    throw new Error("submission did not reach needs_review");
  }

  it("quote accept requires payment, then mock confirm unlocks grant + quote accept", async () => {
    const reg = await app.inject({
      method: "POST",
      url: "/v1/auth/register",
      payload: { email: "phase-f-seller@example.com", password: "password123" },
    });
    expect(reg.statusCode).toBe(201);
    const regBody = JSON.parse(reg.body) as { user: { id: string } };
    const cookies = mergeCookieJar(reg);

    const verifyRes = await app.inject({
      method: "POST",
      url: "/v1/world-id/verify",
      headers: { cookie: cookies },
      payload: {
        nullifier_hash: `0x${"f".repeat(64)}`,
        merkle_root:
          "0x2264a66d162d7893e12ea8e3c072c51e785bc085ad655f64c10c1a61e00f0bc2",
        proof: "simulated_valid_proof",
        verification_level: "device",
      },
    });
    const vCookie = mergeCookieJar(reg, verifyRes);

    const payload = PNG_1X1;
    const sessionRes = await app.inject({
      method: "POST",
      url: "/v1/assets/upload-sessions",
      headers: { cookie: vCookie },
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

    await app.inject({
      method: "PUT",
      url: `/v1/assets/upload-sessions/${session.uploadId}/chunks/0`,
      headers: {
        cookie: vCookie,
        "content-type": "application/octet-stream",
        "x-chunk-sha256": sha256(payload),
      },
      payload,
    });
    await app.inject({
      method: "POST",
      url: `/v1/assets/upload-sessions/${session.uploadId}/complete`,
      headers: { cookie: vCookie },
    });

    const sub = await waitForNeedsReview(session.assetId);

    await db
      .update(users)
      .set({ platformRole: "platform_admin" })
      .where(eq(users.id, regBody.user.id));

    const refresh = await app.inject({
      method: "POST",
      url: "/v1/auth/refresh",
      headers: { cookie: vCookie },
      payload: {},
    });
    const adminToken = JSON.parse(refresh.body) as { accessToken: string };

    await app.inject({
      method: "POST",
      url: `/v1/admin/submissions/${sub.id}/review`,
      headers: {
        authorization: `Bearer ${adminToken.accessToken}`,
        "content-type": "application/json",
      },
      payload: { decision: "approved", notes: "ok" },
    });

    const createDs = await app.inject({
      method: "POST",
      url: "/v1/contributor/datasets",
      headers: {
        cookie: vCookie,
        "content-type": "application/json",
      },
      payload: { title: "Paid dataset", assetType: "image" },
    });
    const datasetId = (JSON.parse(createDs.body) as { dataset: { id: string } })
      .dataset.id;

    await app.inject({
      method: "POST",
      url: `/v1/contributor/datasets/${datasetId}/items`,
      headers: { cookie: vCookie, "content-type": "application/json" },
      payload: { submissionIds: [sub.id] },
    });

    await db
      .update(datasets)
      .set({ priceCents: 1000 })
      .where(eq(datasets.id, datasetId));

    await app.inject({
      method: "POST",
      url: `/v1/contributor/datasets/${datasetId}/publish`,
      headers: { cookie: vCookie },
    });

    const buyerReg = await app.inject({
      method: "POST",
      url: "/v1/auth/register",
      payload: { email: "phase-f-buyer@example.com", password: "password123" },
    });
    const buyer = JSON.parse(buyerReg.body) as {
      accessToken: string;
      user: { id: string };
    };

    const orgRes = await app.inject({
      method: "POST",
      url: "/v1/organizations",
      headers: { authorization: `Bearer ${buyer.accessToken}` },
      payload: { name: "Buyer Org F" },
    });
    const orgId = (JSON.parse(orgRes.body) as { organization: { id: string } })
      .organization.id;

    const quoteRes = await app.inject({
      method: "POST",
      url: `/v1/organizations/${orgId}/quotes`,
      headers: {
        authorization: `Bearer ${buyer.accessToken}`,
        "content-type": "application/json",
      },
      payload: { datasetId, ttlMinutes: 60 },
    });
    expect(quoteRes.statusCode).toBe(201);
    const quoteId = (JSON.parse(quoteRes.body) as { quote: { id: string } }).quote
      .id;

    const blocked = await app.inject({
      method: "POST",
      url: `/v1/organizations/${orgId}/quotes/${quoteId}/accept`,
      headers: { authorization: `Bearer ${buyer.accessToken}` },
    });
    expect(blocked.statusCode).toBe(402);

    const checkout = await app.inject({
      method: "POST",
      url: `/v1/organizations/${orgId}/checkout`,
      headers: {
        authorization: `Bearer ${buyer.accessToken}`,
        "content-type": "application/json",
      },
      payload: {
        datasetId,
        idempotencyKey: "idem-phase-f-1",
      },
    });
    expect(checkout.statusCode).toBe(201);
    const checkoutJson = JSON.parse(checkout.body) as {
      purchase: { id: string };
      paymentIntent: { id: string };
    };

    const confirm = await app.inject({
      method: "POST",
      url: "/v1/payments/mock/confirm",
      headers: {
        authorization: `Bearer ${buyer.accessToken}`,
        "content-type": "application/json",
      },
      payload: { paymentIntentId: checkoutJson.paymentIntent.id },
    });
    expect(confirm.statusCode).toBe(200);

    const accept = await app.inject({
      method: "POST",
      url: `/v1/organizations/${orgId}/quotes/${quoteId}/accept`,
      headers: { authorization: `Bearer ${buyer.accessToken}` },
    });
    expect(accept.statusCode).toBe(200);

    const [ledgerSum] = await db
      .select({
        total: sql<number>`coalesce(sum(${ledgerEntries.amountCents}), 0)`,
      })
      .from(ledgerEntries)
      .where(eq(ledgerEntries.purchaseId, checkoutJson.purchase.id));
    expect(Number(ledgerSum?.total ?? 0)).toBe(0);

    const earningsRes = await app.inject({
      method: "GET",
      url: "/v1/contributor/earnings",
      headers: { authorization: `Bearer ${adminToken.accessToken}` },
    });
    expect(earningsRes.statusCode).toBe(200);
    const sellerEarnings = JSON.parse(earningsRes.body) as {
      summary: { approvedCents: number };
    };
    expect(sellerEarnings.summary.approvedCents).toBeGreaterThan(0);

    await app.inject({
      method: "POST",
      url: "/v1/contributor/payout-profile",
      headers: {
        authorization: `Bearer ${adminToken.accessToken}`,
        "content-type": "application/json",
      },
      payload: { taxAcknowledged: true },
    });

    const payout1 = await app.inject({
      method: "POST",
      url: "/v1/contributor/payouts",
      headers: {
        authorization: `Bearer ${adminToken.accessToken}`,
        "content-type": "application/json",
      },
      payload: {
        amountCents: sellerEarnings.summary.approvedCents,
        idempotencyKey: "payout-idem-phase-f",
      },
    });
    expect(payout1.statusCode).toBe(201);

    const payout2 = await app.inject({
      method: "POST",
      url: "/v1/contributor/payouts",
      headers: {
        authorization: `Bearer ${adminToken.accessToken}`,
        "content-type": "application/json",
      },
      payload: {
        amountCents: sellerEarnings.summary.approvedCents,
        idempotencyKey: "payout-idem-phase-f",
      },
    });
    expect(payout2.statusCode).toBe(200);
    expect(JSON.parse(payout2.body).duplicate).toBe(true);
  });

  it("rejects forged Stripe webhook and accepts signed replay once", async () => {
    const lt = await db
      .select()
      .from(licenseTemplates)
      .where(eq(licenseTemplates.key, "standard-research-v1"))
      .limit(1);
    const licenseTemplateId = lt[0]!.id;

    const suffix = randomSuffix();
    const [org] = await db
      .insert(schema.organizations)
      .values({ name: "Webhook Org", slug: `webhook-org-${suffix}` })
      .returning();
    await db.insert(schema.organizationProfiles).values({
      organizationId: org!.id,
    });
    const [buyer] = await db
      .insert(schema.users)
      .values({
        email: `buyer-w-${suffix}@example.com`,
        passwordHash: "hashed-placeholder-not-used",
      })
      .returning();
    await db.insert(schema.organizationMemberships).values({
      organizationId: org!.id,
      userId: buyer!.id,
      role: "owner",
    });

    const [seller] = await db
      .insert(schema.users)
      .values({
        email: `seller-w-${suffix}@example.com`,
        passwordHash: "hashed-placeholder-not-used",
      })
      .returning();

    const [ds] = await db
      .insert(datasets)
      .values({
        slug: "webhook-ds-" + randomSuffix(),
        title: "Webhook DS",
        status: "published",
        licenseTemplateId,
        createdByUserId: seller!.id,
        priceCents: 500,
        publishedAt: new Date(),
      })
      .returning();

    const [dl] = await db
      .insert(datasetLicenses)
      .values({
        datasetId: ds!.id,
        licenseTemplateId,
        version: 1,
        termsHash: "a".repeat(64),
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
        priceCents: 500,
      })
      .returning();

    const piId = "pi_test_webhook_123";
    const [piRow] = await db
      .insert(paymentIntents)
      .values({
        purchaseId: purchase!.id,
        provider: "stripe",
        providerRef: piId,
        amountCents: 500,
        currency: "USD",
        idempotencyKey: "wh-" + randomSuffix(),
        status: "requires_payment",
      })
      .returning();

    const forged = await app.inject({
      method: "POST",
      url: "/v1/webhooks/stripe",
      headers: {
        "content-type": "application/json",
        "stripe-signature": "t=1,v1=deadbeef",
      },
      payload: JSON.stringify({ id: "evt_x", type: "payment_intent.succeeded" }),
    });
    expect(forged.statusCode).toBe(400);

    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
    const payloadObj = {
      id: "evt_test_replay",
      object: "event",
      type: "payment_intent.succeeded",
      data: {
        object: {
          id: piId,
          object: "payment_intent",
          metadata: { purchase_id: purchase!.id },
        },
      },
    };
    const raw = Buffer.from(JSON.stringify(payloadObj), "utf8");
    const header = stripe.webhooks.generateTestHeaderString({
      payload: raw.toString("utf8"),
      secret: process.env.STRIPE_WEBHOOK_SECRET!,
    });

    const ok1 = await app.inject({
      method: "POST",
      url: "/v1/webhooks/stripe",
      headers: {
        "content-type": "application/json",
        "stripe-signature": header,
      },
      payload: raw,
    });
    expect(ok1.statusCode).toBe(200);

    const ok2 = await app.inject({
      method: "POST",
      url: "/v1/webhooks/stripe",
      headers: {
        "content-type": "application/json",
        "stripe-signature": header,
      },
      payload: raw,
    });
    expect(ok2.statusCode).toBe(200);
    expect(JSON.parse(ok2.body).duplicate).toBe(true);

    const paid = await db.query.purchases.findFirst({
      where: eq(purchases.id, purchase!.id),
    });
    expect(paid?.status).toBe("paid");

    const intentAfter = await db.query.paymentIntents.findFirst({
      where: eq(paymentIntents.id, piRow!.id),
    });
    expect(intentAfter?.status).toBe("succeeded");
  });
});

function randomSuffix(): string {
  return Math.random().toString(36).slice(2, 10);
}
