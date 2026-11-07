import type { FastifyInstance } from "fastify";

import { listMembershipsForUser } from "../services/org-service.js";
import { sendUnauthorized } from "../plugins/auth-context.js";

export async function meRoutes(app: FastifyInstance) {
  app.get("/me", async (req, reply) => {
    if (!req.authUser) {
      return sendUnauthorized(reply);
    }

    const memberships = await listMembershipsForUser(app.db, req.authUser.id);

    return reply.send({
      user: {
        id: req.authUser.id,
        email: req.authUser.email,
        platformRole: req.authUser.platformRole,
        worldIdVerified: req.authWorldIdVerified,
        createdAt: req.authUser.createdAt,
      },
      memberships: memberships.map((m) => ({
        organizationId: m.organizationId,
        role: m.role,
        name: m.orgName,
        slug: m.orgSlug,
      })),
    });
  });
}
