import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";

import type { Database } from "@datarights/database";

import { requireAuth } from "../plugins/auth-context.js";
import { writeAuditLog } from "../services/audit-service.js";
import {
  AGENT_SCOPES,
  createOrgAgentApiKey,
  listOrgAgentApiKeys,
  revokeOrgAgentApiKey,
} from "../services/agent-key-service.js";
import {
  getOrganizationForMember,
  type OrgRole,
} from "../services/org-service.js";

const orgParams = z.object({ organizationId: z.string().uuid() });
const keyParams = orgParams.extend({ keyId: z.string().uuid() });

async function requireOrgAdmin(
  db: Database,
  reply: FastifyReply,
  organizationId: string,
  userId: string,
) {
  const org = await getOrganizationForMember(db, organizationId, userId);
  if (!org) {
    reply.code(403).send({
      error: { code: "forbidden", message: "Not a member of this organization" },
    });
    return null;
  }
  if (!["owner", "admin"].includes(org.role as OrgRole)) {
    reply.code(403).send({
      error: { code: "forbidden", message: "Owner or admin required" },
    });
    return null;
  }
  return org;
}

export async function agentKeyRoutes(app: FastifyInstance) {
  app.get("/organizations/:organizationId/agent-keys", async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) {
      return;
    }
    const params = orgParams.safeParse(req.params);
    if (!params.success) {
      return reply.code(400).send({ error: params.error.flatten() });
    }
    const org = await requireOrgAdmin(
      app.db,
      reply,
      params.data.organizationId,
      user.id,
    );
    if (!org) {
      return;
    }
    const keys = await listOrgAgentApiKeys(app.db, params.data.organizationId);
    return reply.send({ keys });
  });

  app.post("/organizations/:organizationId/agent-keys", async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) {
      return;
    }
    const params = orgParams.safeParse(req.params);
    if (!params.success) {
      return reply.code(400).send({ error: params.error.flatten() });
    }
    const org = await requireOrgAdmin(
      app.db,
      reply,
      params.data.organizationId,
      user.id,
    );
    if (!org) {
      return;
    }

    const body = z
      .object({
        name: z.string().min(1).max(120),
        scopes: z
          .array(z.string())
          .min(1)
          .refine(
            (scopes) => scopes.every((s) => (AGENT_SCOPES as readonly string[]).includes(s)),
            { message: "Invalid agent scope" },
          ),
        spendCapCents: z.number().int().min(0).max(100_000_000),
        expiresInDays: z.number().int().min(1).max(365).optional(),
      })
      .safeParse(req.body);
    if (!body.success) {
      return reply.code(400).send({ error: body.error.flatten() });
    }

    const expiresAt = body.data.expiresInDays
      ? new Date(Date.now() + body.data.expiresInDays * 86_400_000)
      : null;

    const created = await createOrgAgentApiKey({
      db: app.db,
      organizationId: params.data.organizationId,
      createdByUserId: user.id,
      name: body.data.name,
      scopes: [...body.data.scopes],
      spendCapCents: body.data.spendCapCents,
      expiresAt,
    });

    await writeAuditLog(app.db, {
      organizationId: params.data.organizationId,
      actorUserId: user.id,
      action: "agent_key.created",
      resourceType: "agent_api_key",
      resourceId: created.key!.id,
      metadata: { keyPrefix: created.key!.keyPrefix },
    });

    return reply.code(201).send({
      key: {
        id: created.key!.id,
        name: created.key!.name,
        keyPrefix: created.key!.keyPrefix,
        scopes: created.key!.scopes,
        spendCapCents: created.key!.spendCapCents,
      },
      apiKey: created.apiKey,
    });
  });

  app.delete(
    "/organizations/:organizationId/agent-keys/:keyId",
    async (req, reply) => {
      const user = requireAuth(req, reply);
      if (!user) {
        return;
      }
      const params = keyParams.safeParse(req.params);
      if (!params.success) {
        return reply.code(400).send({ error: params.error.flatten() });
      }
      const org = await requireOrgAdmin(
        app.db,
        reply,
        params.data.organizationId,
        user.id,
      );
      if (!org) {
        return;
      }

      const revoked = await revokeOrgAgentApiKey({
        db: app.db,
        organizationId: params.data.organizationId,
        keyId: params.data.keyId,
      });
      if (!revoked) {
        return reply.code(404).send({
          error: { code: "not_found", message: "Key not found or already revoked" },
        });
      }

      await writeAuditLog(app.db, {
        organizationId: params.data.organizationId,
        actorUserId: user.id,
        action: "agent_key.revoked",
        resourceType: "agent_api_key",
        resourceId: params.data.keyId,
        metadata: {},
      });

      return reply.code(204).send();
    },
  );
}
