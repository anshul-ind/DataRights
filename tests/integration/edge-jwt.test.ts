import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";

import { verifyAccessTokenEdge } from "../../src/lib/auth/edge-jwt";

const SECRET = "edge-jwt-test-secret-minimum-32-characters!!";

function base64Url(input: string | Buffer): string {
  return Buffer.from(input).toString("base64url");
}

function signToken(
  payload: Record<string, unknown>,
  options: { secret?: string; header?: Record<string, unknown> } = {},
) {
  const header = options.header ?? { alg: "HS256", typ: "JWT" };
  const encodedHeader = base64Url(JSON.stringify(header));
  const encodedPayload = base64Url(JSON.stringify(payload));
  const signature = createHmac("sha256", options.secret ?? SECRET)
    .update(`${encodedHeader}.${encodedPayload}`)
    .digest("base64url");

  return `${encodedHeader}.${encodedPayload}.${signature}`;
}

function validPayload(overrides: Record<string, unknown> = {}) {
  return {
    sub: "user-1",
    typ: "access",
    platformRole: "user",
    worldIdVerified: false,
    exp: Math.floor(Date.now() / 1000) + 300,
    ...overrides,
  };
}

describe("edge JWT verification", () => {
  it("accepts a valid HS256 access token and preserves platform role", async () => {
    const userToken = signToken(validPayload());
    const adminToken = signToken(validPayload({ platformRole: "platform_admin" }));

    await expect(verifyAccessTokenEdge(userToken, SECRET)).resolves.toEqual({
      sub: "user-1",
      platformRole: "user",
      worldIdVerified: false,
    });
    await expect(verifyAccessTokenEdge(adminToken, SECRET)).resolves.toEqual({
      sub: "user-1",
      platformRole: "platform_admin",
      worldIdVerified: false,
    });
  });

  it("preserves worldIdVerified when true", async () => {
    const token = signToken(validPayload({ worldIdVerified: true }));
    await expect(verifyAccessTokenEdge(token, SECRET)).resolves.toEqual({
      sub: "user-1",
      platformRole: "user",
      worldIdVerified: true,
    });
  });

  it("rejects a tampered payload", async () => {
    const token = signToken(validPayload());
    const [header, , signature] = token.split(".");
    const tamperedPayload = base64Url(
      JSON.stringify(validPayload({ sub: "attacker", platformRole: "platform_admin" })),
    );

    await expect(
      verifyAccessTokenEdge(`${header}.${tamperedPayload}.${signature}`, SECRET),
    ).resolves.toBeNull();
  });

  it("rejects a token signed with a different secret", async () => {
    const token = signToken(validPayload(), {
      secret: "a-different-secret-that-is-long-enough-123456",
    });
    await expect(verifyAccessTokenEdge(token, SECRET)).resolves.toBeNull();
  });

  it("rejects expired and non-access tokens", async () => {
    const expired = signToken(
      validPayload({ exp: Math.floor(Date.now() / 1000) - 1 }),
    );
    const refreshLike = signToken(validPayload({ typ: "refresh" }));

    await expect(verifyAccessTokenEdge(expired, SECRET)).resolves.toBeNull();
    await expect(verifyAccessTokenEdge(refreshLike, SECRET)).resolves.toBeNull();
  });

  it("rejects missing, short, and non-HS256 secrets/tokens", async () => {
    const token = signToken(validPayload());
    await expect(verifyAccessTokenEdge(token, "")).resolves.toBeNull();
    await expect(verifyAccessTokenEdge(token, "too-short")).resolves.toBeNull();

    const noneAlg = signToken(validPayload(), {
      header: { alg: "none", typ: "JWT" },
    });
    await expect(verifyAccessTokenEdge(noneAlg, SECRET)).resolves.toBeNull();
  });
});
