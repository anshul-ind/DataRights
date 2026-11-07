import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";

import { parseApiEnv, type ApiEnv } from "@datarights/shared";

declare module "fastify" {
  interface FastifyInstance {
    config: ApiEnv;
  }
}

export const configPlugin = fp(async (app: FastifyInstance) => {
  app.decorate("config", parseApiEnv(process.env));
});
