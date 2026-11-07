import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { agentQuotes, paymentIntents } from "@datarights/database";
import { and, eq } from "drizzle-orm";

import {
  requireAgentKey,
  requireAgentScope,
} from "../plugins/agent-auth.js";
import { writeAuditLog } from "../services/audit-service.js";
import {
  assertAgentSpendCap,
} from "../services/agent-key-service.js";
import { listPublishedDatasets } from "../services/dataset-service.js";
import {
  acceptQuoteAndIssueGrant,
  createQuoteForOrg,
} from "../services/grant-access-service.js";
import { createDatasetCheckout } from "../services/payment-checkout.js";
import { isDevPaymentFinalizeEnabled } from "../services/payment-config.js";
import { finalizeSuccessfulPurchase } from "../services/payment-finalize.js";

export async function agentApiRoutes(app: FastifyInstance) {
  app.get("/agent/marketplace/datasets", async (req, reply) => {
    const key = await requireAgentKey(req, reply);
    if (!key) {
      return;
    }
    if (!requireAgentScope(reply, key, "marketplace:read")) {
      return;
    }

    const query = z
      .object({
        q: z.string().max(200).optional(),
        limit: z.coerce.number().int().min(1).max(50).optional().default(24),
        offset: z.coerce.number().int().min(0).optional().default(0),
      })
      .safeParse(req.query);
    if (!query.success) {
      return reply.code(400).send({ error: query.error.flatten() });
    }

    const rows = await listPublishedDatasets({
      db: app.db,
      q: query.data.q,
      limit: query.data.limit,
      offset: query.data.offset,
    });

    return reply.send({ organizationId: key.organizationId, datasets: rows });
  });

  app.post("/agent/quotes", async (req, reply) => {
    const key = await requireAgentKey(req, reply);
    if (!key) {
      return;
    }
    if (!requireAgentScope(reply, key, "quote:create")) {
      return;
    }

    const body = z
      .object({
        datasetId: z.string().uuid(),
        ttlMinutes: z.number().int().min(5).max(24 * 60).optional(),
      })
      .safeParse(req.body);
    if (!body.success) {
      return reply.code(400).send({ error: body.error.flatten() });
    }

    const created = await createQuoteForOrg({
      db: app.db,
      organizationId: key.organizationId,
      datasetId: body.data.datasetId,
      agentApiKeyId: key.id,
      ttlMinutes: body.data.ttlMinutes,
    });
    if ("error" in created) {
      return reply.code(404).send({
        error: { code: created.error, message: "Could not create quote" },
      });
    }

    await writeAuditLog(app.db, {
      organizationId: key.organizationId,
      actorAgentKeyId: key.id,
      action: "agent.quote_created",
      resourceType: "agent_quote",
      resourceId: created.quote.id,
      metadata: {},
    });

    return reply.code(201).send({ quote: created.quote });
  });

  app.post("/agent/purchase", async (req, reply) => {
    const key = await requireAgentKey(req, reply);
    if (!key) {
      return;
    }
    if (!requireAgentScope(reply, key, "purchase:create")) {
      return;
    }
    if (!requireAgentScope(reply, key, "grant:accept")) {
      return;
    }

    const body = z
      .object({
        datasetId: z.string().uuid(),
        quoteId: z.string().uuid().optional(),
        idempotencyKey: z.string().min(8).max(200),
        confirmDevPayment: z.boolean().optional(),
      })
      .safeParse(req.body);
    if (!body.success) {
      return reply.code(400).send({ error: body.error.flatten() });
    }

    let quoteId = body.data.quoteId;
    if (!quoteId) {
      const created = await createQuoteForOrg({
        db: app.db,
        organizationId: key.organizationId,
        datasetId: body.data.datasetId,
        agentApiKeyId: key.id,
      });
      if ("error" in created) {
        return reply.code(404).send({
          error: { code: created.error, message: "Dataset not available" },
        });
      }
      quoteId = created.quote.id;
    }

    const quote = await app.db.query.agentQuotes.findFirst({
      where: and(
        eq(agentQuotes.id, quoteId!),
        eq(agentQuotes.organizationId, key.organizationId),
      ),
    });
    if (!quote) {
      return reply.code(404).send({ error: { code: "not_found" } });
    }

    const cap = await assertAgentSpendCap({
      db: app.db,
      agentKeyId: key.id,
      additionalCents: quote.amountCents,
    });
    if ("error" in cap) {
      return reply.code(402).send({
        error: { code: "spend_cap_exceeded", message: "Agent spend cap exceeded" },
      });
    }

    const checkout = await createDatasetCheckout({
      db: app.db,
      config: app.config,
      organizationId: key.organizationId,
      userId: key.createdByUserId,
      datasetId: body.data.datasetId,
      idempotencyKey: body.data.idempotencyKey,
    });
    if ("error" in checkout) {
      return reply.code(400).send({
        error: { code: checkout.error, message: checkout.message },
      });
    }

    await app.db
      .update(paymentIntents)
      .set({
        providerMetadata: {
          agentApiKeyId: key.id,
          agentQuoteId: quoteId,
        },
      })
      .where(eq(paymentIntents.id, checkout.paymentIntent.id));

    if (body.data.confirmDevPayment && isDevPaymentFinalizeEnabled(app.config)) {
      await finalizeSuccessfulPurchase({
        db: app.db,
        config: app.config,
        purchaseId: checkout.purchase.id,
        paymentIntentId: checkout.paymentIntent.id,
        provider: "stripe",
        providerRef: `agent_mock_${checkout.paymentIntent.id}`,
      });
    }

    const accept = await acceptQuoteAndIssueGrant({
      db: app.db,
      config: app.config,
      organizationId: key.organizationId,
      userId: key.createdByUserId,
      quoteId: quoteId!,
      agentKeyId: key.id,
    });
    if ("error" in accept) {
      if (accept.error === "payment_required") {
        return reply.code(402).send({
          error: {
            code: "payment_required",
            message: "Payment not complete; enable confirmDevPayment in dev or pay first",
          },
          checkout,
        });
      }
      return reply.code(400).send({
        error: { code: accept.error, message: "Could not accept quote" },
      });
    }

    await writeAuditLog(app.db, {
      organizationId: key.organizationId,
      actorAgentKeyId: key.id,
      action: "agent.purchase_complete",
      resourceType: "purchase",
      resourceId: checkout.purchase.id,
      metadata: { quoteId },
    });

    return reply.send({
      purchase: checkout.purchase,
      paymentIntent: checkout.paymentIntent,
      accessToken: accept.accessToken,
      grantExpiresAt: accept.expiresAt,
    });
  });
}
