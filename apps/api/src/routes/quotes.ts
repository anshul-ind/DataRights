import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";

import type { Database } from "@datarights/database";

import { requireAuth } from "../plugins/auth-context.js";
import { writeAuditLog } from "../services/audit-service.js";
import {
  getOrganizationForMember,
  type OrgRole,
} from "../services/org-service.js";
import {
  acceptQuoteAndIssueGrant,
  createQuoteForOrg,
} from "../services/grant-access-service.js";

const orgParams = z.object({
  organizationId: z.string().uuid(),
});

const quoteBody = z.object({
  datasetId: z.string().uuid(),
  ttlMinutes: z.coerce.number().int().min(5).max(60 * 24 * 7).optional(),
});

const quoteIdParams = z.object({
  organizationId: z.string().uuid(),
  quoteId: z.string().uuid(),
});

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

export async function quoteRoutes(app: FastifyInstance) {
  app.post(
    "/organizations/:organizationId/quotes",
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

      const body = quoteBody.safeParse(req.body);
      if (!body.success) {
        return reply.code(400).send({ error: body.error.flatten() });
      }

      const result = await createQuoteForOrg({
        db: app.db,
        organizationId: params.data.organizationId,
        datasetId: body.data.datasetId,
        ttlMinutes: body.data.ttlMinutes,
      });

      if ("error" in result) {
        if (result.error === "not_found") {
          return reply.code(404).send({
            error: { code: "not_found", message: "Dataset not found" },
          });
        }
        return reply.code(409).send({
          error: {
            code: "license_not_ready",
            message: "Dataset license snapshot is not available",
          },
        });
      }

      await writeAuditLog(app.db, {
        organizationId: params.data.organizationId,
        actorUserId: user.id,
        action: "quote.created",
        resourceType: "agent_quote",
        resourceId: result.quote.id,
        ip: req.ip,
        metadata: {
          datasetId: body.data.datasetId,
          datasetLicenseId: result.datasetLicenseId,
          amountCents: result.quote.amountCents,
          expiresAt: result.quote.expiresAt.toISOString(),
        },
      });

      return reply.code(201).send({
        quote: {
          id: result.quote.id,
          datasetId: result.quote.datasetId,
          amountCents: result.quote.amountCents,
          currency: result.quote.currency,
          status: result.quote.status,
          expiresAt: result.quote.expiresAt.toISOString(),
          createdAt: result.quote.createdAt.toISOString(),
        },
        datasetLicense: {
          id: result.datasetLicenseId,
          version: result.datasetLicenseVersion,
        },
      });
    },
  );

  app.post(
    "/organizations/:organizationId/quotes/:quoteId/accept",
    async (req, reply) => {
      const user = requireAuth(req, reply);
      if (!user) {
        return;
      }

      const params = quoteIdParams.safeParse(req.params);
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

      const result = await acceptQuoteAndIssueGrant({
        db: app.db,
        config: app.config,
        organizationId: params.data.organizationId,
        userId: user.id,
        quoteId: params.data.quoteId,
      });

      if ("error" in result) {
        const map: Record<string, { status: number; message: string }> = {
          not_found: { status: 404, message: "Quote not found" },
          not_open: { status: 409, message: "Quote is not open" },
          expired: { status: 410, message: "Quote has expired" },
          payment_required: {
            status: 402,
            message: "Complete payment before accepting this quote",
          },
        };
        const err = map[result.error as keyof typeof map];
        if (!err) {
          return reply.code(500).send({
            error: {
              code: "internal_error",
              message: "Unexpected quote acceptance error",
            },
          });
        }
        return reply.code(err.status).send({
          error: { code: result.error, message: err.message },
        });
      }

      await writeAuditLog(app.db, {
        organizationId: params.data.organizationId,
        actorUserId: user.id,
        action: "quote.accepted",
        resourceType: "agent_quote",
        resourceId: params.data.quoteId,
        ip: req.ip,
        metadata: { expiresAt: result.expiresAt },
      });

      return reply.send({
        accessToken: result.accessToken,
        expiresAt: result.expiresAt,
      });
    },
  );
}
