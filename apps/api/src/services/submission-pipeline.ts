import { eq } from "drizzle-orm";

import {
  aiAnalyses,
  assets,
  submissions,
  type Database,
} from "@datarights/database";
import type { ApiEnv } from "@datarights/shared";

import { enqueueAssetAnalysisJob } from "./analysis-queue.js";
import type { AssetService } from "./asset-service.js";

/**
 * After upload completes: create submission + queued AI analysis row and enqueue BullMQ (or inline) job.
 */
export async function startSubmissionAfterUpload(options: {
  db: Database;
  config: ApiEnv;
  assetService: Pick<AssetService, "retrieveAssetBytes">;
  contributorUserId: string;
  assetId: string;
}): Promise<void> {
  const { db, config, assetService, contributorUserId, assetId } = options;

  const [submission] = await db
    .insert(submissions)
    .values({
      contributorUserId,
      assetId,
      status: "submitted",
      submittedAt: new Date(),
    })
    .returning({ id: submissions.id });

  if (!submission) {
    throw new Error("Failed to create submission");
  }

  const providerLabel =
    config.AI_PROVIDER === "real" ? "openai" : "mock";

  const [analysis] = await db
    .insert(aiAnalyses)
    .values({
      submissionId: submission.id,
      provider: providerLabel,
      model:
        config.AI_PROVIDER === "real" ? config.OPENAI_MODEL : "mock-deterministic-v1",
      status: "queued",
    })
    .returning({ id: aiAnalyses.id });

  if (!analysis) {
    throw new Error("Failed to create ai analysis");
  }

  await enqueueAssetAnalysisJob({
    db,
    config,
    assetService,
    data: {
      submissionId: submission.id,
      analysisId: analysis.id,
      assetId,
      contributorUserId,
    },
  });
}

/** Admin-only: re-run analysis for a submission (e.g. after infra fix). */
export async function requeueSubmissionAnalysis(options: {
  db: Database;
  config: ApiEnv;
  assetService: Pick<AssetService, "retrieveAssetBytes">;
  submissionId: string;
}): Promise<{ analysisId: string } | { error: string }> {
  const { db, config, assetService, submissionId } = options;

  const row = await db.query.submissions.findFirst({
    where: eq(submissions.id, submissionId),
  });
  if (!row) {
    return { error: "not_found" };
  }

  const providerLabel =
    config.AI_PROVIDER === "real" ? "openai" : "mock";

  const [analysis] = await db
    .insert(aiAnalyses)
    .values({
      submissionId,
      provider: providerLabel,
      model:
        config.AI_PROVIDER === "real" ? config.OPENAI_MODEL : "mock-deterministic-v1",
      status: "queued",
    })
    .returning({ id: aiAnalyses.id });

  if (!analysis) {
    return { error: "insert_failed" };
  }

  await db
    .update(submissions)
    .set({ status: "analyzing", updatedAt: new Date() })
    .where(eq(submissions.id, submissionId));

  await db
    .update(assets)
    .set({ status: "scanning", updatedAt: new Date() })
    .where(eq(assets.id, row.assetId));

  await enqueueAssetAnalysisJob({
    db,
    config,
    assetService,
    data: {
      submissionId,
      analysisId: analysis.id,
      assetId: row.assetId,
      contributorUserId: row.contributorUserId,
    },
  });

  return { analysisId: analysis.id };
}
