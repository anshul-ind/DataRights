import { eq } from "drizzle-orm";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import fp from "fastify-plugin";

import { users, type users as UsersTable } from "@datarights/database";

import { ACCESS_COOKIE } from "../lib/auth-cookies.js";
import { verifyAccessToken } from "../lib/jwt.js";

type UserRow = typeof UsersTable.$inferSelect;

declare module "fastify" {
  interface FastifyRequest {
    /** Present when Authorization Bearer is valid; null when absent or invalid. */
    authUser: UserRow | null;
    /**
     * Mirrors the access JWT claim when authUser is set via Bearer token.
     * Missing/legacy tokens are treated as false.
     */
    authWorldIdVerified: boolean;
  }
}

function getBearerToken(req: FastifyRequest): string | null {
  const raw = req.headers.authorization;
  if (!raw?.startsWith("Bearer ")) {
    return null;
  }
  return raw.slice("Bearer ".length).trim() || null;
}

/** Bearer first (API clients), then httpOnly session cookie (browser). */
function getAccessToken(req: FastifyRequest): string | null {
  const bearer = getBearerToken(req);
  if (bearer) {
    return bearer;
  }
  const cookieToken = req.cookies?.[ACCESS_COOKIE];
  return cookieToken && cookieToken.trim().length > 0 ? cookieToken.trim() : null;
}

export const authContextPlugin = fp(async (app: FastifyInstance) => {
  app.decorateRequest("authUser", null);
  app.decorateRequest("authWorldIdVerified", false);
  app.decorateRequest("agentKey", null);

  app.addHook("onRequest", async (req) => {
    req.authUser = null;
    req.authWorldIdVerified = false;
    const token = getAccessToken(req);
    if (!token) {
      return;
    }

    try {
      const claims = verifyAccessToken(token, app.config.JWT_SECRET);
      req.authWorldIdVerified = claims.worldIdVerified === true;
      const row = await app.db.query.users.findFirst({
        where: eq(users.id, claims.sub),
      });
      req.authUser = row ?? null;
    } catch {
      req.authUser = null;
      req.authWorldIdVerified = false;
    }
  });
});

export function sendUnauthorized(reply: FastifyReply) {
  return reply.code(401).send({
    error: {
      code: "unauthorized",
      message: "Authentication required",
    },
  });
}

export function sendForbidden(
  reply: FastifyReply,
  message = "Insufficient permissions",
) {
  return reply.code(403).send({
    error: { code: "forbidden", message },
  });
}

export function sendVerificationRequired(reply: FastifyReply) {
  return reply.code(403).send({
    error: {
      code: "verification_required",
      message:
        "World ID verification is required before uploading or completing uploads",
    },
  });
}

/** Returns the authenticated user or sends 401 and returns null. */
export function requireAuth(req: FastifyRequest, reply: FastifyReply) {
  if (!req.authUser) {
    sendUnauthorized(reply);
    return null;
  }
  return req.authUser;
}

/** Contributor upload flows require a World-ID minted access token (claim or refreshed). */
export function requireContributorWorldIdVerified(
  req: FastifyRequest,
  reply: FastifyReply,
): UserRow | null {
  const user = requireAuth(req, reply);
  if (!user) {
    return null;
  }
  if (!req.authWorldIdVerified) {
    sendVerificationRequired(reply);
    return null;
  }
  return user;
}

/** Returns the user only when they are a platform admin; otherwise 403. */
export function requirePlatformAdmin(
  req: FastifyRequest,
  reply: FastifyReply,
) {
  const user = requireAuth(req, reply);
  if (!user) {
    return null;
  }
  if (user.platformRole !== "platform_admin") {
    sendForbidden(reply, "Platform administrator role required");
    return null;
  }
  return user;
}
