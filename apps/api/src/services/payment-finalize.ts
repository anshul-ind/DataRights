import { randomBytes } from "node:crypto";

import { and, eq } from "drizzle-orm";

import {
  accessGrants,
  contributorRewards,
  datasetItems,
  datasetLicenses,
  ledgerEntries,
  paymentIntents,
  purchases,
  submissions,
  type Database,
} from "@datarights/database";
import type { ApiEnv } from "@datarights/shared";

import { hashToken } from "../lib/crypto.js";

import { recordAgentSpend } from "./agent-key-service.js";
import { recordLicensePurchaseOnHcs } from "./hedera-hcs.js";
import { platformFeeRateBps } from "./payment-config.js";

function splitCents(total: number, parts: number): number[] {
  if (parts <= 0) {
    return [];
  }
  const base = Math.floor(total / parts);
  const rem = total - base * parts;
  const out: number[] = [];
  for (let i = 0; i < parts; i++) {
    out.push(base + (i < rem ? 1 : 0));
  }
  return out;
}

export type FinalizeResult =
  | { ok: true; alreadyProcessed: true }
  | {
      ok: true;
      alreadyProcessed: false;
      accessToken: string;
      grantExpiresAt: string;
    }
  | {
      error:
        | "purchase_not_found"
        | "intent_mismatch"
        | "inconsistent_state"
        | "purchase_not_pending"
        | "intent_not_pending";
    };

/**
 * Idempotent: marks purchase paid, intent succeeded, writes balanced ledger rows,
 * creates contributor_reward rows, and issues an access grant for the buyer org.
 */
