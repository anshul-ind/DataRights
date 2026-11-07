import type { FastifyReply, FastifyRequest } from "fastify";

export const ACCESS_COOKIE = "dr_access";
export const REFRESH_COOKIE = "dr_refresh";

type CookieOptions = {
  secure: boolean;
  domain?: string;
};

export function setAccessCookie(
  reply: FastifyReply,
  accessToken: string,
  accessSeconds: number,
  options: CookieOptions,
) {
  reply.setCookie(ACCESS_COOKIE, accessToken, {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: options.secure,
    path: "/",
    domain: options.domain,
    maxAge: accessSeconds,
  });
}

export function setAuthCookies(
  reply: FastifyReply,
  tokens: { accessToken: string; refreshToken: string },
  ttl: { accessSeconds: number; refreshSeconds: number },
  options: CookieOptions,
) {
  const base = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: options.secure,
    path: "/",
    domain: options.domain,
  };

  reply.setCookie(ACCESS_COOKIE, tokens.accessToken, {
    ...base,
    maxAge: ttl.accessSeconds,
  });
  reply.setCookie(REFRESH_COOKIE, tokens.refreshToken, {
    ...base,
    maxAge: ttl.refreshSeconds,
  });
}

export function clearAuthCookies(reply: FastifyReply, domain?: string) {
  reply.clearCookie(ACCESS_COOKIE, { path: "/", domain });
  reply.clearCookie(REFRESH_COOKIE, { path: "/", domain });
}

/** Refresh token may arrive in the httpOnly cookie or in an API client body. */
export function readRefreshToken(
  req: FastifyRequest,
  bodyToken?: string,
): string | null {
  if (bodyToken && bodyToken.trim().length > 0) {
    return bodyToken.trim();
  }
  const cookieToken = req.cookies?.[REFRESH_COOKIE];
  return cookieToken && cookieToken.trim().length > 0 ? cookieToken : null;
}
