import type { FastifyInstance } from "fastify";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { datasets } from "@datarights/database";

import { requireAuth, requireContributorWorldIdVerified } from "../plugins/auth-context.js";
import { writeAuditLog } from "../services/audit-service.js";
import {
  addApprovedSubmissionsToDataset,
  createContributorDataset,
  publishContributorDataset,
} from "../services/dataset-service.js";

const datasetIdParams = z.object({
  datasetId: z.string().uuid(),
});

const createBody = z.object({
  title: z.string().min(1).max(300),
  description: z.string().max(8000).optional(),
  assetType: z
    .enum(["video", "image", "audio", "document", "archive"])
    .optional(),
  licenseTemplateId: z.string().uuid().optional(),
});

const addItemsBody = z.object({
  submissionIds: z.array(z.string().uuid()).min(1).max(100),
});

const publishBody = z.object({
  licenseTemplateId: z.string().uuid().optional(),
});

export async function contributorDatasetRoutes(app: FastifyInstance) {
  app.post("/contributor/datasets", async (req, reply) => {
    const user = requireContributorWorldIdVerified(req, reply);
    if (!user) {
      return;
    }

    const body = createBody.safeParse(req.body);
    if (!body.success) {
      return reply.code(400).send({ error: body.error.flatten() });
    }

    const dataset = await createContributorDataset({
      db: app.db,
      contributorUserId: user.id,
      title: body.data.title,
      description: body.data.description,
      assetType: body.data.assetType,
      licenseTemplateId: body.data.licenseTemplateId ?? null,
    });

    await writeAuditLog(app.db, {
      actorUserId: user.id,
      action: "dataset.created",
      resourceType: "dataset",
      resourceId: dataset.id,
      ip: req.ip,
      metadata: { slug: dataset.slug },
    });

    return reply.code(201).send({ dataset });
  });

  app.post("/contributor/datasets/:datasetId/items", async (req, reply) => {
    const user = requireContributorWorldIdVerified(req, reply);
    if (!user) {
      return;
    }

    const params = datasetIdParams.safeParse(req.params);
    if (!params.success) {
      return reply.code(400).send({ error: params.error.flatten() });
    }

    const body = addItemsBody.safeParse(req.body);
    if (!body.success) {
      return reply.code(400).send({ error: body.error.flatten() });
    }

    const result = await addApprovedSubmissionsToDataset({
      db: app.db,
      contributorUserId: user.id,
      datasetId: params.data.datasetId,
      submissionIds: body.data.submissionIds,
    });

    if ("error" in result) {
      if (result.error === "forbidden") {
        return reply.code(403).send({
          error: { code: "forbidden", message: "Not allowed to edit this dataset" },
        });
      }
      if (result.error === "immutable") {
        return reply.code(409).send({
          error: {
            code: "immutable",
            message: "Dataset is published or archived and cannot be changed",
          },
        });
      }
    }

    await writeAuditLog(app.db, {
      actorUserId: user.id,
      action: "dataset.items_added",
      resourceType: "dataset",
      resourceId: params.data.datasetId,
      ip: req.ip,
      metadata: { count: result.added.length },
    });

    return reply.send({ addedSubmissionIds: result.added });
  });

  app.post("/contributor/datasets/:datasetId/publish", async (req, reply) => {
    const user = requireContributorWorldIdVerified(req, reply);
    if (!user) {
      return;
    }

    const params = datasetIdParams.safeParse(req.params);
    if (!params.success) {
      return reply.code(400).send({ error: params.error.flatten() });
    }

    const body = publishBody.safeParse(req.body ?? {});
    if (!body.success) {
      return reply.code(400).send({ error: body.error.flatten() });
    }

    const result = await publishContributorDataset({
      db: app.db,
      contributorUserId: user.id,
      datasetId: params.data.datasetId,
      licenseTemplateId: body.data.licenseTemplateId,
    });

    if ("error" in result) {
      const map: Record<string, { status: number; code: string; message: string }> =
        {
          forbidden: {
            status: 403,
            code: "forbidden",
            message: "Not allowed to publish this dataset",
          },
          already_published: {
            status: 409,
            code: "already_published",
            message: "Dataset is already published",
          },
          no_items: {
            status: 400,
            code: "no_items",
            message: "Add at least one approved submission before publishing",
          },
          no_license_template: {
            status: 400,
            code: "no_license_template",
            message: "Pick an active license template",
          },
          invalid_license_template: {
            status: 400,
            code: "invalid_license_template",
            message: "License template is missing or not active",
          },
          update_failed: {
            status: 500,
            code: "internal_error",
            message: "Could not publish dataset",
          },
        };
      const err = map[result.error as keyof typeof map];
      if (!err) {
        return reply.code(500).send({
          error: { code: "internal_error", message: "Unexpected publish error" },
        });
      }
      return reply.code(err.status).send({
        error: { code: err.code, message: err.message },
      });
    }

    await writeAuditLog(app.db, {
      actorUserId: user.id,
      action: "dataset.published",
      resourceType: "dataset",
      resourceId: result.dataset.id,
      ip: req.ip,
      metadata: { slug: result.dataset.slug },
    });

    return reply.send({ dataset: result.dataset });
  });

  app.get("/contributor/datasets/:datasetId", async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) {
      return;
    }

    const params = datasetIdParams.safeParse(req.params);
    if (!params.success) {
      return reply.code(400).send({ error: params.error.flatten() });
    }

    const ds = await app.db.query.datasets.findFirst({
      where: and(
        eq(datasets.id, params.data.datasetId),
        eq(datasets.createdByUserId, user.id),
      ),
    });
    if (!ds) {
      return reply.code(404).send({
        error: { code: "not_found", message: "Dataset not found" },
      });
    }

    return reply.send({ dataset: ds });
  });
}
