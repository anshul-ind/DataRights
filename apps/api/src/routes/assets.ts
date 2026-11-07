import type { FastifyInstance, FastifyReply } from "fastify";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";

import { accessGrants } from "@datarights/database";

import {
  requireAuth,
  requireContributorWorldIdVerified,
} from "../plugins/auth-context.js";
import {
  AssetServiceError,
  type AssetService,
} from "../services/asset-service.js";
import { writeAuditLog } from "../services/audit-service.js";
import { assertGrantTokenAllowsAssetDownload } from "../services/grant-access-service.js";

const assetTypeSchema = z.enum([
  "video",
  "image",
  "audio",
  "document",
  "archive",
]);

const checksumSchema = z
  .string()
  .regex(/^[0-9a-f]{64}$/i, "must be a 64-character SHA-256 hex digest");

const createSessionBody = z.object({
  assetType: assetTypeSchema,
  mimeType: z.string().min(1).max(255),
  originalFilename: z.string().min(1).max(512).optional(),
  sizeBytes: z.number().int().positive(),
  checksumSha256: checksumSchema,
  chunkSize: z.number().int().positive().optional(),
});

const uploadParams = z.object({ uploadId: z.string().uuid() });
const chunkParams = z.object({
  uploadId: z.string().uuid(),
  index: z.coerce.number().int().min(0),
});
const assetParams = z.object({ assetId: z.string().uuid() });

const CHUNK_BODY_LIMIT = 32 * 1024 * 1024;

function sendError(reply: FastifyReply, error: unknown) {
  if (error instanceof AssetServiceError) {
    return reply.code(error.statusCode).send({
      error: { code: error.code, message: error.message },
    });
  }
  return null;
}

function validationError(reply: FastifyReply, error: z.ZodError) {
  return reply.code(400).send({
    error: {
      code: "validation_error",
      message: "Request validation failed",
      details: error.flatten(),
    },
  });
}

