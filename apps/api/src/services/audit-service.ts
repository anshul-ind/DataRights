import type { Database } from "@datarights/database";

import { auditLogs } from "@datarights/database";

import { hashToken } from "../lib/crypto.js";

export type AuditEntry = {
  organizationId?: string | null;
  actorUserId?: string | null;
  actorAgentKeyId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  ip?: string | null;
  metadata?: Record<string, unknown>;
};

/**
 * Append-only audit trail. IP addresses are hashed before storage.
 * Callers should await this inside the same request that performs the action.
 */
export async function writeAuditLog(db: Database, entry: AuditEntry) {
  await db.insert(auditLogs).values({
    organizationId: entry.organizationId ?? null,
    actorUserId: entry.actorUserId ?? null,
    actorAgentKeyId: entry.actorAgentKeyId ?? null,
    action: entry.action,
    resourceType: entry.resourceType,
    resourceId: entry.resourceId ?? null,
    ipHash: entry.ip ? hashToken(entry.ip) : null,
    metadata: entry.metadata ?? {},
  });
}
