import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";

import {
  clearAuthCookies,
  readRefreshToken,
  setAuthCookies,
} from "../lib/auth-cookies.js";
import { createFixedWindowLimiter } from "../lib/rate-limit.js";
import {
  loginUser,
  refreshSession,
  registerUser,
  revokeSession,
} from "../services/auth-service.js";

const credentialsSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(1).optional(),
});

function cookieOptions(app: FastifyInstance) {
  return {
    secure: app.config.NODE_ENV === "production",
    domain: app.config.AUTH_COOKIE_DOMAIN,
  };
}

function cookieTtls(app: FastifyInstance) {
  return {
    accessSeconds: app.config.AUTH_ACCESS_TTL_SECONDS,
    refreshSeconds: app.config.AUTH_REFRESH_TTL_SECONDS,
  };
}

/** POST-only credential routes: a mistaken GET (browser bar, prefetch) returns 405, not Fastify's generic 404. */
function methodNotAllowedAuth(reply: FastifyReply, allow: string) {
  reply.header("allow", allow);
  return reply.code(405).send({
    error: {
      code: "method_not_allowed",
      message: `Use POST for this endpoint (${allow})`,
    },
  });
}

function isDatabaseUnavailable(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const e = error as NodeJS.ErrnoException & { code?: string; cause?: unknown };
  const code = e.code;
  if (code === "ECONNREFUSED" || code === "ENOTFOUND" || code === "ETIMEDOUT") {
    return true;
  }
  const msg = String((e as Error).message ?? "").toLowerCase();
  if (
    msg.includes("econnrefused") ||
    msg.includes("connection refused") ||
    msg.includes("connect timeout") ||
    msg.includes("getaddrinfo")
  ) {
    return true;
  }
  if (e.cause) {
    return isDatabaseUnavailable(e.cause);
  }
  return false;
}