export async function assetRoutes(app: FastifyInstance) {
  function service(): AssetService {
    return app.assetService;
  }

  app.post("/assets/upload-sessions", async (req, reply) => {
    const user = requireContributorWorldIdVerified(req, reply);
    if (!user) {
      return;
    }

    const body = createSessionBody.safeParse(req.body);
    if (!body.success) {
      return validationError(reply, body.error);
    }

    try {
      const session = await service().createUploadSession({
        contributorUserId: user.id,
        ...body.data,
      });
      return reply.code(201).send(session);
    } catch (error) {
      const sent = sendError(reply, error);
      if (sent) {
        return sent;
      }
      req.log.error({ err: error }, "create upload session failed");
      return reply.code(500).send({
        error: { code: "internal_error", message: "Upload could not be started" },
      });
    }
  });

  app.put(
    "/assets/upload-sessions/:uploadId/chunks/:index",
    { bodyLimit: CHUNK_BODY_LIMIT },
    async (req, reply) => {
      const user = requireContributorWorldIdVerified(req, reply);
      if (!user) {
        return;
      }

      const params = chunkParams.safeParse(req.params);
      if (!params.success) {
        return validationError(reply, params.error);
      }

      if (!Buffer.isBuffer(req.body)) {
        return reply.code(415).send({
          error: {
            code: "unsupported_media_type",
            message: "Send chunks as application/octet-stream",
          },
        });
      }

      const header = req.headers["x-chunk-sha256"];
      const chunkChecksum = Array.isArray(header) ? header[0] : header;
      if (!chunkChecksum) {
        return reply.code(400).send({
          error: {
            code: "validation_error",
            message: "x-chunk-sha256 header is required",
          },
        });
      }

      try {
        const result = await service().storeChunk({
          contributorUserId: user.id,
          uploadId: params.data.uploadId,
          index: params.data.index,
          data: req.body,
          chunkChecksumSha256: chunkChecksum,
        });
        return reply.send(result);
      } catch (error) {
        const sent = sendError(reply, error);
        if (sent) {
          return sent;
        }
        req.log.error({ err: error }, "store chunk failed");
        return reply.code(500).send({
          error: { code: "internal_error", message: "Chunk could not be stored" },
        });
      }
    },
  );

  app.post(
    "/assets/upload-sessions/:uploadId/complete",
    async (req, reply) => {
      const user = requireContributorWorldIdVerified(req, reply);
      if (!user) {
        return;
      }

      const params = uploadParams.safeParse(req.params);
      if (!params.success) {
        return validationError(reply, params.error);
      }

      try {
        const asset = await service().completeUpload({
          contributorUserId: user.id,
          uploadId: params.data.uploadId,
        });
        return reply.code(201).send({ asset });
      } catch (error) {
        const sent = sendError(reply, error);
        if (sent) {
          return sent;
        }
        req.log.error({ err: error }, "complete upload failed");
        return reply.code(500).send({
          error: {
            code: "internal_error",
            message: "Upload could not be completed",
          },
        });
      }
    },
  );

  app.delete(
    "/assets/upload-sessions/:uploadId",
    async (req, reply) => {
      const user = requireContributorWorldIdVerified(req, reply);
      if (!user) {
        return;
      }

      const params = uploadParams.safeParse(req.params);
      if (!params.success) {
        return validationError(reply, params.error);
      }

      try {
        await service().cancelUpload({
          contributorUserId: user.id,
          uploadId: params.data.uploadId,
        });
        return reply.code(204).send();
      } catch (error) {
        const sent = sendError(reply, error);
        if (sent) {
          return sent;
        }
        req.log.error({ err: error }, "cancel upload failed");
        return reply.code(500).send({
          error: { code: "internal_error", message: "Upload could not be cancelled" },
        });
      }
    },
  );

  app.get("/assets/:assetId/download", async (req, reply) => {
    const params = assetParams.safeParse(req.params);
    if (!params.success) {
      return validationError(reply, params.error);
    }

    const rawGrant =
      typeof req.query === "object" && req.query !== null && "access_grant" in req.query
        ? req.query.access_grant
        : undefined;
    const accessGrant =
      typeof rawGrant === "string"
        ? rawGrant
        : Array.isArray(rawGrant)
          ? rawGrant[0]
          : "";

    if (!accessGrant || accessGrant.length < 16 || accessGrant.length > 128) {
      return reply.code(403).send({
        error: {
          code: "grant_required",
          message:
            "A valid access grant is required to download dataset assets",
        },
      });
    }

    const gate = await assertGrantTokenAllowsAssetDownload({
      db: app.db,
      accessToken: accessGrant,
      assetId: params.data.assetId,
    });

    if (!gate.ok) {
      return reply.code(403).send({
        error: {
          code: "grant_required",
          message:
            "A valid access grant is required to download dataset assets",
        },
      });
    }

    try {
      const { bytes, asset } = await service().retrieveAssetBytes(
        params.data.assetId,
      );

      await app.db
        .update(accessGrants)
        .set({
          downloadCount: sql`${accessGrants.downloadCount} + 1`,
        })
        .where(eq(accessGrants.id, gate.grant.id));

      await writeAuditLog(app.db, {
        organizationId: gate.grant.organizationId,
        actorUserId: gate.grant.issuedToUserId ?? undefined,
        action: "asset.downloaded",
        resourceType: "asset",
        resourceId: params.data.assetId,
        metadata: {
          accessGrantId: gate.grant.id,
          mimeType: asset.mimeType,
          byteLength: bytes.byteLength,
        },
      });

      reply.header("content-type", asset.mimeType);
      reply.header(
        "content-disposition",
        `attachment; filename="${encodeURIComponent(asset.originalFilename ?? "asset.bin")}"`,
      );
      return reply.send(bytes);
    } catch (error) {
      const sent = sendError(reply, error);
      if (sent) {
        return sent;
      }
      req.log.error({ err: error }, "download asset failed");
      return reply.code(500).send({
        error: { code: "internal_error", message: "Download failed" },
      });
    }
  });

  app.get("/assets/:assetId", async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) {
      return;
    }

    const params = assetParams.safeParse(req.params);
    if (!params.success) {
      return validationError(reply, params.error);
    }

    try {
      const asset = await service().getAssetForContributor(
        params.data.assetId,
        user.id,
      );
      return reply.send({ asset });
    } catch (error) {
      const sent = sendError(reply, error);
      if (sent) {
        return sent;
      }
      req.log.error({ err: error }, "get asset failed");
      return reply.code(500).send({
        error: { code: "internal_error", message: "Asset could not be read" },
      });
    }
  });

  app.post("/assets/:assetId/analyze", async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) {
      return;
    }

    const params = assetParams.safeParse(req.params);
    if (!params.success) {
      return validationError(reply, params.error);
    }

    try {
      const result = await service().analyzeAsset({
        assetId: params.data.assetId,
        contributorUserId: user.id,
      });
      return reply.send({ analysis: result });
    } catch (error) {
      const sent = sendError(reply, error);
      if (sent) {
        return sent;
      }
      req.log.error({ err: error }, "analyze asset failed");
      return reply.code(500).send({
        error: { code: "internal_error", message: "Asset could not be analyzed" },
      });
    }
  });
}
