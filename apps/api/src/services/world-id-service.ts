import { eq } from "drizzle-orm";

import {
  worldIdVerifications,
  type Database,
} from "@datarights/database";

import type { ApiEnv } from "@datarights/shared";

export type WorldIdProofInput = {
  nullifierHash: string;
  merkleRoot: string;
  proof: string;
  verificationLevel: "orb" | "device";
  action: string;
  signalHash?: string;
};

export async function userHasWorldIdVerification(
  db: Database,
  userId: string,
): Promise<boolean> {
  const row = await db.query.worldIdVerifications.findFirst({
    where: eq(worldIdVerifications.userId, userId),
    columns: { id: true },
  });
  return row !== undefined;
}

type PortalVerifyResult =
  | { ok: true }
  | { ok: false; code: string; detail?: string };

async function verifyWithDeveloperPortal(
  config: Pick<
    ApiEnv,
    | "WORLD_ID_APP_ID"
    | "WORLD_ID_VERIFY_BASE_URL"
    | "WORLD_ID_SIMULATE_VERIFY"
  >,
  input: WorldIdProofInput,
): Promise<PortalVerifyResult> {
  if (config.WORLD_ID_SIMULATE_VERIFY) {
    if (input.proof === "simulated_valid_proof") {
      return { ok: true };
    }
    return {
      ok: false,
      code: "invalid_proof",
      detail: "Simulated verification failed",
    };
  }

  const appId = config.WORLD_ID_APP_ID?.trim();
  if (!appId) {
    return {
      ok: false,
      code: "world_id_not_configured",
      detail: "WORLD_ID_APP_ID is not set",
    };
  }

  const base = config.WORLD_ID_VERIFY_BASE_URL.replace(/\/$/, "");
  const url = `${base}/api/v2/verify/${encodeURIComponent(appId)}`;

  const body: Record<string, string | undefined> = {
    nullifier_hash: input.nullifierHash,
    merkle_root: input.merkleRoot,
    proof: input.proof,
    verification_level: input.verificationLevel,
    action: input.action,
  };
  if (input.signalHash) {
    body.signal_hash = input.signalHash;
  }

  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

  const json = (await res.json()) as Record<string, unknown>;

  if (
    res.ok &&
    (json.success === true ||
      (json.success !== false && typeof json.nullifier_hash === "string"))
  ) {
    return { ok: true };
  }

  const code =
    typeof json.code === "string"
      ? json.code
      : typeof json.error === "string"
        ? json.error
        : "verification_failed";
  const detail =
    typeof json.detail === "string"
      ? json.detail
      : typeof json.message === "string"
        ? json.message
        : "World ID verification failed";

  return { ok: false, code, detail };
}

/**
 * Verifies a proof with World Developer Portal, then stores the nullifier for this user.
 * Duplicate nullifiers for the same app_id are rejected (replay).
 */
export async function recordVerifiedWorldIdProof(
  db: Database,
  config: ApiEnv,
  userId: string,
  input: WorldIdProofInput,
): Promise<
  | { ok: true }
  | {
      ok: false;
      statusCode: 400 | 409 | 503;
      code: string;
      message: string;
    }
> {
  const portal = await verifyWithDeveloperPortal(config, input);
  if (!portal.ok) {
    const status =
      portal.code === "world_id_not_configured" ? 503 : 400;
    return {
      ok: false,
      statusCode: status,
      code: portal.code,
      message: portal.detail ?? "Verification failed",
    };
  }

  const appId = config.WORLD_ID_APP_ID?.trim() || "simulated";

  try {
    await db.insert(worldIdVerifications).values({
      userId,
      appId,
      nullifierHash: input.nullifierHash,
      credentialType: input.verificationLevel,
      verificationLevel: input.verificationLevel,
    });
  } catch (e: unknown) {
    const pgCode =
      typeof e === "object" &&
      e !== null &&
      "code" in e &&
      typeof (e as { code?: string }).code === "string"
        ? (e as { code: string }).code
        : "";
    if (pgCode === "23505") {
      return {
        ok: false,
        statusCode: 409,
        code: "world_id_replay",
        message: "This proof was already used or is a duplicate",
      };
    }
    throw e;
  }

  return { ok: true };
}
