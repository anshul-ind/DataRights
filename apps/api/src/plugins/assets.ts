import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";

import {
  createAssetService,
  type AssetService,
} from "../services/asset-service.js";

declare module "fastify" {
  interface FastifyInstance {
    assetService: AssetService;
  }
}

export const assetServicePlugin = fp(async (app: FastifyInstance) => {
  app.decorate(
    "assetService",
    createAssetService({ db: app.db, config: app.config }),
  );
});
