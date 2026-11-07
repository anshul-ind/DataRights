import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import * as schema from "../../packages/database/src/schema.js";
import { buildApp } from "../../apps/api/src/app";

import { applyInitialSchema } from "../helpers/apply-schema-pglite";

describe("Sprint 1 API (PGlite)", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let close: () => Promise<void>;

  beforeAll(async () => {
    process.env.NODE_ENV = "test";
    process.env.JWT_SECRET = "test-secret-key-minimum-32-characters-long!!";
    process.env.DATABASE_URL = "postgresql://unused";
    process.env.API_PORT = "3001";
    process.env.API_HOST = "127.0.0.1";

    const pglite = new PGlite();
    await applyInitialSchema(pglite);
    const db = drizzle(pglite, { schema });

    app = await buildApp({ db, logger: false });
    await app.ready();

    close = async () => {
      await app.close();
      await pglite.close();
    };
  });

  afterAll(async () => {
    await close?.();
  });

  it("GET /health returns ok", async () => {
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toMatchObject({ ok: true });
  });

  it("GET /v1/auth/register returns 405 (registration is POST-only)", async () => {
    const res = await app.inject({ method: "GET", url: "/v1/auth/register" });
    expect(res.statusCode).toBe(405);
    expect(res.headers.allow).toBe("POST");
    const body = JSON.parse(res.body) as { error?: { code?: string } };
    expect(body.error?.code).toBe("method_not_allowed");
  });

  it("register, me, org create, cross-org access denied", async () => {
    const reg = await app.inject({
      method: "POST",
      url: "/v1/auth/register",
      payload: { email: "a@example.com", password: "password123" },
    });
    expect(reg.statusCode).toBe(201);
    const regJson = JSON.parse(reg.body) as { accessToken: string };

    const me = await app.inject({
      method: "GET",
      url: "/v1/me",
      headers: { authorization: `Bearer ${regJson.accessToken}` },
    });
    expect(me.statusCode).toBe(200);

    const org = await app.inject({
      method: "POST",
      url: "/v1/organizations",
      headers: { authorization: `Bearer ${regJson.accessToken}` },
      payload: { name: "Acme Buyer Org" },
    });
    expect(org.statusCode).toBe(201);
    const orgJson = JSON.parse(org.body) as {
      organization: { id: string };
    };
    const orgId = orgJson.organization.id;

    const reg2 = await app.inject({
      method: "POST",
      url: "/v1/auth/register",
      payload: { email: "b@example.com", password: "password123" },
    });
    const reg2Json = JSON.parse(reg2.body) as { accessToken: string };

    const probe = await app.inject({
      method: "POST",
      url: `/v1/organizations/${orgId}/resources/test`,
      headers: { authorization: `Bearer ${reg2Json.accessToken}` },
    });
    expect(probe.statusCode).toBe(403);
  });

  it("invitation accept grants membership", async () => {
    const owner = await app.inject({
      method: "POST",
      url: "/v1/auth/register",
      payload: { email: "owner2@example.com", password: "password123" },
    });
    const ownerTok = (
      JSON.parse(owner.body) as { accessToken: string }
    ).accessToken;

    const org = await app.inject({
      method: "POST",
      url: "/v1/organizations",
      headers: { authorization: `Bearer ${ownerTok}` },
      payload: { name: "Invite Co" },
    });
    const orgId = (JSON.parse(org.body) as { organization: { id: string } })
      .organization.id;

    const invite = await app.inject({
      method: "POST",
      url: `/v1/organizations/${orgId}/invitations`,
      headers: { authorization: `Bearer ${ownerTok}` },
      payload: { email: "invitee@example.com", role: "member" },
    });
    expect(invite.statusCode).toBe(201);
    const { invitationToken } = JSON.parse(invite.body) as {
      invitationToken: string;
    };

    const invitee = await app.inject({
      method: "POST",
      url: "/v1/auth/register",
      payload: { email: "invitee@example.com", password: "password123" },
    });
    const inviteeTok = (
      JSON.parse(invitee.body) as { accessToken: string }
    ).accessToken;

    const accept = await app.inject({
      method: "POST",
      url: "/v1/invitations/accept",
      headers: { authorization: `Bearer ${inviteeTok}` },
      payload: { token: invitationToken },
    });
    expect(accept.statusCode).toBe(200);

    const me = await app.inject({
      method: "GET",
      url: "/v1/me",
      headers: { authorization: `Bearer ${inviteeTok}` },
    });
    const meBody = JSON.parse(me.body) as {
      memberships: Array<{ organizationId: string }>;
    };
    expect(meBody.memberships.some((m) => m.organizationId === orgId)).toBe(
      true,
    );
  });
});
