import { randomBytes } from "node:crypto";

import { and, desc, eq, sql } from "drizzle-orm";

import { agentApiKeys, type Database } from "@datarights/database";

import { hashToken } from "../lib/crypto.js";

export const AGENT_SCOPES = [
  "marketplace:read",
  "quote:create",
  "purchase:create",
  "grant:accept",
] as const;

export type AgentScope = (typeof AGENT_SCOPES)[number];

function buildRawAgentKey(): { raw: string; prefix: string } {
  const secret = randomBytes(24).toString("hex");
  const prefix = secret.slice(0, 8);
  return { raw: `dr_${prefix}_${secret}`, prefix: `dr_${prefix}` };
}

export function agentHasScope(scopes: string[], required: AgentScope): boolean {
  return scopes.includes(required) || scopes.includes("*");
}

export async function createOrgAgentApiKey(options: {
  db: Database;
  organizationId: string;
  createdByUserId: string;
  name: string;
  scopes: string[];
  spendCapCents: number;
  expiresAt?: Date | null;
}) {
  const { raw, prefix } = buildRawAgentKey();
  const keyHash = hashToken(raw);

  const [row] = await options.db
    .insert(agentApiKeys)
    .values({
      organizationId: options.organizationId,
      name: options.name,
      keyPrefix: prefix,
      keyHash,
      scopes: options.scopes,
      spendCapCents: options.spendCapCents,
      createdByUserId: options.createdByUserId,
      expiresAt: options.expiresAt ?? null,
    })
    .returning();

  return { key: row, apiKey: raw };
}

export async function revokeOrgAgentApiKey(options: {
  db: Database;
  organizationId: string;
  keyId: string;
}) {
  const now = new Date();
  const [row] = await options.db
    .update(agentApiKeys)
    .set({ status: "revoked", revokedAt: now })
    .where(
      and(
        eq(agentApiKeys.id, options.keyId),
        eq(agentApiKeys.organizationId, options.organizationId),
        eq(agentApiKeys.status, "active"),
      ),
    )
    .returning();
  return row ?? null;
}

export async function listOrgAgentApiKeys(db: Database, organizationId: string) {
  return await db
    .select({
      id: agentApiKeys.id,
      name: agentApiKeys.name,
      keyPrefix: agentApiKeys.keyPrefix,
      scopes: agentApiKeys.scopes,
      spendCapCents: agentApiKeys.spendCapCents,
      spentCents: agentApiKeys.spentCents,
      status: agentApiKeys.status,
      lastUsedAt: agentApiKeys.lastUsedAt,
      expiresAt: agentApiKeys.expiresAt,
      createdAt: agentApiKeys.createdAt,
    })
    .from(agentApiKeys)
    .where(eq(agentApiKeys.organizationId, organizationId))
    .orderBy(desc(agentApiKeys.createdAt));
}

export async function assertAgentSpendCap(options: {
  db: Database;
  agentKeyId: string;
  additionalCents: number;
}): Promise<{ ok: true } | { error: "spend_cap_exceeded" }> {
  const row = await options.db.query.agentApiKeys.findFirst({
    where: eq(agentApiKeys.id, options.agentKeyId),
  });
  if (!row) {
    return { error: "spend_cap_exceeded" };
  }
  if (row.spendCapCents <= 0) {
    return { ok: true };
  }
  if (row.spentCents + options.additionalCents > row.spendCapCents) {
    return { error: "spend_cap_exceeded" };
  }
  return { ok: true };
}

export async function recordAgentSpend(options: {
  db: Database;
  agentKeyId: string;
  amountCents: number;
}): Promise<{ ok: true } | { error: "spend_cap_exceeded" | "key_not_found" }> {
  const { db, agentKeyId, amountCents } = options;
  const rows = await db
    .update(agentApiKeys)
    .set({
      spentCents: sql`${agentApiKeys.spentCents} + ${amountCents}`,
      lastUsedAt: new Date(),
    })
    .where(
      and(
        eq(agentApiKeys.id, agentKeyId),
        sql`(${agentApiKeys.spendCapCents} <= 0 OR ${agentApiKeys.spentCents} + ${amountCents} <= ${agentApiKeys.spendCapCents})`,
      ),
    )
    .returning({ id: agentApiKeys.id });

  if (rows.length === 0) {
    const exists = await db.query.agentApiKeys.findFirst({
      where: eq(agentApiKeys.id, agentKeyId),
    });
    if (!exists) {
      return { error: "key_not_found" };
    }
    return { error: "spend_cap_exceeded" };
  }
  return { ok: true };
}
