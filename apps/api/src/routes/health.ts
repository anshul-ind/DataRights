import type { FastifyInstance } from "fastify";

import { sql } from "drizzle-orm";

export async function healthRoutes(app: FastifyInstance) {
  app.get("/health", async (_req, reply) => {
    return reply.send({ ok: true, service: "datarights-api" });
  });

  app.get("/ready", async (_req, reply) => {
    try {
      await app.db.execute(sql`select 1`);
      return reply.send({ ready: true, database: "up" });
    } catch {
      return reply.code(503).send({ ready: false, database: "down" });
    }
  });
}
