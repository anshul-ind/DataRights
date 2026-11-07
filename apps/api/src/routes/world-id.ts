import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { setAccessCookie } from "../lib/auth-cookies.js";
import { signAccessToken } from "../lib/jwt.js";
import { requireAuth } from "../plugins/auth-context.js";
import {
  recordVerifiedWorldIdProof,
  userHasWorldIdVerification,
} from "../services/world-id-service.js";

const proofSchema = z.object({
  nullifier_hash: z.string().min(1).max(512),
  merkle_root: z.string().min(1).max(512),
  proof: z.string().min(1).max(16_384),
  verification_level: z.enum(["orb", "device"]),
  action: z.string().min(1).max(256).optional(),
  signal_hash: z.string().min(1).max(512).optional(),
});

function cookieOptions(app: FastifyInstance) {
  return {
    secure: app.config.NODE_ENV === "production",
    domain: app.config.AUTH_COOKIE_DOMAIN,
  };
}

export async function worldIdRoutes(app: FastifyInstance) {
  app.get("/world-id/status", async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) {
      return;
    }
    const verified = await userHasWorldIdVerification(app.db, user.id);
    return reply.send({ verified });
  });

  app.post("/world-id/verify", async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) {
      return;
    }

    const parsed = proofSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: {
          code: "validation_error",
          message: "Invalid proof payload",
          details: parsed.error.flatten(),
        },
      });
    }

    const action =
      parsed.data.action ?? app.config.WORLD_ID_ACTION;

    const result = await recordVerifiedWorldIdProof(app.db, app.config, user.id, {
      nullifierHash: parsed.data.nullifier_hash,
      merkleRoot: parsed.data.merkle_root,
      proof: parsed.data.proof,
      verificationLevel: parsed.data.verification_level,
      action,
      signalHash: parsed.data.signal_hash,
    });

    if (!result.ok) {
      return reply.code(result.statusCode).send({
        error: {
          code: result.code,
          message: result.message,
        },
      });
    }

    const accessToken = signAccessToken(
      user.id,
      app.config.JWT_SECRET,
      app.config.AUTH_ACCESS_TTL_SECONDS,
      user.platformRole,
      true,
    );

    setAccessCookie(
      reply,
      accessToken,
      app.config.AUTH_ACCESS_TTL_SECONDS,
      cookieOptions(app),
    );

    return reply.send({
      verified: true,
      accessToken,
      expiresIn: app.config.AUTH_ACCESS_TTL_SECONDS,
    });
  });
}
