import { eq } from "drizzle-orm";

import {
  contributorProfiles,
  sessions,
  users,
  type Database,
} from "@datarights/database";

import { generateRefreshToken, hashToken } from "../lib/crypto.js";
import { signAccessToken } from "../lib/jwt.js";
import { hashPassword, verifyPassword } from "../lib/password.js";
import { userHasWorldIdVerification } from "./world-id-service.js";

export type RegisterInput = { email: string; password: string };

export async function registerUser(
  db: Database,
  input: RegisterInput,
  opts: {
    jwtSecret: string;
    accessTtlSeconds: number;
    refreshTtlSeconds: number;
  },
) {
  const passwordHash = await hashPassword(input.password);
  const normalizedEmail = input.email.trim().toLowerCase();

  const [user] = await db
    .insert(users)
    .values({
      email: normalizedEmail,
      passwordHash,
    })
    .returning({
      id: users.id,
      email: users.email,
      platformRole: users.platformRole,
      createdAt: users.createdAt,
    });

  if (!user) {
    throw new Error("Failed to create user");
  }

  await db.insert(contributorProfiles).values({ userId: user.id });

  const { accessToken, refreshToken, sessionId, expiresAt } =
    await createSession(db, user.id, user.platformRole, opts);

  return { user, accessToken, refreshToken, sessionId, expiresAt };
}

export type LoginInput = { email: string; password: string };

export async function loginUser(
  db: Database,
  input: LoginInput,
  opts: {
    jwtSecret: string;
    accessTtlSeconds: number;
    refreshTtlSeconds: number;
  },
) {
  const normalizedEmail = input.email.trim().toLowerCase();

  const user = await db.query.users.findFirst({
    where: eq(users.email, normalizedEmail),
  });

  if (!user) {
    return { error: "invalid_credentials" as const };
  }

  const valid = await verifyPassword(input.password, user.passwordHash);
  if (!valid) {
    return { error: "invalid_credentials" as const };
  }

  const { accessToken, refreshToken, sessionId, expiresAt } =
    await createSession(db, user.id, user.platformRole, opts);

  return {
    user: {
      id: user.id,
      email: user.email,
      platformRole: user.platformRole,
      createdAt: user.createdAt,
    },
    accessToken,
    refreshToken,
    sessionId,
    expiresAt,
  };
}

async function createSession(
  db: Database,
  userId: string,
  platformRole: "user" | "platform_admin",
  opts: {
    jwtSecret: string;
    accessTtlSeconds: number;
    refreshTtlSeconds: number;
  },
) {
  const refreshToken = generateRefreshToken();
  const refreshTokenHash = hashToken(refreshToken);
  const expiresAt = new Date(Date.now() + opts.refreshTtlSeconds * 1000);

  const [session] = await db
    .insert(sessions)
    .values({
      userId,
      refreshTokenHash,
      expiresAt,
    })
    .returning({ id: sessions.id });

  if (!session) {
    throw new Error("Failed to create session");
  }

  const worldIdVerified = await userHasWorldIdVerification(db, userId);
  const accessToken = signAccessToken(
    userId,
    opts.jwtSecret,
    opts.accessTtlSeconds,
    platformRole,
    worldIdVerified,
  );

  return {
    accessToken,
    refreshToken,
    sessionId: session.id,
    expiresAt,
  };
}

export async function refreshSession(
  db: Database,
  refreshToken: string,
  opts: {
    jwtSecret: string;
    accessTtlSeconds: number;
    refreshTtlSeconds: number;
  },
) {
  const refreshTokenHash = hashToken(refreshToken);
  const session = await db.query.sessions.findFirst({
    where: eq(sessions.refreshTokenHash, refreshTokenHash),
  });

  if (!session || session.expiresAt < new Date()) {
    return { error: "invalid_refresh" as const };
  }

  const user = await db.query.users.findFirst({
    where: eq(users.id, session.userId),
  });
  if (!user) {
    return { error: "invalid_refresh" as const };
  }

  const newRefresh = generateRefreshToken();
  const newHash = hashToken(newRefresh);
  const newExpires = new Date(Date.now() + opts.refreshTtlSeconds * 1000);

  await db
    .update(sessions)
    .set({
      refreshTokenHash: newHash,
      expiresAt: newExpires,
    })
    .where(eq(sessions.id, session.id));

  const worldIdVerified = await userHasWorldIdVerification(db, session.userId);
  const accessToken = signAccessToken(
    session.userId,
    opts.jwtSecret,
    opts.accessTtlSeconds,
    user.platformRole,
    worldIdVerified,
  );

  return {
    accessToken,
    refreshToken: newRefresh,
    sessionId: session.id,
    expiresAt: newExpires,
    user: {
      id: user.id,
      email: user.email,
      platformRole: user.platformRole,
      createdAt: user.createdAt,
    },
  };
}

export async function revokeSession(db: Database, refreshToken: string) {
  const refreshTokenHash = hashToken(refreshToken);
  await db.delete(sessions).where(eq(sessions.refreshTokenHash, refreshTokenHash));
}
