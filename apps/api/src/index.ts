import { buildApp } from "./app.js";
import { loadEnv } from "./load-env.js";
import { startAssetAnalysisWorker } from "./services/analysis-queue.js";

loadEnv();

async function main() {
  const app = await buildApp();

  if (app.config.AI_EMBEDDED_WORKER && app.config.AI_QUEUE_MODE === "redis") {
    startAssetAnalysisWorker({
      config: app.config,
      db: app.db,
      assetService: app.assetService,
    });
  }

  const host = app.config.API_HOST;
  const port = app.config.API_PORT;

  await app.listen({ host, port });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
