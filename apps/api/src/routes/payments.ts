import { createHash } from "node:crypto";

import type { FastifyInstance, FastifyReply } from "fastify";
import { and, desc, eq } from "drizzle-orm";
import Stripe from "stripe";
import { z } from "zod";

import {
  paymentIntents,
  paymentWebhookEvents,
  purchases,
  type Database,
} from "@datarights/database";

import { requireAuth } from "../plugins/auth-context.js";
import { writeAuditLog } from "../services/audit-service.js";
import {
  getOrganizationForMember,
  type OrgRole,
} from "../services/org-service.js";
import { createDatasetCheckout } from "../services/payment-checkout.js";
import {
  getPaymentProviderMode,
  isDevPaymentFinalizeEnabled,
} from "../services/payment-config.js";
import { finalizeSuccessfulPurchase } from "../services/payment-finalize.js";
import {
  buildHederaPaymentMemo,
  isHederaPaymentConfigured,
} from "../services/hedera-payment-config.js";
import { verifyHederaTransferReceipt } from "../services/hedera-mirror-verify.js";

const orgParams = z.object({ organizationId: z.string().uuid() });

async function requireOrgMember(
  db: Database,
  reply: FastifyReply,
  organizationId: string,
  userId: string,
  allowed?: OrgRole[],
) {
  const org = await getOrganizationForMember(db, organizationId, userId);
  if (!org) {
    reply.code(403).send({
      error: { code: "forbidden", message: "Not a member of this organization" },
    });
    return null;
  }
  if (allowed && !allowed.includes(org.role)) {
    reply.code(403).send({
      error: { code: "forbidden", message: "Insufficient organization role" },
    });
    return null;
  }
  return org;
}

function hashPayload(raw: Buffer): string {
  return createHash("sha256").update(raw).digest("hex");
}

