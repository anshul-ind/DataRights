import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "../../apps/api/src/app";
import * as schema from "../../packages/database/src/schema.js";

import { applyMigrations } from "../helpers/apply-schema-pglite";

type InjectResponse = {
  headers: Record<string, string | string[] | undefined>;
};

function setCookiesOf(res: InjectResponse): string[] {
  const raw = res.headers["set-cookie"];
  if (!raw) {
    return [];
  }
  return Array.isArray(raw) ? raw : [raw];
}

function cookieValue(setCookies: string[], name: string): string | null {
  for (const line of setCookies) {
    const [pair] = line.split(";");
    const [key, value] = pair.split("=");
    if (key === name) {
      return value ?? "";
    }
  }
  return null;
}

describe("Phase A auth, RBAC and organization isolation (PGlite)", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let pglite: PGlite;
  let db: ReturnType<typeof drizzle<typeof schema>>;

  beforeAll(async () => {
    process.env.NODE_ENV = "test";
    process.env.JWT_SECRET = "phase-a-test-secret-minimum-32-characters!!";
    process.env.DATABASE_URL = "postgresql://unused";
    process.env.API_PORT = "3001";
    process.env.API_HOST = "127.0.0.1";
    process.env.AUTH_RATE_LIMIT_PER_MINUTE = "1000";

    pglite = new PGlite();
    await applyMigrations(pglite);
    db = drizzle(pglite, { schema });

    app = await buildApp({ db, logger: false });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    await pglite.close();
  });

  async function register(email: string) {
    const res = await app.inject({
      method: "POST",
      url: "/v1/auth/register",
      payload: { email, password: "password123" },
    });
    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.body) as {
      accessToken: string;
      refreshToken: string;
      user: { id: string };
    };
    return {
      ...body,
      cookies: setCookiesOf(res),
      auth: { authorization: `Bearer ${body.accessToken}` },
    };
  }

  async function createOrg(token: string, name: string) {
    const res = await app.inject({
      method: "POST",
      url: "/v1/organizations",
      headers: { authorization: `Bearer ${token}` },
      payload: { name },
    });
    expect(res.statusCode).toBe(201);
    return (JSON.parse(res.body) as { organization: { id: string } })
      .organization.id;
  }

  async function invite(
    token: string,
    organizationId: string,
    email: string,
    role: "admin" | "member" | "viewer",
  ) {
    return app.inject({
      method: "POST",
      url: `/v1/organizations/${organizationId}/invitations`,
      headers: { authorization: `Bearer ${token}` },
      payload: { email, role },
    });
  }

  async function accept(token: string, invitationToken: string) {
    return app.inject({
      method: "POST",
      url: "/v1/invitations/accept",
      headers: { authorization: `Bearer ${token}` },
      payload: { token: invitationToken },
    });
  }

  it("rejects guests on protected API routes", async () => {
    const me = await app.inject({ method: "GET", url: "/v1/me" });
    expect(me.statusCode).toBe(401);

    const org = await app.inject({
      method: "GET",
      url: "/v1/organizations/00000000-0000-4000-8000-000000000000",
    });
    expect(org.statusCode).toBe(401);

    const admin = await app.inject({
      method: "GET",
      url: "/v1/admin/overview",
    });
    expect(admin.statusCode).toBe(401);
  });

  it("sets httpOnly session cookies and rotates the refresh token", async () => {
    const user = await register("cookie@example.com");

    const accessCookie = cookieValue(user.cookies, "dr_access");
    const refreshCookie = cookieValue(user.cookies, "dr_refresh");
    expect(accessCookie).toBeTruthy();
    expect(refreshCookie).toBeTruthy();
    expect(user.cookies.join("\n")).toMatch(/HttpOnly/i);

    const me = await app.inject({
      method: "GET",
      url: "/v1/me",
      headers: user.auth,
    });
    expect(me.statusCode).toBe(200);

    const refreshed = await app.inject({
      method: "POST",
      url: "/v1/auth/refresh",
      headers: { cookie: `dr_refresh=${refreshCookie}` },
      payload: {},
    });
    expect(refreshed.statusCode).toBe(200);
    const refreshedBody = JSON.parse(refreshed.body) as {
      refreshToken: string;
    };
    expect(refreshedBody.refreshToken).not.toBe(user.refreshToken);

    // Rotation invalidates the previous refresh token.
    const replay = await app.inject({
      method: "POST",
      url: "/v1/auth/refresh",
      payload: { refreshToken: user.refreshToken },
    });
    expect(replay.statusCode).toBe(401);
  });

  it("logout clears cookies and revokes the refresh session", async () => {
    const user = await register("logout@example.com");

    const logout = await app.inject({
      method: "POST",
      url: "/v1/auth/logout",
      headers: user.auth,
      payload: { refreshToken: user.refreshToken },
    });
    expect(logout.statusCode).toBe(204);
    expect(setCookiesOf(logout).join("\n")).toMatch(/dr_access=;/);

    const refresh = await app.inject({
      method: "POST",
      url: "/v1/auth/refresh",
      payload: { refreshToken: user.refreshToken },
    });
    expect(refresh.statusCode).toBe(401);
  });

  it("enforces owner/admin/member/viewer role boundaries", async () => {
    const owner = await register("owner@example.com");
    const orgId = await createOrg(owner.accessToken, "Role Matrix Org");

    const roles = ["viewer", "member", "admin"] as const;
    const members: Record<string, Awaited<ReturnType<typeof register>>> = {};

    for (const role of roles) {
      const email = `${role}@example.com`;
      const inviteRes = await invite(owner.accessToken, orgId, email, role);
      expect(inviteRes.statusCode).toBe(201);
      const { invitationToken } = JSON.parse(inviteRes.body) as {
        invitationToken: string;
      };

      const member = await register(email);
      const acceptRes = await accept(member.accessToken, invitationToken);
      expect(acceptRes.statusCode).toBe(200);
      members[role] = member;
    }

    // Viewer can read the org and members, but cannot invite or mutate.
    const viewerGet = await app.inject({
      method: "GET",
      url: `/v1/organizations/${orgId}`,
      headers: members.viewer.auth,
    });
    expect(viewerGet.statusCode).toBe(200);
    expect(JSON.parse(viewerGet.body).organization.role).toBe("viewer");

    const viewerMembers = await app.inject({
      method: "GET",
      url: `/v1/organizations/${orgId}/members`,
      headers: members.viewer.auth,
    });
    expect(viewerMembers.statusCode).toBe(200);
    expect(JSON.parse(viewerMembers.body).members).toHaveLength(4);

    expect(
      (await invite(members.viewer.accessToken, orgId, "x@example.com", "viewer"))
        .statusCode,
    ).toBe(403);

    const viewerInvitations = await app.inject({
      method: "GET",
      url: `/v1/organizations/${orgId}/invitations`,
      headers: members.viewer.auth,
    });
    expect(viewerInvitations.statusCode).toBe(403);

    const viewerPatch = await app.inject({
      method: "PATCH",
      url: `/v1/organizations/${orgId}`,
      headers: members.viewer.auth,
      payload: { name: "Hijacked" },
    });
    expect(viewerPatch.statusCode).toBe(403);

    // Member still cannot invite.
    expect(
      (await invite(members.member.accessToken, orgId, "y@example.com", "viewer"))
        .statusCode,
    ).toBe(403);

    // Admin can invite and read invitations (never token hashes).
    const adminInvite = await invite(
      members.admin.accessToken,
      orgId,
      "invited-by-admin@example.com",
      "viewer",
    );
    expect(adminInvite.statusCode).toBe(201);

    const adminInvitations = await app.inject({
      method: "GET",
      url: `/v1/organizations/${orgId}/invitations`,
      headers: members.admin.auth,
    });
    expect(adminInvitations.statusCode).toBe(200);
    expect(adminInvitations.body).not.toContain("tokenHash");

    const invitationList = JSON.parse(adminInvitations.body).invitations as Array<{
      id: string;
      email: string;
      status: string;
    }>;
    const adminCreated = invitationList.find(
      (row) => row.email === "invited-by-admin@example.com",
    );
    expect(adminCreated).toBeDefined();

    const viewerRevoke = await app.inject({
      method: "DELETE",
      url: `/v1/organizations/${orgId}/invitations/${adminCreated!.id}`,
      headers: members.viewer.auth,
    });
    expect(viewerRevoke.statusCode).toBe(403);

    const adminRevoke = await app.inject({
      method: "DELETE",
      url: `/v1/organizations/${orgId}/invitations/${adminCreated!.id}`,
      headers: members.admin.auth,
    });
    expect(adminRevoke.statusCode).toBe(204);

    const afterRevoke = await app.inject({
      method: "GET",
      url: `/v1/organizations/${orgId}/invitations`,
      headers: members.admin.auth,
    });
    const revoked = (
      JSON.parse(afterRevoke.body).invitations as Array<{
        id: string;
        status: string;
      }>
    ).find((row) => row.id === adminCreated!.id);
    expect(revoked?.status).toBe("revoked");

    // Owner can rename.
    const ownerPatch = await app.inject({
      method: "PATCH",
      url: `/v1/organizations/${orgId}`,
      headers: owner.auth,
      payload: { name: "Role Matrix Org Renamed" },
    });
    expect(ownerPatch.statusCode).toBe(200);
    expect(JSON.parse(ownerPatch.body).organization.name).toBe(
      "Role Matrix Org Renamed",
    );
  });

  it("denies cross-organization reads and writes", async () => {
    const ownerA = await register("org-a-owner@example.com");
    const ownerB = await register("org-b-owner@example.com");
    const orgA = await createOrg(ownerA.accessToken, "Isolation Org A");
    const orgB = await createOrg(ownerB.accessToken, "Isolation Org B");

    const reads = [
      `/v1/organizations/${orgA}`,
      `/v1/organizations/${orgA}/members`,
      `/v1/organizations/${orgA}/invitations`,
    ];

    for (const url of reads) {
      const res = await app.inject({
        method: "GET",
        url,
        headers: ownerB.auth,
      });
      expect(res.statusCode, url).toBe(403);
    }

    const patch = await app.inject({
      method: "PATCH",
      url: `/v1/organizations/${orgA}`,
      headers: ownerB.auth,
      payload: { name: "Taken over" },
    });
    expect(patch.statusCode).toBe(403);

    expect(
      (await invite(ownerB.accessToken, orgA, "sneaky@example.com", "admin"))
        .statusCode,
    ).toBe(403);

    const probe = await app.inject({
      method: "POST",
      url: `/v1/organizations/${orgA}/resources/test`,
      headers: ownerB.auth,
    });
    expect(probe.statusCode).toBe(403);

    // Org B still works for its own members.
    const ownRead = await app.inject({
      method: "GET",
      url: `/v1/organizations/${orgB}/members`,
      headers: ownerB.auth,
    });
    expect(ownRead.statusCode).toBe(200);
  });

  it("restricts platform admin routes to platform admins", async () => {
    const normal = await register("normal-admin-check@example.com");

    const denied = await app.inject({
      method: "GET",
      url: "/v1/admin/overview",
      headers: normal.auth,
    });
    expect(denied.statusCode).toBe(403);

    await db
      .update(schema.users)
      .set({ platformRole: "platform_admin" })
      .where(eq(schema.users.id, normal.user.id));

    const overview = await app.inject({
      method: "GET",
      url: "/v1/admin/overview",
      headers: normal.auth,
    });
    expect(overview.statusCode).toBe(200);
    const counts = JSON.parse(overview.body).counts;
    expect(counts.users).toBeGreaterThan(0);
    expect(counts.organizations).toBeGreaterThan(0);

    const users = await app.inject({
      method: "GET",
      url: "/v1/admin/users?limit=5",
      headers: normal.auth,
    });
    expect(users.statusCode).toBe(200);
    expect(users.body).not.toContain("passwordHash");

    const orgs = await app.inject({
      method: "GET",
      url: "/v1/admin/organizations",
      headers: normal.auth,
    });
    expect(orgs.statusCode).toBe(200);
    expect(JSON.parse(orgs.body).organizations[0]).toHaveProperty("memberCount");
  });

  it("accepts an invitation idempotently without duplicate membership", async () => {
    const owner = await register("idempotent-owner@example.com");
    const orgId = await createOrg(owner.accessToken, "Idempotent Org");

    const inviteRes = await invite(
      owner.accessToken,
      orgId,
      "idempotent-member@example.com",
      "member",
    );
    const { invitationToken } = JSON.parse(inviteRes.body) as {
      invitationToken: string;
    };

    const member = await register("idempotent-member@example.com");

    const first = await accept(member.accessToken, invitationToken);
    expect(first.statusCode).toBe(200);
    const second = await accept(member.accessToken, invitationToken);
    expect(second.statusCode).toBe(200);

    const members = await app.inject({
      method: "GET",
      url: `/v1/organizations/${orgId}/members`,
      headers: owner.auth,
    });
    const rows = JSON.parse(members.body).members as Array<{ email: string }>;
    expect(
      rows.filter((row) => row.email === "idempotent-member@example.com"),
    ).toHaveLength(1);
  });
});
