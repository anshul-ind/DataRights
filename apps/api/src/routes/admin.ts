import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { desc, eq, sql } from "drizzle-orm";

import {
  auditLogs,
  blockchainEvents,
  datasets,
  invitations,
  organizationMemberships,
  organizations,
  payouts,
  purchases,
  users,
} from "@datarights/database";

import { requirePlatformAdmin } from "../plugins/auth-context.js";
import { isHederaHcsConfigured } from "../services/hedera-hcs.js";
import { isHederaPaymentConfigured } from "../services/hedera-payment-config.js";
import { getPaymentProviderMode } from "../services/payment-config.js";

function countOf(rows: Array<{ count: number }> | undefined) {
  return rows?.[0]?.count ?? 0;
}

export async function adminRoutes(app: FastifyInstance) {
  app.get("/admin/overview", async (req, reply) => {
    const admin = requirePlatformAdmin(req, reply);
    if (!admin) {
      return;
    }

    const [
      userCount,
      organizationCount,
      membershipCount,
      pendingInvitationCount,
      datasetCount,
      purchaseCount,
      auditCount,
    ] = await Promise.all([
      app.db.select({ count: sql<number>`count(*)::int` }).from(users),
      app.db.select({ count: sql<number>`count(*)::int` }).from(organizations),
      app.db
        .select({ count: sql<number>`count(*)::int` })
        .from(organizationMemberships),
      app.db
        .select({ count: sql<number>`count(*)::int` })
        .from(invitations)
        .where(eq(invitations.status, "pending")),
      app.db.select({ count: sql<number>`count(*)::int` }).from(datasets),
      app.db.select({ count: sql<number>`count(*)::int` }).from(purchases),
      app.db.select({ count: sql<number>`count(*)::int` }).from(auditLogs),
    ]);

    return reply.send({
      counts: {
        users: countOf(userCount),
        organizations: countOf(organizationCount),
        memberships: countOf(membershipCount),
        pendingInvitations: countOf(pendingInvitationCount),
        datasets: countOf(datasetCount),
        purchases: countOf(purchaseCount),
        auditLogs: countOf(auditCount),
      },
    });
  });

  app.get("/admin/users", async (req, reply) => {
    const admin = requirePlatformAdmin(req, reply);
    if (!admin) {
      return;
    }

    const query = z
      .object({
        limit: z.coerce.number().int().min(1).max(100).optional().default(50),
        offset: z.coerce.number().int().min(0).optional().default(0),
      })
      .safeParse(req.query);
    if (!query.success) {
      return reply.code(400).send({ error: query.error.flatten() });
    }

    const rows = await app.db
      .select({
        id: users.id,
        email: users.email,
        platformRole: users.platformRole,
        createdAt: users.createdAt,
      })
      .from(users)
      .orderBy(desc(users.createdAt))
      .limit(query.data.limit)
      .offset(query.data.offset);

    return reply.send({ users: rows });
  });

  app.get("/admin/organizations", async (req, reply) => {
    const admin = requirePlatformAdmin(req, reply);
    if (!admin) {
      return;
    }

    const query = z
      .object({
        limit: z.coerce.number().int().min(1).max(100).optional().default(50),
        offset: z.coerce.number().int().min(0).optional().default(0),
      })
      .safeParse(req.query);
    if (!query.success) {
      return reply.code(400).send({ error: query.error.flatten() });
    }

    const rows = await app.db
      .select({
        id: organizations.id,
        name: organizations.name,
        slug: organizations.slug,
        createdAt: organizations.createdAt,
        memberCount: sql<number>`count(${organizationMemberships.id})::int`,
      })
      .from(organizations)
      .leftJoin(
        organizationMemberships,
        eq(organizationMemberships.organizationId, organizations.id),
      )
      .groupBy(
        organizations.id,
        organizations.name,
        organizations.slug,
        organizations.createdAt,
      )
      .orderBy(desc(organizations.createdAt))
      .limit(query.data.limit)
      .offset(query.data.offset);

    return reply.send({ organizations: rows });
  });

  app.get("/admin/integrations", async (req, reply) => {
    const admin = requirePlatformAdmin(req, reply);
    if (!admin) {
      return;
    }

    const storage = app.config.STORAGE_PROVIDER ?? "local";
    const paymentMode = getPaymentProviderMode(app.config);

    return reply.send({
      storage: { provider: storage, status: "ok" },
      payments: {
        provider: paymentMode,
        hederaTreasuryConfigured: isHederaPaymentConfigured(app.config),
        stripeConfigured: Boolean(app.config.STRIPE_SECRET_KEY?.trim()),
      },
      hedera: {
        hcsConfigured: isHederaHcsConfigured(app.config),
        network: app.config.HEDERA_NETWORK,
        topicId: app.config.HEDERA_TOPIC_ID ?? null,
        label: isHederaHcsConfigured(app.config)
          ? null
          : "Not recorded (not configured)",
      },
      worldId: {
        simulate: app.config.WORLD_ID_SIMULATE_VERIFY,
        appIdConfigured: Boolean(app.config.WORLD_ID_APP_ID?.trim()),
      },
    });
  });

  app.get("/admin/blockchain-events", async (req, reply) => {
    const admin = requirePlatformAdmin(req, reply);
    if (!admin) {
      return;
    }

    const query = z
      .object({
        limit: z.coerce.number().int().min(1).max(100).optional().default(50),
      })
      .safeParse(req.query);
    if (!query.success) {
      return reply.code(400).send({ error: query.error.flatten() });
    }

    const rows = await app.db
      .select()
      .from(blockchainEvents)
      .orderBy(desc(blockchainEvents.createdAt))
      .limit(query.data.limit);

    return reply.send({ events: rows });
  });

  app.get("/admin/commerce-summary", async (req, reply) => {
    const admin = requirePlatformAdmin(req, reply);
    if (!admin) {
      return;
    }

    const [paidPurchases, payoutRows] = await Promise.all([
      app.db
        .select({ count: sql<number>`count(*)::int` })
        .from(purchases)
        .where(eq(purchases.status, "paid")),
      app.db
        .select({ count: sql<number>`count(*)::int` })
        .from(payouts)
        .where(eq(payouts.status, "paid")),
    ]);

    return reply.send({
      paidPurchases: countOf(paidPurchases),
      paidPayouts: countOf(payoutRows),
    });
  });
}
