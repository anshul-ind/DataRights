import type { FastifyInstance } from "fastify";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";

import { payouts } from "@datarights/database";

import { requireAuth } from "../plugins/auth-context.js";
import { writeAuditLog } from "../services/audit-service.js";
import {
  acknowledgePayoutTax,
  getContributorEarningsSummary,
  requestContributorPayout,
} from "../services/contributor-earnings.js";

export async function contributorEarningsRoutes(app: FastifyInstance) {
  app.get("/contributor/earnings", async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) {
      return;
    }

    const summary = await getContributorEarningsSummary(app.db, user.id);
    const recentPayouts = await app.db
      .select()
      .from(payouts)
      .where(eq(payouts.contributorUserId, user.id))
      .orderBy(desc(payouts.requestedAt))
      .limit(20);

    return reply.send({ summary, payouts: recentPayouts });
  });

  app.post("/contributor/payout-profile", async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) {
      return;
    }

    const body = z
      .object({
        taxAcknowledged: z.literal(true),
      })
      .safeParse(req.body);
    if (!body.success) {
      return reply.code(400).send({ error: body.error.flatten() });
    }

    const result = await acknowledgePayoutTax(app.db, user.id);
    await writeAuditLog(app.db, {
      actorUserId: user.id,
      action: "contributor.payout_tax_acknowledged",
      resourceType: "contributor_profile",
      resourceId: user.id,
      metadata: { testLabel: "KYC_TAX_TEST_ONLY" },
    });

    return reply.send(result);
  });

  app.post("/contributor/payouts", async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) {
      return;
    }

    const body = z
      .object({
        amountCents: z.number().int().positive().max(100_000_000),
        idempotencyKey: z.string().min(8).max(200),
        currency: z.string().length(3).optional(),
      })
      .safeParse(req.body);
    if (!body.success) {
      return reply.code(400).send({ error: body.error.flatten() });
    }

    const result = await requestContributorPayout({
      db: app.db,
      config: app.config,
      contributorUserId: user.id,
      amountCents: body.data.amountCents,
      idempotencyKey: body.data.idempotencyKey,
      currency: body.data.currency,
    });

    if ("error" in result) {
      const statusMap: Record<string, number> = {
        tax_ack_required: 403,
        insufficient_balance: 409,
        invalid_amount: 400,
        idempotency_conflict: 409,
      };
      return reply.code(statusMap[result.error] ?? 400).send({
        error: {
          code: result.error,
          message:
            result.error === "tax_ack_required"
              ? "Acknowledge tax/KYC (test) before requesting a payout"
              : "Could not request payout",
        },
      });
    }

    await writeAuditLog(app.db, {
      actorUserId: user.id,
      action: "payout.requested",
      resourceType: "payout",
      resourceId: result.payout.id,
      metadata: { duplicate: result.duplicate, amountCents: result.payout.amountCents },
    });

    return reply.code(result.duplicate ? 200 : 201).send({
      payout: result.payout,
      duplicate: result.duplicate,
    });
  });
}
