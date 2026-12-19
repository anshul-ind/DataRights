import type { FastifyInstance } from "fastify";

import { buildIntegrationStatus } from "../services/integration-status.js";

export async function publicStatusRoutes(app: FastifyInstance) {
  app.get("/public/integration-status", async (_req, reply) => {
    return reply.send({
      ok: true,
      updatedAt: new Date().toISOString(),
      ...buildIntegrationStatus(app.config),
    });
  });
}
