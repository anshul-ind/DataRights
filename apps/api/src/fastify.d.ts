import "fastify";

import type { Database } from "@datarights/database";
import type { ApiEnv } from "@datarights/shared";

declare module "fastify" {
  interface FastifyInstance {
    db: Database;
    config: ApiEnv;
  }
}