export async function finalizeSuccessfulPurchase(options: {
  db: Database;
  config: ApiEnv;
  purchaseId: string;
  paymentIntentId: string;
  provider: "stripe" | "hedera";
  providerRef: string;
}): Promise<FinalizeResult> {
  const { db, config, purchaseId, paymentIntentId, provider, providerRef } =
    options;

  const result = await db.transaction(async (tx) => {
    const purchase = await tx.query.purchases.findFirst({
      where: eq(purchases.id, purchaseId),
    });
    if (!purchase) {
      return { error: "purchase_not_found" as const };
    }

    const intent = await tx.query.paymentIntents.findFirst({
      where: eq(paymentIntents.id, paymentIntentId),
    });
    if (!intent || intent.purchaseId !== purchaseId) {
      return { error: "intent_mismatch" as const };
    }

    if (purchase.status === "paid" && intent.status === "succeeded") {
      return { ok: true as const, alreadyProcessed: true };
    }

    if (purchase.status === "paid" || intent.status === "succeeded") {
      return { error: "inconsistent_state" as const };
    }

    const priceCents = purchase.priceCents;
    const currency = purchase.currency;
    const orgId = purchase.organizationId;
    const datasetId = purchase.datasetId;

    const feeBps = platformFeeRateBps(config);
    const platformFeeCents = Math.floor((priceCents * feeBps) / 10_000);
    const contributorPoolCents = priceCents - platformFeeCents;

    const items = await tx
      .select({
        submissionId: datasetItems.submissionId,
        contributorUserId: submissions.contributorUserId,
      })
      .from(datasetItems)
      .innerJoin(submissions, eq(datasetItems.submissionId, submissions.id))
      .where(eq(datasetItems.datasetId, datasetId));

    const shares = splitCents(contributorPoolCents, items.length);

    const now = new Date();

    const updated = await tx
      .update(purchases)
      .set({ status: "paid", paidAt: now })
      .where(and(eq(purchases.id, purchaseId), eq(purchases.status, "pending")))
      .returning({ id: purchases.id });

    if (updated.length === 0) {
      return { error: "purchase_not_pending" as const };
    }

    const intentUp = await tx
      .update(paymentIntents)
      .set({
        status: "succeeded",
        providerRef:
          intent.providerRef && intent.providerRef.length > 0
            ? intent.providerRef
            : providerRef,
        provider,
        updatedAt: now,
      })
      .where(
        and(
          eq(paymentIntents.id, paymentIntentId),
          eq(paymentIntents.status, "requires_payment"),
        ),
      )
      .returning({ id: paymentIntents.id });

    if (intentUp.length === 0) {
      return { error: "intent_not_pending" as const };
    }

    await tx.insert(ledgerEntries).values([
      {
        organizationId: orgId,
        purchaseId,
        entryType: "buyer_charge",
        amountCents: -priceCents,
        currency,
        reference: providerRef,
        metadata: { provider },
      },
      {
        organizationId: orgId,
        purchaseId,
        entryType: "platform_fee",
        amountCents: platformFeeCents,
        currency,
        reference: providerRef,
        metadata: { provider },
      },
    ]);

    if (items.length === 0) {
      await tx.insert(ledgerEntries).values({
        purchaseId,
        entryType: "adjustment",
        amountCents: contributorPoolCents,
        currency,
        reference: providerRef,
        metadata: {
          note: "no_items_in_dataset",
          provider,
        },
      });
    } else {
      for (let i = 0; i < items.length; i++) {
        const row = items[i]!;
        const amt = shares[i] ?? 0;
        if (amt <= 0) {
          continue;
        }
        await tx.insert(ledgerEntries).values({
          organizationId: null,
          purchaseId,
          contributorUserId: row.contributorUserId,
          entryType: "contributor_reward",
          amountCents: amt,
          currency,
          reference: providerRef,
          metadata: { provider, submissionId: row.submissionId },
        });

        await tx
          .insert(contributorRewards)
          .values({
            contributorUserId: row.contributorUserId,
            submissionId: row.submissionId,
            purchaseId,
            amountCents: amt,
            currency,
            status: "approved",
          })
          .onConflictDoNothing({
            target: [contributorRewards.purchaseId, contributorRewards.submissionId],
          });
      }
    }

    const rawToken = randomBytes(32).toString("hex");
    const tokenHash = hashToken(rawToken);
    const grantExpires = new Date(
      Date.now() + config.ACCESS_GRANT_TTL_HOURS * 60 * 60 * 1000,
    );

    await tx.insert(accessGrants).values({
      organizationId: orgId,
      datasetId,
      purchaseId,
      agentQuoteId: null,
      issuedToUserId: purchase.purchasedByUserId,
      tokenHash,
      status: "active",
      maxDownloads: 100,
      expiresAt: grantExpires,
    });

    return {
      ok: true as const,
      alreadyProcessed: false,
      accessToken: rawToken,
      grantExpiresAt: grantExpires.toISOString(),
    };
  });

  if (!("ok" in result) || !result.ok) {
    return result;
  }

  if (!result.alreadyProcessed) {
    const purchase = await db.query.purchases.findFirst({
      where: eq(purchases.id, purchaseId),
    });
    const license = purchase
      ? await db.query.datasetLicenses.findFirst({
          where: eq(datasetLicenses.id, purchase.datasetLicenseId),
        })
      : null;
    if (purchase && license) {
      try {
        await recordLicensePurchaseOnHcs({
          db,
          config,
          purchaseId: purchase.id,
          datasetId: purchase.datasetId,
          datasetLicenseId: license.id,
          termsHash: license.termsHash,
        });
      } catch {
        // Payment must remain successful even if HCS submission fails.
      }
    }

    const intent = await db.query.paymentIntents.findFirst({
      where: eq(paymentIntents.id, paymentIntentId),
    });
    const meta =
      intent?.providerMetadata && typeof intent.providerMetadata === "object"
        ? (intent.providerMetadata as Record<string, unknown>)
        : {};
    const agentApiKeyId =
      typeof meta.agentApiKeyId === "string" ? meta.agentApiKeyId : null;
    if (agentApiKeyId && purchase) {
      await recordAgentSpend({
        db,
        agentKeyId: agentApiKeyId,
        amountCents: purchase.priceCents,
      });
    }
  }

  return result;
}
