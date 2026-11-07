import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";

import type { Database } from "@datarights/database";

import { requireAuth } from "../plugins/auth-context.js";
import { writeAuditLog } from "../services/audit-service.js";
import {
  acceptInvitation,
  createInvitation,
  createOrganization,
  getOrganizationForMember,
  listOrganizationInvitations,
  listOrganizationMembers,
  organizationExists,
  revokeInvitation,
  updateOrganization,
  type OrgRole,
} from "../services/org-service.js";

const organizationIdParams = z.object({
  organizationId: z.string().uuid(),
});

async function requireMember(
  db: Database,
  reply: FastifyReply,
  organizationId: string,
  userId: string,
  allowed?: OrgRole[],
) {
  const org = await getOrganizationForMember(db, organizationId, userId);

  if (!org) {
    if (await organizationExists(db, organizationId)) {
      reply.code(403).send({
        error: {
          code: "forbidden",
          message: "Not a member of this organization",
        },
      });
    } else {
      reply.code(404).send({
        error: { code: "not_found", message: "Organization not found" },
      });
    }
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

export async function organizationRoutes(app: FastifyInstance) {
  app.post("/organizations", async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) {
      return;
    }

    const body = z
      .object({ name: z.string().min(1).max(200) })
      .safeParse(req.body);
    if (!body.success) {
      return reply.code(400).send({ error: body.error.flatten() });
    }

    const org = await createOrganization(app.db, body.data, user.id);

    await writeAuditLog(app.db, {
      organizationId: org.id,
      actorUserId: user.id,
      action: "organization.created",
      resourceType: "organization",
      resourceId: org.id,
      ip: req.ip,
    });

    return reply.code(201).send({
      organization: { id: org.id, name: org.name, slug: org.slug },
    });
  });

  app.get("/organizations/:organizationId", async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) {
      return;
    }

    const params = organizationIdParams.safeParse(req.params);
    if (!params.success) {
      return reply.code(400).send({ error: params.error.flatten() });
    }

    const org = await requireMember(
      app.db,
      reply,
      params.data.organizationId,
      user.id,
    );
    if (!org) {
      return;
    }

    return reply.send({
      organization: {
        id: org.id,
        name: org.name,
        slug: org.slug,
        createdAt: org.createdAt,
        updatedAt: org.updatedAt,
        role: org.role,
      },
    });
  });

  app.patch("/organizations/:organizationId", async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) {
      return;
    }

    const params = organizationIdParams.safeParse(req.params);
    if (!params.success) {
      return reply.code(400).send({ error: params.error.flatten() });
    }

    const body = z
      .object({ name: z.string().min(1).max(200) })
      .safeParse(req.body);
    if (!body.success) {
      return reply.code(400).send({ error: body.error.flatten() });
    }

    const org = await requireMember(
      app.db,
      reply,
      params.data.organizationId,
      user.id,
      ["owner", "admin"],
    );
    if (!org) {
      return;
    }

    const updated = await updateOrganization(
      app.db,
      params.data.organizationId,
      body.data,
    );

    await writeAuditLog(app.db, {
      organizationId: params.data.organizationId,
      actorUserId: user.id,
      action: "organization.updated",
      resourceType: "organization",
      resourceId: params.data.organizationId,
      ip: req.ip,
    });

    return reply.send({ organization: updated });
  });

  app.get("/organizations/:organizationId/members", async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) {
      return;
    }

    const params = organizationIdParams.safeParse(req.params);
    if (!params.success) {
      return reply.code(400).send({ error: params.error.flatten() });
    }

    const org = await requireMember(
      app.db,
      reply,
      params.data.organizationId,
      user.id,
    );
    if (!org) {
      return;
    }

    const members = await listOrganizationMembers(
      app.db,
      params.data.organizationId,
    );

    return reply.send({ members });
  });

  app.get("/organizations/:organizationId/invitations", async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) {
      return;
    }

    const params = organizationIdParams.safeParse(req.params);
    if (!params.success) {
      return reply.code(400).send({ error: params.error.flatten() });
    }

    const org = await requireMember(
      app.db,
      reply,
      params.data.organizationId,
      user.id,
      ["owner", "admin"],
    );
    if (!org) {
      return;
    }

    const pendingInvitations = await listOrganizationInvitations(
      app.db,
      params.data.organizationId,
    );

    return reply.send({ invitations: pendingInvitations });
  });

  app.post("/organizations/:organizationId/invitations", async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) {
      return;
    }

    const params = organizationIdParams.safeParse(req.params);
    if (!params.success) {
      return reply.code(400).send({ error: params.error.flatten() });
    }

    const body = z
      .object({
        email: z.string().email(),
        role: z.enum(["admin", "member", "viewer"]),
      })
      .safeParse(req.body);
    if (!body.success) {
      return reply.code(400).send({ error: body.error.flatten() });
    }

    const result = await createInvitation(
      app.db,
      {
        organizationId: params.data.organizationId,
        email: body.data.email,
        role: body.data.role,
      },
      user.id,
      1000 * 60 * 60 * 24 * 7,
    );

    if (!result.ok) {
      if (result.reason === "not_member") {
        return reply.code(403).send({
          error: {
            code: "forbidden",
            message: "Not a member of this organization",
          },
        });
      }
      return reply.code(403).send({
        error: { code: "forbidden", message: "Insufficient role" },
      });
    }

    await writeAuditLog(app.db, {
      organizationId: params.data.organizationId,
      actorUserId: user.id,
      action: "organization.invitation_created",
      resourceType: "invitation",
      metadata: { email: body.data.email.trim().toLowerCase(), role: body.data.role },
      ip: req.ip,
    });

    return reply.code(201).send({
      invitationToken: result.token,
      expiresAt: result.expiresAt.toISOString(),
    });
  });

  app.delete(
    "/organizations/:organizationId/invitations/:invitationId",
    async (req, reply) => {
      const user = requireAuth(req, reply);
      if (!user) {
        return;
      }

      const params = z
        .object({
          organizationId: z.string().uuid(),
          invitationId: z.string().uuid(),
        })
        .safeParse(req.params);
      if (!params.success) {
        return reply.code(400).send({ error: params.error.flatten() });
      }

      const org = await requireMember(
        app.db,
        reply,
        params.data.organizationId,
        user.id,
        ["owner", "admin"],
      );
      if (!org) {
        return;
      }

      const revoked = await revokeInvitation(
        app.db,
        params.data.organizationId,
        params.data.invitationId,
      );
      if (!revoked) {
        return reply.code(404).send({
          error: { code: "not_found", message: "Pending invitation not found" },
        });
      }

      await writeAuditLog(app.db, {
        organizationId: params.data.organizationId,
        actorUserId: user.id,
        action: "organization.invitation_revoked",
        resourceType: "invitation",
        resourceId: params.data.invitationId,
        ip: req.ip,
      });

      return reply.code(204).send();
    },
  );

  app.post("/organizations/:organizationId/resources/test", async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) {
      return;
    }

    const params = organizationIdParams.safeParse(req.params);
    if (!params.success) {
      return reply.code(400).send({ error: params.error.flatten() });
    }

    const org = await requireMember(
      app.db,
      reply,
      params.data.organizationId,
      user.id,
    );
    if (!org) {
      return;
    }

    return reply.send({ ok: true, organizationId: params.data.organizationId });
  });

  app.post("/invitations/accept", async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) {
      return;
    }

    const body = z
      .object({ token: z.string().min(1) })
      .safeParse(req.body);
    if (!body.success) {
      return reply.code(400).send({ error: body.error.flatten() });
    }

    const result = await acceptInvitation(
      app.db,
      body.data.token,
      user.id,
      user.email,
    );

    if ("error" in result) {
      return reply.code(400).send({ error: { code: result.error } });
    }

    await writeAuditLog(app.db, {
      organizationId: result.organizationId,
      actorUserId: user.id,
      action: "organization.invitation_accepted",
      resourceType: "organization",
      resourceId: result.organizationId,
      ip: req.ip,
    });

    return reply.send({ ok: true, organizationId: result.organizationId });
  });
}
