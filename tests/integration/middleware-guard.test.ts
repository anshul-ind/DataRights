import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it } from "vitest";

import { middleware } from "../../src/middleware";

const SECRET = "middleware-test-secret-minimum-32-characters!!";

function base64Url(input: string): string {
  return Buffer.from(input).toString("base64url");
}

function signToken(
  payload: Record<string, unknown>,
  secret = SECRET,
): string {
  const header = base64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = base64Url(JSON.stringify(payload));
  const signature = createHmac("sha256", secret)
    .update(`${header}.${body}`)
    .digest("base64url");
  return `${header}.${body}.${signature}`;
}

function accessToken(
  overrides: Record<string, unknown> = {},
): string {
  return signToken({
    sub: "user-1",
    typ: "access",
    platformRole: "user",
    worldIdVerified: false,
    exp: Math.floor(Date.now() / 1000) + 300,
    ...overrides,
  });
}

function request(pathname: string, token?: string) {
  return new NextRequest(`http://localhost:3000${pathname}`, {
    headers: token ? { cookie: `dr_access=${token}` } : undefined,
  });
}

function isPassThrough(response: Response) {
  return response.headers.get("x-middleware-next") === "1";
}

describe("Next.js route guard middleware", () => {
  beforeAll(() => {
    process.env.JWT_SECRET = SECRET;
  });

  it("redirects a guest from every protected area to /login", async () => {
    const paths = [
      "/contributor",
      "/verify",
      "/upload",
      "/contributions",
      "/earnings",
      "/purchased",
      "/account",
      "/checkout/abc",
      "/admin",
      "/admin/review",
    ];

    for (const pathname of paths) {
      const response = await middleware(request(pathname));
      expect(response.status, pathname).toBe(307);
      const location = response.headers.get("location") ?? "";
      expect(location, pathname).toContain("/login");
      expect(location, pathname).toContain("next=");
    }
  });

  it("lets authenticated users through contributor and buyer routes", async () => {
    const token = accessToken();

    for (const pathname of ["/contributor", "/purchased", "/checkout/abc"]) {
      const response = await middleware(request(pathname, token));
      expect(isPassThrough(response), pathname).toBe(true);
    }
  });

  it("redirects unverified contributors from /upload to /verify", async () => {
    const response = await middleware(
      request("/upload", accessToken({ worldIdVerified: false })),
    );
    expect(response.status).toBe(307);
    const location = response.headers.get("location") ?? "";
    expect(location).toContain("/verify");
    expect(location).toContain("next=");
  });

  it("allows World-ID-verified sessions to reach /upload", async () => {
    const response = await middleware(
      request("/upload", accessToken({ worldIdVerified: true })),
    );
    expect(isPassThrough(response)).toBe(true);
  });

  it("allows public routes without a session", async () => {
    for (const pathname of ["/", "/datasets", "/login", "/about"]) {
      const response = await middleware(request(pathname));
      expect(isPassThrough(response), pathname).toBe(true);
    }
  });

  it("keeps non-admins out of /admin and lets admins in", async () => {
    const userResponse = await middleware(
      request("/admin/review", accessToken({ platformRole: "user" })),
    );
    expect(userResponse.status).toBe(307);
    const location = userResponse.headers.get("location") ?? "";
    expect(location).toContain("denied=admin");

    const adminResponse = await middleware(
      request("/admin/review", accessToken({ platformRole: "platform_admin" })),
    );
    expect(isPassThrough(adminResponse)).toBe(true);
  });

  it("rejects tampered, expired, and missing-secret tokens", async () => {
    const expired = accessToken({
      exp: Math.floor(Date.now() / 1000) - 1,
    });
    const expiredResponse = await middleware(request("/contributor", expired));
    expect(expiredResponse.status).toBe(307);
    expect(expiredResponse.headers.get("set-cookie") ?? "").toContain(
      "dr_access=;",
    );

    const tampered = `${accessToken()}.x`;
    expect(
      (await middleware(request("/contributor", tampered))).status,
    ).toBe(307);

    process.env.JWT_SECRET = "too-short";
    expect(
      (await middleware(request("/contributor", accessToken()))).status,
    ).toBe(307);
    process.env.JWT_SECRET = SECRET;
  });
});
