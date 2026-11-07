import { and, desc, eq } from "drizzle-orm";

import {
  invitations,
  organizationMemberships,
  organizationProfiles,
  organizations,
  users,
  type Database,
} from "@datarights/database";

import { generateRefreshToken, hashToken } from "../lib/crypto.js";

export type OrgRole = "owner" | "admin" | "member" | "viewer";

const ROLE_RANK: Record<OrgRole, number> = {
  viewer: 1,
  member: 2,
  admin: 3,
  owner: 4,
};

export function hasAtLeastRole(actual: OrgRole, required: OrgRole): boolean {
  return ROLE_RANK[actual] >= ROLE_RANK[required];
}

function slugify(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export async function createOrganization(
  db: Database,
  input: { name: string },
  ownerUserId: string,
) {
  const base = slugify(input.name) || "org";
  let slug = base;
  let n = 1;

  // Ensure unique slug
  while (
    await db.query.organizations.findFirst({ where: eq(organizations.slug, slug) })
  ) {
    slug = `${base}-${n}`;
    n += 1;
  }

  const [org] = await db
    .insert(organizations)
    .values({ name: input.name.trim(), slug })
    .returning();

  if (!org) {
    throw new Error("Failed to create organization");
  }

  await db.insert(organizationProfiles).values({ organizationId: org.id });

  await db.insert(organizationMemberships).values({
    organizationId: org.id,
    userId: ownerUserId,
    role: "owner",
  });

  return org;
}

export async function listMembershipsForUser(db: Database, userId: string) {
  const rows = await db
    .select({
      organizationId: organizationMemberships.organizationId,
      role: organizationMemberships.role,
      orgName: organizations.name,
      orgSlug: organizations.slug,
    })
    .from(organizationMemberships)
    .innerJoin(
      organizations,
      eq(organizationMemberships.organizationId, organizations.id),
    )
    .where(eq(organizationMemberships.userId, userId));

  return rows;
}

export async function organizationExists(db: Database, organizationId: string) {
  const row = await db.query.organizations.findFirst({
    where: eq(organizations.id, organizationId),
    columns: { id: true },
  });
  return Boolean(row);
}

/**
 * The only read path for an organization. Membership is part of the SQL join,
 * so a caller cannot fetch an organization they do not belong to.
 */
export async function getOrganizationForMember(
  db: Database,
  organizationId: string,
  userId: string,
) {
  const [row] = await db
    .select({
      id: organizations.id,
      name: organizations.name,
      slug: organizations.slug,
      createdAt: organizations.createdAt,
      updatedAt: organizations.updatedAt,
      role: organizationMemberships.role,
    })
    .from(organizations)
    .innerJoin(
      organizationMemberships,
      and(
        eq(organizationMemberships.organizationId, organizations.id),
        eq(organizationMemberships.userId, userId),
      ),
    )
    .where(eq(organizations.id, organizationId))
    .limit(1);

  return row ?? null;
}

export async function listOrganizationMembers(
  db: Database,
  organizationId: string,
) {
  return db
    .select({
      userId: users.id,
      email: users.email,
      role: organizationMemberships.role,
      joinedAt: organizationMemberships.createdAt,
    })
    .from(organizationMemberships)
    .innerJoin(users, eq(users.id, organizationMemberships.userId))
    .where(eq(organizationMemberships.organizationId, organizationId))
    .orderBy(organizationMemberships.createdAt);
}

export async function listOrganizationInvitations(
  db: Database,
  organizationId: string,
) {
  return db
    .select({
      id: invitations.id,
      email: invitations.email,
      role: invitations.role,
      status: invitations.status,
      expiresAt: invitations.expiresAt,
      acceptedAt: invitations.acceptedAt,
      createdAt: invitations.createdAt,
    })
    .from(invitations)
    .where(eq(invitations.organizationId, organizationId))
    .orderBy(desc(invitations.createdAt));
}

export async function updateOrganization(
  db: Database,
  organizationId: string,
  input: { name: string },
) {
  const [org] = await db
    .update(organizations)
    .set({ name: input.name.trim(), updatedAt: new Date() })
    .where(eq(organizations.id, organizationId))
    .returning({
      id: organizations.id,
      name: organizations.name,
      slug: organizations.slug,
      updatedAt: organizations.updatedAt,
    });

  return org ?? null;
}

export async function assertOrgRole(
  db: Database,
  organizationId: string,
  userId: string,
  allowed: Array<OrgRole>,
) {
  const membership = await db.query.organizationMemberships.findFirst({
    where: and(
      eq(organizationMemberships.organizationId, organizationId),
      eq(organizationMemberships.userId, userId),
    ),
  });
  if (!membership) {
    return { ok: false as const, reason: "not_member" as const };
  }
  if (!allowed.includes(membership.role)) {
    return { ok: false as const, reason: "forbidden" as const };
  }
  return { ok: true as const, membership };
}

export async function createInvitation(
  db: Database,
  input: {
    organizationId: string;
    email: string;
    role: "admin" | "member" | "viewer";
  },
  invitedByUserId: string,
  ttlMs: number,
) {
  const gate = await assertOrgRole(db, input.organizationId, invitedByUserId, [
    "owner",
    "admin",
  ]);
  if (!gate.ok) {
    return gate;
  }

  const token = generateRefreshToken();
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + ttlMs);

  const normalizedEmail = input.email.trim().toLowerCase();

  await db.insert(invitations).values({
    organizationId: input.organizationId,
    email: normalizedEmail,
    role: input.role,
    tokenHash,
    invitedByUserId,
    expiresAt,
  });

  return { ok: true as const, token, expiresAt };
}

export async function revokeInvitation(
  db: Database,
  organizationId: string,
  invitationId: string,
) {
  const [row] = await db
    .update(invitations)
    .set({ status: "revoked" })
    .where(
      and(
        eq(invitations.id, invitationId),
        eq(invitations.organizationId, organizationId),
        eq(invitations.status, "pending"),
      ),
    )
    .returning({ id: invitations.id });

  return row ?? null;
}

export async function acceptInvitation(
  db: Database,
  token: string,
  acceptingUserId: string,
  acceptingEmail: string,
) {
  const tokenHash = hashToken(token);
  const invite = await db.query.invitations.findFirst({
    where: eq(invitations.tokenHash, tokenHash),
  });

  if (!invite) {
    return { error: "invalid_invitation" as const };
  }

  const normalizedEmail = acceptingEmail.trim().toLowerCase();
  if (invite.email !== normalizedEmail) {
    return { error: "email_mismatch" as const };
  }

  // Re-accepting an already accepted invitation is a no-op, not an error.
  if (invite.status === "accepted") {
    return { ok: true as const, organizationId: invite.organizationId };
  }

  if (invite.status !== "pending") {
    return { error: "invalid_invitation" as const };
  }

  if (invite.expiresAt < new Date()) {
    await db
      .update(invitations)
      .set({ status: "expired" })
      .where(eq(invitations.id, invite.id));
    return { error: "expired" as const };
  }

  const existing = await db.query.organizationMemberships.findFirst({
    where: and(
      eq(organizationMemberships.organizationId, invite.organizationId),
      eq(organizationMemberships.userId, acceptingUserId),
    ),
    columns: { id: true },
  });

  if (!existing) {
    await db.insert(organizationMemberships).values({
      organizationId: invite.organizationId,
      userId: acceptingUserId,
      role: invite.role,
    });
  }

  await db
    .update(invitations)
    .set({ status: "accepted", acceptedAt: new Date() })
    .where(eq(invitations.id, invite.id));

  return { ok: true as const, organizationId: invite.organizationId };
}
