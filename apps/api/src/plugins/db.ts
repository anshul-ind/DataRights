import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";

import { createDb, type Database } from "@datarights/database";

declare module "fastify" {
  interface FastifyInstance {
    db: Database;
  }
}

export const dbPlugin = fp(async (app: FastifyInstance) => {
  const { db, pool } = createDb(app.config.DATABASE_URL);
  app.decorate("db", db);

  app.addHook("onClose", async () => {
    await pool.end();
  });
});