export async function authRoutes(app: FastifyInstance) {
  const credentialLimiter = createFixedWindowLimiter({
    windowMs: 60_000,
    max: app.config.AUTH_RATE_LIMIT_PER_MINUTE,
  });

  app.get("/auth/register", (_req, reply) =>
    methodNotAllowedAuth(reply, "POST"),
  );
  app.get("/auth/login", (_req, reply) => methodNotAllowedAuth(reply, "POST"));
  app.get("/auth/refresh", (_req, reply) =>
    methodNotAllowedAuth(reply, "POST"),
  );
  app.get("/auth/logout", (_req, reply) =>
    methodNotAllowedAuth(reply, "POST"),
  );

  function enforceCredentialRateLimit(
    ip: string,
  ): { allowed: true } | { allowed: false; retryAfterMs: number } {
    const result = credentialLimiter(ip);
    return result.allowed
      ? { allowed: true }
      : { allowed: false, retryAfterMs: result.retryAfterMs };
  }

  app.post("/auth/register", async (req, reply) => {
    const limit = enforceCredentialRateLimit(req.ip);
    if (!limit.allowed) {
      reply.header("retry-after", Math.ceil(limit.retryAfterMs / 1000));
      return reply.code(429).send({
        error: { code: "rate_limited", message: "Too many attempts" },
      });
    }

    const parsed = credentialsSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: { code: "validation_error", details: parsed.error.flatten() },
      });
    }

    try {
      const result = await registerUser(app.db, parsed.data, {
        jwtSecret: app.config.JWT_SECRET,
        accessTtlSeconds: app.config.AUTH_ACCESS_TTL_SECONDS,
        refreshTtlSeconds: app.config.AUTH_REFRESH_TTL_SECONDS,
      });

      setAuthCookies(
        reply,
        {
          accessToken: result.accessToken,
          refreshToken: result.refreshToken,
        },
        cookieTtls(app),
        cookieOptions(app),
      );

      return reply.code(201).send({
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
        expiresIn: app.config.AUTH_ACCESS_TTL_SECONDS,
        user: {
          id: result.user.id,
          email: result.user.email,
          platformRole: result.user.platformRole,
          createdAt: result.user.createdAt,
        },
      });
    } catch (e: unknown) {
      if (isDatabaseUnavailable(e)) {
        return reply.code(503).send({
          error: {
            code: "database_unavailable",
            message:
              "Cannot reach the database. Start Postgres (see README / docker-compose) and check DATABASE_URL.",
          },
        });
      }
      const pgCode =
        typeof e === "object" &&
        e !== null &&
        "cause" in e &&
        typeof (e as { cause?: { code?: string } }).cause === "object" &&
        (e as { cause?: { code?: string } }).cause?.code === "23505"
          ? "23505"
          : typeof e === "object" && e !== null && "code" in e
            ? String((e as { code?: string }).code)
            : "";
      if (pgCode === "23505") {
        return reply.code(409).send({
          error: { code: "email_in_use", message: "Email is already registered" },
        });
      }
      throw e;
    }
  });

  app.post("/auth/login", async (req, reply) => {
    const limit = enforceCredentialRateLimit(req.ip);
    if (!limit.allowed) {
      reply.header("retry-after", Math.ceil(limit.retryAfterMs / 1000));
      return reply.code(429).send({
        error: { code: "rate_limited", message: "Too many attempts" },
      });
    }

    const parsed = credentialsSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: { code: "validation_error", details: parsed.error.flatten() },
      });
    }

    try {
      const result = await loginUser(app.db, parsed.data, {
        jwtSecret: app.config.JWT_SECRET,
        accessTtlSeconds: app.config.AUTH_ACCESS_TTL_SECONDS,
        refreshTtlSeconds: app.config.AUTH_REFRESH_TTL_SECONDS,
      });

      if ("error" in result) {
        return reply.code(401).send({
          error: {
            code: "invalid_credentials",
            message: "Invalid email or password",
          },
        });
      }

      setAuthCookies(
        reply,
        { accessToken: result.accessToken, refreshToken: result.refreshToken },
        cookieTtls(app),
        cookieOptions(app),
      );

      return reply.send({
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
        expiresIn: app.config.AUTH_ACCESS_TTL_SECONDS,
        user: result.user,
      });
    } catch (e: unknown) {
      if (isDatabaseUnavailable(e)) {
        return reply.code(503).send({
          error: {
            code: "database_unavailable",
            message:
              "Cannot reach the database. Start Postgres and check DATABASE_URL.",
          },
        });
      }
      throw e;
    }
  });

  app.post("/auth/refresh", async (req, reply) => {
    const parsed = refreshSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: { code: "validation_error", details: parsed.error.flatten() },
      });
    }

    const token = readRefreshToken(req, parsed.data.refreshToken);
    if (!token) {
      clearAuthCookies(reply, app.config.AUTH_COOKIE_DOMAIN);
      return reply.code(401).send({
        error: {
          code: "invalid_refresh",
          message: "Refresh token is invalid or expired",
        },
      });
    }

    const result = await refreshSession(app.db, token, {
      jwtSecret: app.config.JWT_SECRET,
      accessTtlSeconds: app.config.AUTH_ACCESS_TTL_SECONDS,
      refreshTtlSeconds: app.config.AUTH_REFRESH_TTL_SECONDS,
    });

    if ("error" in result) {
      clearAuthCookies(reply, app.config.AUTH_COOKIE_DOMAIN);
      return reply.code(401).send({
        error: {
          code: "invalid_refresh",
          message: "Refresh token is invalid or expired",
        },
      });
    }

    setAuthCookies(
      reply,
      { accessToken: result.accessToken, refreshToken: result.refreshToken },
      cookieTtls(app),
      cookieOptions(app),
    );

    return reply.send({
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      expiresIn: app.config.AUTH_ACCESS_TTL_SECONDS,
      user: result.user,
    });
  });

  app.post("/auth/logout", async (req, reply) => {
    const parsed = refreshSchema.safeParse(req.body ?? {});
    const token = parsed.success
      ? readRefreshToken(req, parsed.data.refreshToken)
      : readRefreshToken(req);

    if (token) {
      await revokeSession(app.db, token);
    }
    clearAuthCookies(reply, app.config.AUTH_COOKIE_DOMAIN);
    return reply.code(204).send();
  });
}
