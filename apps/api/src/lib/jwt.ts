import jwt from "jsonwebtoken";

type PlatformRole = "user" | "platform_admin";

export type AccessClaims = {
  sub: string;
  typ: "access";
  platformRole: PlatformRole;
  /** True when the user has completed World ID and the token was minted after that. */
  worldIdVerified?: boolean;
};

export function signAccessToken(
  userId: string,
  secret: string,
  expiresInSeconds: number,
  platformRole: PlatformRole = "user",
  worldIdVerified = false,
): string {
  return jwt.sign(
    {
      sub: userId,
      typ: "access",
      platformRole,
      ...(worldIdVerified ? { worldIdVerified: true } : {}),
    } satisfies AccessClaims,
    secret,
    {
      expiresIn: expiresInSeconds,
      algorithm: "HS256",
    },
  );
}

export function verifyAccessToken(
  token: string,
  secret: string,
): AccessClaims {
  const decoded = jwt.verify(token, secret, { algorithms: ["HS256"] });
  if (typeof decoded !== "object" || decoded === null) {
    throw new Error("Invalid token");
  }
  if (!("sub" in decoded) || typeof decoded.sub !== "string") {
    throw new Error("Invalid token");
  }
  if (!("typ" in decoded) || decoded.typ !== "access") {
    throw new Error("Invalid token");
  }
  const platformRole =
    "platformRole" in decoded && decoded.platformRole === "platform_admin"
      ? "platform_admin"
      : "user";

  const worldIdVerified =
    "worldIdVerified" in decoded && decoded.worldIdVerified === true;

  return {
    sub: decoded.sub,
    typ: "access",
    platformRole,
    worldIdVerified,
  };
}
