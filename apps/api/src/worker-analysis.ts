import { buildApp } from "./app.js";
import { loadEnv } from "./load-env.js";
import { startAssetAnalysisWorker } from "./services/analysis-queue.js";

loadEnv();

/**
 * Standalone BullMQ worker for asset-analysis jobs (AI_QUEUE_MODE=redis).
 * Run: `pnpm --filter @datarights/api worker:analysis`
 */
async function main() {
  const app = await buildApp({ logger: true });
  const handle = startAssetAnalysisWorker({
    config: app.config,
    db: app.db,
    assetService: app.assetService,
  });
  if (!handle) {
    console.error(
      "Worker not started: set AI_QUEUE_MODE=redis and REDIS_URL",
    );
    process.exit(1);
  }

  const shutdown = async () => {
    await handle.close();
    await app.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  app.log.info("Asset analysis worker running");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
