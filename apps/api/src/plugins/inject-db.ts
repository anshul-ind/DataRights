import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";

import type { Database } from "@datarights/database";

export const injectDbPlugin = fp(
  async (app: FastifyInstance, opts: { db: Database }) => {
    app.decorate("db", opts.db);
  },
);
