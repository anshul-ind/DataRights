import { Queue, Worker, type JobsOptions } from "bullmq";
import { Redis } from "ioredis";

import type { Database } from "@datarights/database";
import type { ApiEnv } from "@datarights/shared";

import {
  markAssetAnalysisJobExhausted,
  runAssetAnalysisJob,
  type AssetAnalysisJobData,
} from "./analysis-job-processor.js";
import type { AssetService } from "./asset-service.js";
import { runDeferred } from "./deferred.js";

export const ASSET_ANALYSIS_QUEUE_NAME = "asset-analysis";

const jobOpts: JobsOptions = {
  attempts: 3,
  backoff: { type: "exponential", delay: 400 },
  removeOnComplete: { count: 500 },
  removeOnFail: { count: 200 },
};

let sharedConnection: Redis | null = null;

function getRedisConnection(url: string): Redis {
  if (!sharedConnection) {
    sharedConnection = new Redis(url, { maxRetriesPerRequest: null });
  }
  return sharedConnection;
}

let queueSingleton: Queue | null = null;

function getQueue(config: ApiEnv): Queue {
  if (!config.REDIS_URL) {
    throw new Error("REDIS_URL is required when AI_QUEUE_MODE=redis");
  }
  if (!queueSingleton) {
    queueSingleton = new Queue(ASSET_ANALYSIS_QUEUE_NAME, {
      connection: getRedisConnection(config.REDIS_URL),
    });
  }
  return queueSingleton;
}

const MAX_INLINE_ATTEMPTS = 3;

export async function enqueueAssetAnalysisJob(options: {
  db: Database;
  config: ApiEnv;
  assetService: Pick<AssetService, "retrieveAssetBytes">;
  data: AssetAnalysisJobData;
}): Promise<void> {
  const { db, config, assetService, data } = options;

  if (config.AI_QUEUE_MODE === "redis") {
    await getQueue(config).add(ASSET_ANALYSIS_QUEUE_NAME, data, jobOpts);
    return;
  }

  runDeferred(async () => {
    for (let attempt = 1; attempt <= MAX_INLINE_ATTEMPTS; attempt++) {
      try {
        await runAssetAnalysisJob({
          db,
          config,
          assetService: assetService as AssetService,
          data,
        });
        return;
      } catch (error) {
        const message = (error as Error).message ?? String(error);
        if (attempt >= MAX_INLINE_ATTEMPTS) {
          await markAssetAnalysisJobExhausted({
            db,
            data,
            errorMessage: message,
          });
        }
      }
    }
  });
}

/** Wait for inline-deferred analysis jobs (tests only). */
export async function flushPendingInlineAnalysisJobs(): Promise<void> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setTimeout(r, 25));
  }
}

export type AnalysisWorkerHandle = { close: () => Promise<void> };

export function startAssetAnalysisWorker(options: {
  config: ApiEnv;
  db: Database;
  assetService: Pick<AssetService, "retrieveAssetBytes">;
}): AnalysisWorkerHandle | null {
  const redisUrl = options.config.REDIS_URL?.trim();
  if (options.config.AI_QUEUE_MODE !== "redis" || !redisUrl) {
    return null;
  }

  const { config, db, assetService } = options;
  const connection = getRedisConnection(redisUrl);

  const worker = new Worker<AssetAnalysisJobData>(
    ASSET_ANALYSIS_QUEUE_NAME,
    async (job) => {
      await runAssetAnalysisJob({
        db,
        config,
        assetService: assetService as AssetService,
        data: job.data,
      });
    },
    { connection, concurrency: config.AI_WORKER_CONCURRENCY },
  );

  worker.on("failed", async (job, err) => {
    const attempts = job?.opts.attempts ?? 1;
    const made = job?.attemptsMade ?? 0;
    if (job && made >= attempts) {
      await markAssetAnalysisJobExhausted({
        db,
        data: job.data,
        errorMessage: err?.message ?? "job failed",
      });
    }
  });

  return {
    close: async () => {
      await worker.close();
    },
  };
}
