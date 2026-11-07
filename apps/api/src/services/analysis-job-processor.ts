import { and, eq } from "drizzle-orm";

import {
  aiAnalyses,
  assets,
  submissions,
  type Database,
} from "@datarights/database";
import type { ApiEnv } from "@datarights/shared";

import { createAiProvider } from "./ai/index.js";
import { createAnalyzerRegistry } from "./analyzers/index.js";
import type { AnalyzerResult } from "./analyzers/types.js";
import { writeAuditLog } from "./audit-service.js";
import type { AssetService } from "./asset-service.js";

export type AssetAnalysisJobData = {
  submissionId: string;
  analysisId: string;
  assetId: string;
  contributorUserId: string;
};

/**
 * Runs one analysis attempt. BullMQ (or the inline driver) applies retries via job attempts.
 * On final failure the queue `failed` handler should call `markAssetAnalysisJobExhausted`.
 */
export async function runAssetAnalysisJob(options: {
  db: Database;
  config: ApiEnv;
  assetService: AssetService;
  data: AssetAnalysisJobData;
}): Promise<void> {
  const { db, config, assetService, data } = options;

  const [submission] = await db
    .select()
    .from(submissions)
    .where(eq(submissions.id, data.submissionId))
    .limit(1);
  const [analysisRow] = await db
    .select()
    .from(aiAnalyses)
    .where(eq(aiAnalyses.id, data.analysisId))
    .limit(1);

  if (!submission || !analysisRow) {
    return;
  }

  if (analysisRow.status === "completed" || analysisRow.status === "failed") {
    return;
  }

  await db
    .update(aiAnalyses)
    .set({
      status: "running",
      startedAt: analysisRow.startedAt ?? new Date(),
    })
    .where(eq(aiAnalyses.id, data.analysisId));

  await db
    .update(submissions)
    .set({ status: "analyzing", updatedAt: new Date() })
    .where(eq(submissions.id, data.submissionId));

  try {
    const { bytes, asset } = await assetService.retrieveAssetBytes(data.assetId);
    const analyzers = createAnalyzerRegistry();
    const analyzer = analyzers.get(asset.assetType);
    const structural: AnalyzerResult = await analyzer.analyze({
      bytes,
      mimeType: asset.mimeType,
      filename: asset.originalFilename,
    });

    const ai = createAiProvider(config);
    const aiOut = await ai.analyze({
      assetId: data.assetId,
      contributorUserId: data.contributorUserId,
      assetType: asset.assetType,
      mimeType: asset.mimeType,
      checksumSha256: asset.checksumSha256,
      sizeBytes: Number(asset.sizeBytes),
      bytes,
      structuralResult: structural,
    });

    const now = new Date();
    await db
      .update(aiAnalyses)
      .set({
        status: "completed",
        verdict: aiOut.verdict,
        score: aiOut.score,
        report: aiOut.report as unknown as Record<string, unknown>,
        providerMeta: {
          ...aiOut.providerMeta,
          providerId: ai.id,
        },
        errorMessage: null,
        completedAt: now,
      })
      .where(eq(aiAnalyses.id, data.analysisId));

    await db
      .update(submissions)
      .set({ status: "needs_review", updatedAt: now })
      .where(eq(submissions.id, data.submissionId));

    await db
      .update(assets)
      .set({ status: "ready", updatedAt: now })
      .where(eq(assets.id, data.assetId));

    await writeAuditLog(db, {
      actorUserId: data.contributorUserId,
      action: "submission.ai.completed",
      resourceType: "submission",
      resourceId: data.submissionId,
      metadata: {
        analysisId: data.analysisId,
        verdict: aiOut.verdict,
        providerMode: aiOut.report.providerMode,
        aiProvider: ai.id,
      },
    });
  } catch (error) {
    const message = (error as Error).message ?? String(error);
    await db
      .update(aiAnalyses)
      .set({
        status: "queued",
        errorMessage: message,
      })
      .where(eq(aiAnalyses.id, data.analysisId));
    throw error;
  }
}

export async function markAssetAnalysisJobExhausted(options: {
  db: Database;
  data: AssetAnalysisJobData;
  errorMessage: string;
}): Promise<void> {
  const { db, data, errorMessage } = options;
  const now = new Date();

  await db
    .update(aiAnalyses)
    .set({
      status: "failed",
      errorMessage,
      completedAt: now,
    })
    .where(eq(aiAnalyses.id, data.analysisId));

  await db
    .update(submissions)
    .set({ status: "needs_review", updatedAt: now })
    .where(eq(submissions.id, data.submissionId));

  await db
    .update(assets)
    .set({ status: "quarantined", updatedAt: now })
    .where(
      and(
        eq(assets.id, data.assetId),
        eq(assets.contributorUserId, data.contributorUserId),
      ),
    );

  await writeAuditLog(db, {
    actorUserId: data.contributorUserId,
    action: "submission.ai.failed",
    resourceType: "submission",
    resourceId: data.submissionId,
    metadata: {
      analysisId: data.analysisId,
      error: errorMessage,
    },
  });
}
