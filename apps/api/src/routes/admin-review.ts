import type { FastifyInstance } from "fastify";
import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";

import { aiAnalyses, assets, reviews, submissions, users } from "@datarights/database";

import { requirePlatformAdmin } from "../plugins/auth-context.js";
import { writeAuditLog } from "../services/audit-service.js";
import { requeueSubmissionAnalysis } from "../services/submission-pipeline.js";

const reviewBody = z.object({
  decision: z.enum(["approved", "rejected", "changes_requested"]),
  notes: z.string().max(4000).optional(),
});

export async function adminReviewRoutes(app: FastifyInstance) {
  app.get("/admin/review-queue", async (req, reply) => {
    const admin = requirePlatformAdmin(req, reply);
    if (!admin) {
      return;
    }

    const query = z
      .object({
        limit: z.coerce.number().int().min(1).max(100).optional().default(50),
        offset: z.coerce.number().int().min(0).optional().default(0),
        status: z
          .enum(["needs_review", "approved", "rejected", "analyzing"])
          .optional(),
      })
      .safeParse(req.query);
    if (!query.success) {
      return reply.code(400).send({ error: query.error.flatten() });
    }

    const statuses =
      query.data.status !== undefined
        ? [query.data.status]
        : (["needs_review", "analyzing"] as const);

    const subs = await app.db
      .select()
      .from(submissions)
      .where(inArray(submissions.status, [...statuses]))
      .orderBy(desc(submissions.updatedAt))
      .limit(query.data.limit)
      .offset(query.data.offset);

    const items = [];
    for (const sub of subs) {
      const assetRow = await app.db.query.assets.findFirst({
        where: eq(assets.id, sub.assetId),
      });
      const contributor = await app.db.query.users.findFirst({
        where: eq(users.id, sub.contributorUserId),
        columns: { email: true },
      });
      const analyses = await app.db
        .select()
        .from(aiAnalyses)
        .where(eq(aiAnalyses.submissionId, sub.id))
        .orderBy(desc(aiAnalyses.createdAt))
        .limit(1);
      const analysis = analyses[0];

      items.push({
        submission: {
          id: sub.id,
          status: sub.status,
          submittedAt: sub.submittedAt,
          updatedAt: sub.updatedAt,
        },
        contributorEmail: contributor?.email ?? null,
        asset: assetRow
          ? {
              id: assetRow.id,
              assetType: assetRow.assetType,
              mimeType: assetRow.mimeType,
              status: assetRow.status,
              sizeBytes: assetRow.sizeBytes,
              checksumSha256: assetRow.checksumSha256,
            }
          : null,
        latestAnalysis: analysis
          ? {
              id: analysis.id,
              status: analysis.status,
              verdict: analysis.verdict,
              score: analysis.score,
              completedAt: analysis.completedAt,
              provider: analysis.provider,
              model: analysis.model,
            }
          : null,
      });
    }

    return reply.send({ items });
  });

  app.get("/admin/submissions/:submissionId", async (req, reply) => {
    const admin = requirePlatformAdmin(req, reply);
    if (!admin) {
      return;
    }

    const params = z
      .object({ submissionId: z.string().uuid() })
      .safeParse(req.params);
    if (!params.success) {
      return reply.code(400).send({ error: params.error.flatten() });
    }

    const sub = await app.db.query.submissions.findFirst({
      where: eq(submissions.id, params.data.submissionId),
    });
    if (!sub) {
      return reply.code(404).send({
        error: { code: "not_found", message: "Submission not found" },
      });
    }

    const assetRow = await app.db.query.assets.findFirst({
      where: eq(assets.id, sub.assetId),
    });
    const contributor = await app.db.query.users.findFirst({
      where: eq(users.id, sub.contributorUserId),
      columns: { id: true, email: true },
    });

    const analyses = await app.db
      .select()
      .from(aiAnalyses)
      .where(eq(aiAnalyses.submissionId, sub.id))
      .orderBy(desc(aiAnalyses.createdAt));

    const reviewRows = await app.db
      .select()
      .from(reviews)
      .where(eq(reviews.submissionId, sub.id))
      .orderBy(desc(reviews.createdAt));

    return reply.send({
      submission: sub,
      contributor,
      asset: assetRow,
      analyses,
      reviews: reviewRows,
    });
  });

  app.post("/admin/submissions/:submissionId/review", async (req, reply) => {
    const admin = requirePlatformAdmin(req, reply);
    if (!admin) {
      return;
    }

    const params = z
      .object({ submissionId: z.string().uuid() })
      .safeParse(req.params);
    if (!params.success) {
      return reply.code(400).send({ error: params.error.flatten() });
    }

    const body = reviewBody.safeParse(req.body);
    if (!body.success) {
      return reply.code(400).send({ error: body.error.flatten() });
    }

    const sub = await app.db.query.submissions.findFirst({
      where: eq(submissions.id, params.data.submissionId),
    });
    if (!sub) {
      return reply.code(404).send({
        error: { code: "not_found", message: "Submission not found" },
      });
    }

    const reviewDecision = body.data.decision;

    const [review] = await app.db
      .insert(reviews)
      .values({
        submissionId: sub.id,
        reviewerUserId: admin.id,
        decision: reviewDecision,
        notes: body.data.notes ?? null,
        decidedAt: new Date(),
      })
      .returning();

    const nextSubmissionStatus =
      reviewDecision === "approved"
        ? "approved"
        : reviewDecision === "rejected"
          ? "rejected"
          : "needs_review";

    const nextAssetStatus =
      reviewDecision === "approved"
        ? "ready"
        : reviewDecision === "rejected"
          ? "rejected"
          : "quarantined";

    await app.db
      .update(submissions)
      .set({ status: nextSubmissionStatus, updatedAt: new Date() })
      .where(eq(submissions.id, sub.id));

    await app.db
      .update(assets)
      .set({ status: nextAssetStatus, updatedAt: new Date() })
      .where(
        and(eq(assets.id, sub.assetId), eq(assets.contributorUserId, sub.contributorUserId)),
      );

    await writeAuditLog(app.db, {
      actorUserId: admin.id,
      action: "submission.review.decided",
      resourceType: "submission",
      resourceId: sub.id,
      metadata: {
        decision: reviewDecision,
        reviewId: review?.id,
      },
    });

    return reply.send({ review, submissionStatus: nextSubmissionStatus });
  });

  app.post("/admin/submissions/:submissionId/reanalyze", async (req, reply) => {
    const admin = requirePlatformAdmin(req, reply);
    if (!admin) {
      return;
    }

    const params = z
      .object({ submissionId: z.string().uuid() })
      .safeParse(req.params);
    if (!params.success) {
      return reply.code(400).send({ error: params.error.flatten() });
    }

    const result = await requeueSubmissionAnalysis({
      db: app.db,
      config: app.config,
      assetService: app.assetService,
      submissionId: params.data.submissionId,
    });

    if ("error" in result) {
      const code = result.error === "not_found" ? 404 : 500;
      return reply.code(code).send({
        error: { code: result.error, message: "Could not requeue analysis" },
      });
    }

    await writeAuditLog(app.db, {
      actorUserId: admin.id,
      action: "submission.analysis.requeued",
      resourceType: "submission",
      resourceId: params.data.submissionId,
      metadata: { analysisId: result.analysisId },
    });

    return reply.send({ analysisId: result.analysisId });
  });
}
