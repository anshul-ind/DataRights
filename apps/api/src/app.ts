import type { Database } from "@datarights/database";
import Fastify from "fastify";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";

import { authContextPlugin } from "./plugins/auth-context.js";
import { securityHeadersPlugin } from "./plugins/security-headers.js";
import { assetServicePlugin } from "./plugins/assets.js";
import { configPlugin } from "./plugins/config.js";
import { dbPlugin } from "./plugins/db.js";
import { injectDbPlugin } from "./plugins/inject-db.js";
import { jsonWithRawPlugin } from "./plugins/json-with-raw.js";
import { adminRoutes } from "./routes/admin.js";
import { adminReviewRoutes } from "./routes/admin-review.js";
import { assetRoutes } from "./routes/assets.js";
import { authRoutes } from "./routes/auth.js";
import { agentApiRoutes } from "./routes/agent-api.js";
import { agentKeyRoutes } from "./routes/agent-keys.js";
import { contributorEarningsRoutes } from "./routes/contributor-earnings.js";
import { contributorDatasetRoutes } from "./routes/datasets.js";
import { healthRoutes } from "./routes/health.js";
import { meRoutes } from "./routes/me.js";
import { marketplaceRoutes } from "./routes/marketplace.js";
import { organizationRoutes } from "./routes/organizations.js";
import { paymentRoutes } from "./routes/payments.js";
import { quoteRoutes } from "./routes/quotes.js";
import { publicStatusRoutes } from "./routes/public-status.js";
import { worldIdRoutes } from "./routes/world-id.js";

export type BuildAppOptions = {
  /** In-memory / test DB (skips TCP pool). Production uses Postgres via dbPlugin. */
  db?: Database;
  logger?: boolean;
};

export async function buildApp(opts: BuildAppOptions = {}) {
  const app = Fastify({ logger: opts.logger ?? true });

  await app.register(configPlugin);

  const allowedOrigins = app.config.WEB_ORIGIN.split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  await app.register(cors, {
    credentials: true,
    origin: (origin, cb) => {
      // Same-origin / server-to-server requests have no Origin header.
      if (!origin || allowedOrigins.includes(origin)) {
        cb(null, true);
        return;
      }
      cb(null, false);
    },
  });
  await app.register(cookie);
  await app.register(securityHeadersPlugin);

  // Encrypted chunk uploads are raw bytes; never parsed as JSON.
  app.addContentTypeParser(
    "application/octet-stream",
    { parseAs: "buffer" },
    (_req, body, done) => {
      done(null, body);
    },
  );

  await app.register(jsonWithRawPlugin);

  if (opts.db) {
    await app.register(injectDbPlugin, { db: opts.db });
  } else {
    await app.register(dbPlugin);
  }
  await app.register(authContextPlugin);
  await app.register(assetServicePlugin);

  await app.register(healthRoutes);
  await app.register(async (instance) => {
    await instance.register(publicStatusRoutes, { prefix: "/v1" });
    await instance.register(authRoutes, { prefix: "/v1" });
    await instance.register(meRoutes, { prefix: "/v1" });
    await instance.register(worldIdRoutes, { prefix: "/v1" });
    await instance.register(organizationRoutes, { prefix: "/v1" });
    await instance.register(adminRoutes, { prefix: "/v1" });
    await instance.register(adminReviewRoutes, { prefix: "/v1" });
    await instance.register(marketplaceRoutes, { prefix: "/v1" });
    await instance.register(contributorDatasetRoutes, { prefix: "/v1" });
    await instance.register(contributorEarningsRoutes, { prefix: "/v1" });
    await instance.register(quoteRoutes, { prefix: "/v1" });
    await instance.register(paymentRoutes, { prefix: "/v1" });
    await instance.register(agentKeyRoutes, { prefix: "/v1" });
    await instance.register(agentApiRoutes, { prefix: "/v1" });
    await instance.register(assetRoutes, { prefix: "/v1" });
  });

  return app;
}