export async function paymentRoutes(app: FastifyInstance) {
  app.post(
    "/organizations/:organizationId/checkout",
    async (req, reply) => {
      const user = requireAuth(req, reply);
      if (!user) {
        return;
      }

      const params = orgParams.safeParse(req.params);
      if (!params.success) {
        return reply.code(400).send({ error: params.error.flatten() });
      }

      const member = await requireOrgMember(
        app.db,
        reply,
        params.data.organizationId,
        user.id,
        ["owner", "admin", "member"],
      );
      if (!member) {
        return;
      }

      const body = z
        .object({
          datasetId: z.string().uuid(),
          idempotencyKey: z.string().min(8).max(200),
        })
        .safeParse(req.body);
      if (!body.success) {
        return reply.code(400).send({ error: body.error.flatten() });
      }

      const result = await createDatasetCheckout({
        db: app.db,
        config: app.config,
        organizationId: params.data.organizationId,
        userId: user.id,
        datasetId: body.data.datasetId,
        idempotencyKey: body.data.idempotencyKey,
      });

      if ("error" in result) {
        if (result.error === "not_found") {
          return reply.code(404).send({
            error: { code: "not_found", message: "Dataset not found" },
          });
        }
        if (result.error === "idempotency_conflict") {
          return reply.code(409).send({
            error: {
              code: "idempotency_conflict",
              message: "Idempotency key already used for a different dataset",
            },
          });
        }
        return reply.code(502).send({
          error: {
            code: "stripe_error",
            message: result.message ?? "Stripe request failed",
          },
        });
      }

      await writeAuditLog(app.db, {
        organizationId: params.data.organizationId,
        actorUserId: user.id,
        action: "checkout.created",
        resourceType: "purchase",
        resourceId: result.purchase.id,
        ip: req.ip,
        metadata: { provider: result.provider, devMode: result.devMode },
      });

      return reply.code(201).send(result);
    },
  );

  app.post(
    "/payments/mock/confirm",
    async (req, reply) => {
      if (!isDevPaymentFinalizeEnabled(app.config)) {
        return reply.code(404).send({
          error: {
            code: "not_found",
            message:
              "Dev payment confirm is disabled (set PAYMENT_MOCK_CONFIRM=true or NODE_ENV=development)",
          },
        });
      }

      const user = requireAuth(req, reply);
      if (!user) {
        return;
      }

      const body = z
        .object({
          paymentIntentId: z.string().uuid(),
        })
        .safeParse(req.body);
      if (!body.success) {
        return reply.code(400).send({ error: body.error.flatten() });
      }

      const intent = await app.db.query.paymentIntents.findFirst({
        where: eq(paymentIntents.id, body.data.paymentIntentId),
      });
      if (!intent) {
        return reply.code(404).send({
          error: { code: "not_found", message: "Payment intent not found" },
        });
      }

      const purchase = await app.db.query.purchases.findFirst({
        where: eq(purchases.id, intent.purchaseId),
      });
      if (!purchase) {
        return reply.code(404).send({
          error: { code: "not_found", message: "Purchase not found" },
        });
      }

      const member = await requireOrgMember(
        app.db,
        reply,
        purchase.organizationId,
        user.id,
        ["owner", "admin", "member"],
      );
      if (!member) {
        return;
      }

      const mode = getPaymentProviderMode(app.config);
      const meta =
        intent.providerMetadata && typeof intent.providerMetadata === "object"
          ? (intent.providerMetadata as Record<string, unknown>)
          : {};
      const devIntent =
        mode === "mock" ||
        (mode === "hedera" && intent.provider === "hedera") ||
        meta.mock === true ||
        meta.devMode === true;

      if (!devIntent) {
        return reply.code(403).send({
          error: {
            code: "forbidden",
            message:
              "Dev confirm is only for mock or Hedera test intents (not live Stripe)",
          },
        });
      }

      const payProvider =
        intent.provider === "hedera" ? ("hedera" as const) : ("stripe" as const);
      const providerRef =
        payProvider === "hedera"
          ? `mock_hbar_${intent.id}`
          : `mock_pi_${intent.id}`;

      const result = await finalizeSuccessfulPurchase({
        db: app.db,
        config: app.config,
        purchaseId: purchase.id,
        paymentIntentId: intent.id,
        provider: payProvider,
        providerRef,
      });

      if ("error" in result) {
        return reply.code(400).send({
          error: {
            code: result.error,
            message: "Could not finalize payment",
          },
        });
      }

      await writeAuditLog(app.db, {
        organizationId: purchase.organizationId,
        actorUserId: user.id,
        action: "payment.mock_confirmed",
        resourceType: "purchase",
        resourceId: purchase.id,
        metadata: {},
      });

      return reply.send({
        ok: true,
        alreadyProcessed: result.alreadyProcessed,
        accessToken: result.alreadyProcessed ? null : result.accessToken,
        grantExpiresAt: result.alreadyProcessed ? null : result.grantExpiresAt,
      });
    },
  );

  app.post("/payments/hedera/confirm", async (req, reply) => {
    if (getPaymentProviderMode(app.config) !== "hedera") {
      return reply.code(403).send({
        error: {
          code: "forbidden",
          message: "Only available when PAYMENT_PROVIDER=hedera",
        },
      });
    }

    if (!isHederaPaymentConfigured(app.config)) {
      return reply.code(503).send({
        error: {
          code: "hedera_not_configured",
          message:
            "Set HEDERA_TREASURY_ACCOUNT_ID (or HEDERA_ACCOUNT_ID) for live Hedera checkout",
        },
      });
    }

    const user = requireAuth(req, reply);
    if (!user) {
      return;
    }

    const body = z
      .object({
        paymentIntentId: z.string().uuid(),
        transactionId: z.string().min(10).max(200),
      })
      .safeParse(req.body);
    if (!body.success) {
      return reply.code(400).send({ error: body.error.flatten() });
    }

    const intent = await app.db.query.paymentIntents.findFirst({
      where: eq(paymentIntents.id, body.data.paymentIntentId),
    });
    if (!intent || intent.provider !== "hedera") {
      return reply.code(404).send({
        error: { code: "not_found", message: "Hedera payment intent not found" },
      });
    }

    const purchase = await app.db.query.purchases.findFirst({
      where: eq(purchases.id, intent.purchaseId),
    });
    if (!purchase) {
      return reply.code(404).send({
        error: { code: "not_found", message: "Purchase not found" },
      });
    }

    const member = await requireOrgMember(
      app.db,
      reply,
      purchase.organizationId,
      user.id,
      ["owner", "admin", "member"],
    );
    if (!member) {
      return;
    }

    if (intent.status === "succeeded" && purchase.status === "paid") {
      return reply.send({ ok: true, alreadyProcessed: true });
    }

    const meta =
      intent.providerMetadata && typeof intent.providerMetadata === "object"
        ? (intent.providerMetadata as Record<string, unknown>)
        : {};
    const expectedMemo =
      typeof meta.memo === "string"
        ? meta.memo
        : buildHederaPaymentMemo(purchase.id);

    const otherIntent = await app.db.query.paymentIntents.findFirst({
      where: and(
        eq(paymentIntents.providerRef, body.data.transactionId),
        eq(paymentIntents.provider, "hedera"),
      ),
    });
    if (otherIntent && otherIntent.id !== intent.id) {
      return reply.code(409).send({
        error: {
          code: "transaction_replay",
          message: "This Hedera transaction was already applied to another payment",
        },
      });
    }

    const verified = await verifyHederaTransferReceipt({
      config: app.config,
      transactionId: body.data.transactionId,
      purchaseId: purchase.id,
      priceCents: purchase.priceCents,
      expectedMemo,
    });

    if ("error" in verified) {
      await writeAuditLog(app.db, {
        organizationId: purchase.organizationId,
        actorUserId: user.id,
        action: "payment.hedera_verify_failed",
        resourceType: "purchase",
        resourceId: purchase.id,
        metadata: { reason: verified.error, transactionId: body.data.transactionId },
      });
      return reply.code(400).send({
        error: {
          code: verified.error,
          message: "Hedera transfer could not be verified on the mirror node",
        },
      });
    }

    const result = await finalizeSuccessfulPurchase({
      db: app.db,
      config: app.config,
      purchaseId: purchase.id,
      paymentIntentId: intent.id,
      provider: "hedera",
      providerRef: verified.transactionId,
    });

    if ("error" in result) {
      return reply.code(400).send({
        error: {
          code: result.error,
          message: "Could not finalize payment",
        },
      });
    }

    await writeAuditLog(app.db, {
      organizationId: purchase.organizationId,
      actorUserId: user.id,
      action: "payment.hedera_confirmed",
      resourceType: "purchase",
      resourceId: purchase.id,
      metadata: { transactionId: verified.transactionId },
    });

    return reply.send({
      ok: true,
      alreadyProcessed: result.alreadyProcessed,
      transactionId: verified.transactionId,
      accessToken: result.alreadyProcessed ? null : result.accessToken,
      grantExpiresAt: result.alreadyProcessed ? null : result.grantExpiresAt,
    });
  });

  app.get(
    "/organizations/:organizationId/purchases",
    async (req, reply) => {
      const user = requireAuth(req, reply);
      if (!user) {
        return;
      }

      const params = orgParams.safeParse(req.params);
      if (!params.success) {
        return reply.code(400).send({ error: params.error.flatten() });
      }

      const member = await requireOrgMember(
        app.db,
        reply,
        params.data.organizationId,
        user.id,
        ["owner", "admin", "member", "viewer"],
      );
      if (!member) {
        return;
      }

      const rows = await app.db
        .select()
        .from(purchases)
        .where(eq(purchases.organizationId, params.data.organizationId))
        .orderBy(desc(purchases.createdAt))
        .limit(50);

      return reply.send({ purchases: rows });
    },
  );

  app.post("/webhooks/stripe", async (req, reply) => {
    const sig = req.headers["stripe-signature"];
    const whSecret = app.config.STRIPE_WEBHOOK_SECRET?.trim();
    const apiKey = app.config.STRIPE_SECRET_KEY?.trim();
    if (!whSecret || !apiKey) {
      return reply.code(503).send({
        error: {
          code: "webhook_unconfigured",
          message: "STRIPE_WEBHOOK_SECRET and STRIPE_SECRET_KEY are required for webhooks",
        },
      });
    }

    const raw = req.rawJsonBody;
    if (!Buffer.isBuffer(raw)) {
      return reply.code(400).send({
        error: { code: "invalid_body", message: "Expected raw JSON body" },
      });
    }

    const stripe = new Stripe(apiKey);
    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(
        raw,
        typeof sig === "string" ? sig : sig?.[0] ?? "",
        whSecret,
      );
    } catch {
      await writeAuditLog(app.db, {
        action: "webhook.stripe_signature_invalid",
        resourceType: "payment_webhook",
        resourceId: "stripe",
        metadata: {},
      });
      return reply.code(400).send({
        error: { code: "invalid_signature", message: "Invalid signature" },
      });
    }

    const eventId = event.id;
    const payloadHash = hashPayload(raw);

    const [insertedWebhook] = await app.db
      .insert(paymentWebhookEvents)
      .values({
        provider: "stripe",
        providerEventId: eventId,
        eventType: event.type,
        payloadHash,
        status: "received",
      })
      .onConflictDoNothing({
        target: [
          paymentWebhookEvents.provider,
          paymentWebhookEvents.providerEventId,
        ],
      })
      .returning({ id: paymentWebhookEvents.id });

    if (!insertedWebhook) {
      return reply.send({ received: true, duplicate: true });
    }

    if (event.type === "payment_intent.succeeded") {
      const pi = event.data.object as Stripe.PaymentIntent;
      const purchaseId = pi.metadata?.purchase_id;
      if (!purchaseId) {
        await app.db
          .update(paymentWebhookEvents)
          .set({
            status: "ignored",
            processedAt: new Date(),
            errorMessage: "missing purchase_id metadata",
          })
          .where(
            and(
              eq(paymentWebhookEvents.provider, "stripe"),
              eq(paymentWebhookEvents.providerEventId, eventId),
            ),
          );
        return reply.send({ received: true, ignored: true });
      }

      const dbPi = await app.db.query.paymentIntents.findFirst({
        where: and(
          eq(paymentIntents.providerRef, pi.id),
          eq(paymentIntents.provider, "stripe"),
        ),
      });

      if (!dbPi) {
        await app.db
          .update(paymentWebhookEvents)
          .set({
            status: "failed",
            processedAt: new Date(),
            errorMessage: "payment intent row not found",
          })
          .where(
            and(
              eq(paymentWebhookEvents.provider, "stripe"),
              eq(paymentWebhookEvents.providerEventId, eventId),
            ),
          );
        return reply.code(200).send({ received: true, error: "intent_not_found" });
      }

      const fin = await finalizeSuccessfulPurchase({
        db: app.db,
        config: app.config,
        purchaseId,
        paymentIntentId: dbPi.id,
        provider: "stripe",
        providerRef: pi.id,
      });

      await app.db
        .update(paymentWebhookEvents)
        .set({
          status: "error" in fin ? "failed" : "processed",
          processedAt: new Date(),
          errorMessage: "error" in fin ? fin.error : null,
        })
        .where(
          and(
            eq(paymentWebhookEvents.provider, "stripe"),
            eq(paymentWebhookEvents.providerEventId, eventId),
          ),
        );

      return reply.send({
        received: true,
        finalized: "error" in fin ? false : true,
      });
    }

    await app.db
      .update(paymentWebhookEvents)
      .set({ status: "ignored", processedAt: new Date() })
      .where(
        and(
          eq(paymentWebhookEvents.provider, "stripe"),
          eq(paymentWebhookEvents.providerEventId, eventId),
        ),
      );

    return reply.send({ received: true, ignored: true });
  });
}
