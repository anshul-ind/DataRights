import { randomBytes } from "node:crypto";

import { and, desc, eq, gt, isNull, lt, or } from "drizzle-orm";

import {
  accessGrants,
  agentApiKeys,
  agentQuotes,
  datasetLicenses,
  datasets,
  purchases,
  type Database,
} from "@datarights/database";
import type { ApiEnv } from "@datarights/shared";

import { hashToken } from "../lib/crypto.js";
import { getDatasetIdForAsset } from "./dataset-service.js";

export async function createQuoteForOrg(options: {
  db: Database;
  organizationId: string;
  datasetId: string;
  agentApiKeyId?: string | null;
  /** Quote lifetime in minutes (default 60). */
  ttlMinutes?: number;
}) {
  const {
    db,
    organizationId,
    datasetId,
    agentApiKeyId = null,
    ttlMinutes = 60,
  } = options;

  const dataset = await db.query.datasets.findFirst({
    where: and(eq(datasets.id, datasetId), eq(datasets.status, "published")),
  });
  if (!dataset) {
    return { error: "not_found" as const };
  }

  const [latest] = await db
    .select()
    .from(datasetLicenses)
    .where(eq(datasetLicenses.datasetId, datasetId))
    .orderBy(desc(datasetLicenses.version))
    .limit(1);

  if (!latest) {
    return { error: "license_not_ready" as const };
  }

  const expiresAt = new Date(Date.now() + ttlMinutes * 60_000);

  const [quote] = await db
    .insert(agentQuotes)
    .values({
      organizationId,
      agentApiKeyId,
      datasetId,
      amountCents: dataset.priceCents,
      currency: dataset.currency,
      status: "open",
      expiresAt,
    })
    .returning();

  if (!quote) {
    return { error: "insert_failed" as const };
  }

  return {
    quote,
    datasetLicenseId: latest.id,
    datasetLicenseVersion: latest.version,
  };
}

export async function acceptQuoteAndIssueGrant(options: {
  db: Database;
  config: ApiEnv;
  organizationId: string;
  userId: string;
  quoteId: string;
  agentKeyId?: string | null;
}) {
  const { db, config, organizationId, userId, quoteId, agentKeyId = null } =
    options;

  const quote = await db.query.agentQuotes.findFirst({
    where: and(
      eq(agentQuotes.id, quoteId),
      eq(agentQuotes.organizationId, organizationId),
    ),
  });
  if (!quote) {
    return { error: "not_found" as const };
  }
  if (quote.status !== "open") {
    return { error: "not_open" as const };
  }
  if (quote.expiresAt.getTime() <= Date.now()) {
    await db
      .update(agentQuotes)
      .set({ status: "expired" })
      .where(eq(agentQuotes.id, quoteId));
    return { error: "expired" as const };
  }

  let purchaseId: string | null = null;

  if (!config.DATA_MARKETPLACE_DEV_GRANTS) {
    const [paidPurchase] = await db
      .select()
      .from(purchases)
      .where(
        and(
          eq(purchases.organizationId, organizationId),
          eq(purchases.datasetId, quote.datasetId),
          eq(purchases.status, "paid"),
          eq(purchases.purchasedByUserId, userId),
        ),
      )
      .limit(1);

    if (!paidPurchase) {
      return { error: "payment_required" as const };
    }
    purchaseId = paidPurchase.id;
  }

  await db
    .update(agentQuotes)
    .set({ status: "accepted", acceptedAt: new Date() })
    .where(eq(agentQuotes.id, quoteId));

  const rawToken = randomBytes(32).toString("hex");
  const tokenHash = hashToken(rawToken);

  const ttlHours = 24;
  const grantExpires = new Date(Date.now() + ttlHours * 60 * 60 * 1000);

  await db.insert(accessGrants).values({
    organizationId,
    datasetId: quote.datasetId,
    purchaseId,
    agentQuoteId: quote.id,
    issuedToUserId: userId,
    issuedToAgentKeyId: agentKeyId,
    tokenHash,
    status: "active",
    maxDownloads: 100,
    expiresAt: grantExpires,
  });

  return { accessToken: rawToken, expiresAt: grantExpires.toISOString() };
}

export async function assertGrantTokenAllowsAssetDownload(options: {
  db: Database;
  accessToken: string;
  assetId: string;
}) {
  const { db, accessToken, assetId } = options;
  const tokenHash = hashToken(accessToken);
  const now = new Date();

  const grant = await db.query.accessGrants.findFirst({
    where: and(
      eq(accessGrants.tokenHash, tokenHash),
      eq(accessGrants.status, "active"),
      gt(accessGrants.expiresAt, now),
      lt(accessGrants.downloadCount, accessGrants.maxDownloads),
    ),
  });

  if (!grant) {
    return { ok: false as const, reason: "invalid_grant" as const };
  }

  const datasetId = await getDatasetIdForAsset(db, assetId);
  if (!datasetId || datasetId !== grant.datasetId) {
    return { ok: false as const, reason: "wrong_dataset" as const };
  }

  return { ok: true as const, grant };
}

export async function validateAgentApiKeyForOrg(options: {
  db: Database;
  organizationId: string;
  rawKey: string;
}) {
  const { db, organizationId, rawKey } = options;
  if (!rawKey.startsWith("dr_")) {
    return null;
  }
  const keyHash = hashToken(rawKey);

  const row = await db.query.agentApiKeys.findFirst({
    where: and(
      eq(agentApiKeys.keyHash, keyHash),
      eq(agentApiKeys.organizationId, organizationId),
      eq(agentApiKeys.status, "active"),
      or(isNull(agentApiKeys.expiresAt), gt(agentApiKeys.expiresAt, new Date())),
    ),
  });

  return row ?? null;
}
