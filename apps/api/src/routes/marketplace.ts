import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { licenseTemplates } from "@datarights/database";

import {
  getDatasetQualitySummary,
  getLatestDatasetLicense,
  getPublishedDatasetBySlugOrId,
  listPublishedDatasets,
  resolveLicenseTemplateForDataset,
} from "../services/dataset-service.js";

const assetTypeSchema = z.enum([
  "video",
  "image",
  "audio",
  "document",
  "archive",
]);

export async function marketplaceRoutes(app: FastifyInstance) {
  app.get("/marketplace/datasets", async (req, reply) => {
    const query = z
      .object({
        q: z.string().max(200).optional(),
        assetType: assetTypeSchema.optional(),
        sort: z.enum(["newest", "price_asc"]).optional().default("newest"),
        limit: z.coerce.number().int().min(1).max(50).optional().default(24),
        offset: z.coerce.number().int().min(0).optional().default(0),
      })
      .safeParse(req.query);
    if (!query.success) {
      return reply.code(400).send({ error: query.error.flatten() });
    }

    const rows = await listPublishedDatasets({
      db: app.db,
      q: query.data.q,
      assetType: query.data.assetType,
      sort: query.data.sort,
      limit: query.data.limit,
      offset: query.data.offset,
    });

    return reply.send({ datasets: rows });
  });

  app.get("/marketplace/datasets/:slugOrId", async (req, reply) => {
    const params = z
      .object({ slugOrId: z.string().min(1).max(300) })
      .safeParse(req.params);
    if (!params.success) {
      return reply.code(400).send({ error: params.error.flatten() });
    }

    const dataset = await getPublishedDatasetBySlugOrId(
      app.db,
      params.data.slugOrId,
    );
    if (!dataset) {
      return reply.code(404).send({
        error: { code: "not_found", message: "Dataset not found" },
      });
    }

    const template = await resolveLicenseTemplateForDataset(app.db, dataset);
    const licenseTemplate = template
      ? {
          id: template.id,
          key: template.key,
          name: template.name,
          version: template.version,
          summary: template.summary,
          allowsAiTraining: template.allowsAiTraining,
          allowsRedistribution: template.allowsRedistribution,
          allowsCommercialUse: template.allowsCommercialUse,
          attributionRequired: template.attributionRequired,
        }
      : null;

    const datasetLicense = await getLatestDatasetLicense(
      app.db,
      dataset.id,
    );
    const quality = await getDatasetQualitySummary(app.db, dataset.id);

    return reply.send({
      dataset: {
        id: dataset.id,
        slug: dataset.slug,
        title: dataset.title,
        description: dataset.description,
        assetType: dataset.assetType,
        priceCents: dataset.priceCents,
        currency: dataset.currency,
        publishedAt: dataset.publishedAt,
        createdAt: dataset.createdAt,
      },
      licenseTemplate,
      datasetLicense: datasetLicense
        ? {
            id: datasetLicense.id,
            version: datasetLicense.version,
            termsHash: datasetLicense.termsHash,
            effectiveAt: datasetLicense.effectiveAt,
          }
        : null,
      quality,
    });
  });

  app.get("/marketplace/license-templates", async (_req, reply) => {
    const rows = await app.db
      .select({
        id: licenseTemplates.id,
        key: licenseTemplates.key,
        name: licenseTemplates.name,
        version: licenseTemplates.version,
        summary: licenseTemplates.summary,
        allowsAiTraining: licenseTemplates.allowsAiTraining,
        allowsRedistribution: licenseTemplates.allowsRedistribution,
        allowsCommercialUse: licenseTemplates.allowsCommercialUse,
        attributionRequired: licenseTemplates.attributionRequired,
      })
      .from(licenseTemplates)
      .where(eq(licenseTemplates.status, "active"));

    return reply.send({ licenseTemplates: rows });
  });
}
