import { and, asc, eq, inArray, sql } from "drizzle-orm";

import {
  contributorProfiles,
  contributorRewards,
  ledgerEntries,
  payouts,
  type Database,
} from "@datarights/database";
import type { ApiEnv } from "@datarights/shared";

const inflightPayoutStatuses = [
  "requested",
  "approved",
  "processing",
] as const;

export function isPayoutMockAutoSettle(config: ApiEnv): boolean {
  if (config.PAYOUT_MOCK_AUTO_SETTLE) {
    return true;
  }
  return config.NODE_ENV === "development";
}

export async function getContributorEarningsSummary(
  db: Database,
  contributorUserId: string,
) {
  const [rewardRow] = await db
    .select({
      approvedCents: sql<number>`coalesce(sum(case when ${contributorRewards.status} = 'approved' then ${contributorRewards.amountCents} else 0 end), 0)`,
      paidCents: sql<number>`coalesce(sum(case when ${contributorRewards.status} = 'paid' then ${contributorRewards.amountCents} else 0 end), 0)`,
      pendingCents: sql<number>`coalesce(sum(case when ${contributorRewards.status} = 'pending' then ${contributorRewards.amountCents} else 0 end), 0)`,
    })
    .from(contributorRewards)
    .where(eq(contributorRewards.contributorUserId, contributorUserId));

  const [inFlightRow] = await db
    .select({
      cents: sql<number>`coalesce(sum(${payouts.amountCents}), 0)`,
    })
    .from(payouts)
    .where(
      and(
        eq(payouts.contributorUserId, contributorUserId),
        inArray(payouts.status, [...inflightPayoutStatuses]),
      ),
    );

  const approvedCents = Number(rewardRow?.approvedCents ?? 0);
  const inFlightCents = Number(inFlightRow?.cents ?? 0);
  const availableCents = Math.max(0, approvedCents - inFlightCents);

  const profile = await db.query.contributorProfiles.findFirst({
    where: eq(contributorProfiles.userId, contributorUserId),
  });

  return {
    approvedCents,
    paidCents: Number(rewardRow?.paidCents ?? 0),
    pendingCents: Number(rewardRow?.pendingCents ?? 0),
    inFlightPayoutCents: inFlightCents,
    availableCents,
    payoutTaxAcknowledged: Boolean(profile?.payoutTaxAcknowledgedAt),
    currency: "USD",
  };
}

export async function acknowledgePayoutTax(
  db: Database,
  contributorUserId: string,
) {
  const now = new Date();
  await db
    .insert(contributorProfiles)
    .values({
      userId: contributorUserId,
      payoutTaxAcknowledgedAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: contributorProfiles.userId,
      set: { payoutTaxAcknowledgedAt: now, updatedAt: now },
    });
  return { acknowledgedAt: now.toISOString() };
}

export type RequestPayoutResult =
  | { ok: true; payout: typeof payouts.$inferSelect; duplicate: boolean }
  | {
      error:
        | "tax_ack_required"
        | "insufficient_balance"
        | "invalid_amount"
        | "idempotency_conflict";
    };

export async function requestContributorPayout(options: {
  db: Database;
  config: ApiEnv;
  contributorUserId: string;
  amountCents: number;
  idempotencyKey: string;
  currency?: string;
}): Promise<RequestPayoutResult> {
  const {
    db,
    config,
    contributorUserId,
    amountCents,
    idempotencyKey,
    currency = "USD",
  } = options;

  if (amountCents <= 0) {
    return { error: "invalid_amount" };
  }

  if (config.PAYOUT_REQUIRES_TAX_ACK) {
    const profile = await db.query.contributorProfiles.findFirst({
      where: eq(contributorProfiles.userId, contributorUserId),
    });
    if (!profile?.payoutTaxAcknowledgedAt) {
      return { error: "tax_ack_required" };
    }
  }

  const [existingPayout] = await db
    .select()
    .from(payouts)
    .where(
      and(
        eq(payouts.contributorUserId, contributorUserId),
        eq(payouts.idempotencyKey, idempotencyKey),
      ),
    )
    .limit(1);

  if (existingPayout) {
    return { ok: true, payout: existingPayout, duplicate: true };
  }

  const summary = await getContributorEarningsSummary(db, contributorUserId);
  if (amountCents > summary.availableCents) {
    return { error: "insufficient_balance" };
  }

  return await db.transaction(async (tx) => {

    const [created] = await tx
      .insert(payouts)
      .values({
        contributorUserId,
        amountCents,
        currency,
        status: "requested",
        idempotencyKey,
        provider: isPayoutMockAutoSettle(config) ? "mock" : null,
      })
      .returning();

    if (!created) {
      return { error: "idempotency_conflict" as const };
    }

    let payoutRow = created;

    if (isPayoutMockAutoSettle(config)) {
      const now = new Date();
      const [paid] = await tx
        .update(payouts)
        .set({
          status: "paid",
          processedAt: now,
          providerRef: `mock_payout_${created.id}`,
        })
        .where(eq(payouts.id, created.id))
        .returning();
      payoutRow = paid ?? created;

      await tx.insert(ledgerEntries).values({
        contributorUserId,
        entryType: "payout",
        amountCents: -amountCents,
        currency,
        reference: payoutRow.providerRef,
        metadata: { provider: "mock", payoutId: payoutRow.id },
      });

      let remaining = amountCents;
      const rewards = await tx
        .select()
        .from(contributorRewards)
        .where(
          and(
            eq(contributorRewards.contributorUserId, contributorUserId),
            eq(contributorRewards.status, "approved"),
          ),
        )
        .orderBy(asc(contributorRewards.createdAt));

      for (const reward of rewards) {
        if (remaining <= 0) {
          break;
        }
        if (reward.amountCents <= remaining) {
          await tx
            .update(contributorRewards)
            .set({ status: "paid", paidAt: now })
            .where(eq(contributorRewards.id, reward.id));
          remaining -= reward.amountCents;
        }
      }
    }

    return { ok: true as const, payout: payoutRow, duplicate: false };
  });
}
