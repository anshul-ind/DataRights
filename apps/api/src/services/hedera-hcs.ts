import { createHash } from "node:crypto";

import { and, eq } from "drizzle-orm";

import { blockchainEvents, type Database } from "@datarights/database";
import type { ApiEnv } from "@datarights/shared";

import { stableStringify } from "./dataset-service.js";
import { hederaMirrorBaseUrl } from "./hedera-payment-config.js";

export function isHederaHcsConfigured(config: ApiEnv): boolean {
  const topic = config.HEDERA_TOPIC_ID?.trim();
  const account = config.HEDERA_ACCOUNT_ID?.trim();
  const key = config.HEDERA_PRIVATE_KEY?.trim();
  return Boolean(topic && account && key);
}

export function buildLicensePurchasePayloadHash(input: {
  purchaseId: string;
  datasetId: string;
  datasetLicenseId: string;
  termsHash: string;
}): string {
  const canonical = stableStringify({
    type: "license_purchase",
    purchaseId: input.purchaseId,
    datasetId: input.datasetId,
    datasetLicenseId: input.datasetLicenseId,
    termsHash: input.termsHash,
  });
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

async function submitHcsMessage(
  config: ApiEnv,
  messageUtf8: string,
): Promise<{ transactionId: string; topicId: string } | { error: string }> {
  if (config.HEDERA_HCS_SIMULATE) {
    const tx = `sim_hcs_${createHash("sha256").update(messageUtf8).digest("hex").slice(0, 32)}`;
    return { transactionId: tx, topicId: config.HEDERA_TOPIC_ID ?? "sim-topic" };
  }

  if (!isHederaHcsConfigured(config)) {
    return { error: "not_configured" };
  }

  try {
    const sdk = await import("@hashgraph/sdk");
    const { Client, PrivateKey, TopicMessageSubmitTransaction } = sdk;
    const network =
      config.HEDERA_NETWORK === "mainnet"
        ? Client.forMainnet()
        : Client.forTestnet();
    const rawKey = config.HEDERA_PRIVATE_KEY!.trim();
    const operatorKey = rawKey.startsWith("0x")
      ? PrivateKey.fromStringECDSA(rawKey.slice(2))
      : PrivateKey.fromString(rawKey);
    network.setOperator(config.HEDERA_ACCOUNT_ID!.trim(), operatorKey);

    const topicId = config.HEDERA_TOPIC_ID!.trim();
    const tx = await new TopicMessageSubmitTransaction()
      .setTopicId(topicId)
      .setMessage(messageUtf8)
      .execute(network);
    const receipt = await tx.getReceipt(network);
    const transactionId = tx.transactionId?.toString() ?? receipt.transactionId.toString();

    return { transactionId, topicId };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { error: msg };
  }
}

export async function recordLicensePurchaseOnHcs(options: {
  db: Database;
  config: ApiEnv;
  purchaseId: string;
  datasetId: string;
  datasetLicenseId: string;
  termsHash: string;
}) {
  const { db, config } = options;
  const payloadHash = buildLicensePurchasePayloadHash(options);
  const network =
    config.HEDERA_NETWORK === "mainnet"
      ? ("hedera_mainnet" as const)
      : ("hedera_testnet" as const);

  if (!isHederaHcsConfigured(config) && !config.HEDERA_HCS_SIMULATE) {
    const [row] = await db
      .insert(blockchainEvents)
      .values({
        network,
        eventType: "license_purchase",
        payloadHash,
        status: "not_configured",
        errorMessage: "HEDERA_TOPIC_ID / operator credentials not set",
      })
      .returning();
    return { event: row, devLabel: "Not recorded (not configured)" as const };
  }

  const messageUtf8 = JSON.stringify({
    v: 1,
    type: "license_purchase",
    payloadHash,
  });

  const existing = await db.query.blockchainEvents.findFirst({
    where: and(
      eq(blockchainEvents.eventType, "license_purchase"),
      eq(blockchainEvents.payloadHash, payloadHash),
    ),
  });
  if (existing && (existing.status === "confirmed" || existing.status === "pending")) {
    return { event: existing, duplicate: true as const };
  }

  const [pending] = await db
    .insert(blockchainEvents)
    .values({
      network,
      eventType: "license_purchase",
      payloadHash,
      status: "pending",
      topicId: config.HEDERA_TOPIC_ID?.trim() ?? null,
      submittedAt: new Date(),
    })
    .returning();

  const submitted = await submitHcsMessage(config, messageUtf8);
  if ("error" in submitted) {
    await db
      .update(blockchainEvents)
      .set({
        status: "failed",
        errorMessage: submitted.error,
      })
      .where(eq(blockchainEvents.id, pending!.id));
    return { event: pending, error: submitted.error };
  }

  const updated = await db
    .update(blockchainEvents)
    .set({
      transactionId: submitted.transactionId,
      topicId: submitted.topicId,
      status: "confirmed",
      confirmedAt: new Date(),
    })
    .where(eq(blockchainEvents.id, pending!.id))
    .returning();

  return { event: updated[0] ?? pending };
}

/**
 * Standalone Testnet smoke test (not tied to a purchase). Message type is
 * `sprint7_hcs_smoke` so it is distinguishable from `license_purchase`.
 */
export async function submitHcsStandaloneSmokeTest(config: ApiEnv): Promise<
  | { ok: true; transactionId: string; topicId: string; mirrorUrl: string }
  | { ok: false; error: string }
> {
  if (config.HEDERA_NETWORK === "mainnet") {
    return { ok: false, error: "mainnet_blocked" };
  }
  if (!isHederaHcsConfigured(config)) {
    return { ok: false, error: "not_configured" };
  }
  const messageUtf8 = JSON.stringify({
    v: 1,
    type: "sprint7_hcs_smoke",
    at: new Date().toISOString(),
  });
  const submitted = await submitHcsMessage(config, messageUtf8);
  if ("error" in submitted) {
    return { ok: false, error: submitted.error };
  }
  const mirrorUrl = `${hederaMirrorBaseUrl(config)}/api/v1/transactions/${encodeURIComponent(submitted.transactionId)}`;
  return {
    ok: true,
    transactionId: submitted.transactionId,
    topicId: submitted.topicId,
    mirrorUrl,
  };
}

export async function mirrorConfirmBlockchainEvent(options: {
  db: Database;
  config: ApiEnv;
  eventId: string;
}) {
  const { db, config, eventId } = options;
  const row = await db.query.blockchainEvents.findFirst({
    where: eq(blockchainEvents.id, eventId),
  });
  if (!row) {
    return { error: "not_found" as const };
  }
  if (row.status === "confirmed" || row.status === "not_configured") {
    return { event: row, duplicate: true as const };
  }
  if (!row.transactionId) {
    return { error: "missing_transaction_id" as const };
  }

  if (row.transactionId.startsWith("sim_hcs_") && config.HEDERA_HCS_SIMULATE) {
    const [updated] = await db
      .update(blockchainEvents)
      .set({ status: "confirmed", confirmedAt: new Date() })
      .where(eq(blockchainEvents.id, eventId))
      .returning();
    return { event: updated, duplicate: false as const };
  }

  const mirror = hederaMirrorBaseUrl(config);
  const url = `${mirror}/api/v1/transactions/${encodeURIComponent(row.transactionId)}`;
  try {
    const res = await fetch(url, { headers: { accept: "application/json" } });
    if (!res.ok) {
      return { error: "mirror_not_found" as const };
    }
    const body = (await res.json()) as { transactions?: unknown[] };
    if (!body.transactions?.length) {
      return { error: "mirror_not_found" as const };
    }
  } catch {
    return { error: "mirror_unreachable" as const };
  }

  const [updated] = await db
    .update(blockchainEvents)
    .set({ status: "confirmed", confirmedAt: new Date() })
    .where(
      and(
        eq(blockchainEvents.id, eventId),
        eq(blockchainEvents.status, "pending"),
      ),
    )
    .returning();

  return { event: updated?.[0] ?? row, duplicate: false as const };
}
