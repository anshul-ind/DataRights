import { and, eq, gt, isNull, or } from "drizzle-orm";
import type { FastifyReply, FastifyRequest } from "fastify";

import { agentApiKeys, type agentApiKeys as AgentKeysTable } from "@datarights/database";

import { hashToken } from "../lib/crypto.js";
import { agentHasScope, type AgentScope } from "../services/agent-key-service.js";

type AgentKeyRow = typeof AgentKeysTable.$inferSelect;

declare module "fastify" {
  interface FastifyRequest {
    agentKey: AgentKeyRow | null;
  }
}

export function extractAgentRawKey(req: FastifyRequest): string | null {
  const header = req.headers["x-agent-key"];
  if (typeof header === "string" && header.startsWith("dr_")) {
    return header.trim();
  }
  const auth = req.headers.authorization;
  if (auth?.startsWith("Bearer dr_")) {
    return auth.slice("Bearer ".length).trim();
  }
  return null;
}

export async function requireAgentKey(
  req: FastifyRequest,
  reply: FastifyReply,
): Promise<AgentKeyRow | null> {
  const raw = extractAgentRawKey(req);
  if (!raw) {
    reply.code(401).send({
      error: {
        code: "unauthorized",
        message: "Agent API key required (X-Agent-Key or Bearer dr_...)",
      },
    });
    return null;
  }

  const row = await req.server.db.query.agentApiKeys.findFirst({
    where: and(
      eq(agentApiKeys.keyHash, hashToken(raw)),
      eq(agentApiKeys.status, "active"),
      or(isNull(agentApiKeys.expiresAt), gt(agentApiKeys.expiresAt, new Date())),
    ),
  });

  if (!row) {
    reply.code(401).send({
      error: { code: "unauthorized", message: "Invalid or revoked agent key" },
    });
    return null;
  }

  req.agentKey = row;
  await req.server.db
    .update(agentApiKeys)
    .set({ lastUsedAt: new Date() })
    .where(eq(agentApiKeys.id, row.id));

  return row;
}

export function requireAgentScope(
  reply: FastifyReply,
  key: AgentKeyRow,
  scope: AgentScope,
): boolean {
  const scopes = Array.isArray(key.scopes) ? key.scopes : [];
  if (!agentHasScope(scopes, scope)) {
    reply.code(403).send({
      error: { code: "forbidden", message: `Missing scope: ${scope}` },
    });
    return false;
  }
  return true;
}
