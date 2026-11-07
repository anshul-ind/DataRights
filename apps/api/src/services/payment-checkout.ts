import { and, desc, eq } from "drizzle-orm";
import Stripe from "stripe";

import {
  datasetLicenses,
  datasets,
  paymentIntents,
  purchases,
  type Database,
} from "@datarights/database";
import type { ApiEnv } from "@datarights/shared";

import {
  buildHederaPaymentMemo,
  hederaInstructionsFromMetadata,
  hederaMirrorBaseUrl,
  hederaTreasuryAccountId,
  isHederaPaymentConfigured,
  priceCentsToTinybars,
  type HederaCheckoutInstructions,
} from "./hedera-payment-config.js";
import { getPaymentProviderMode } from "./payment-config.js";

async function loadPublishedDatasetWithLicense(
  db: Database,
  datasetId: string,
) {
  const dataset = await db.query.datasets.findFirst({
    where: and(eq(datasets.id, datasetId), eq(datasets.status, "published")),
  });
  if (!dataset) {
    return null;
  }
  const [license] = await db
    .select()
    .from(datasetLicenses)
    .where(eq(datasetLicenses.datasetId, datasetId))
    .orderBy(desc(datasetLicenses.version))
    .limit(1);
  if (!license) {
    return null;
  }
  return { dataset, license };
}

export async function createDatasetCheckout(options: {
  db: Database;
  config: ApiEnv;
  organizationId: string;
  userId: string;
  datasetId: string;
  idempotencyKey: string;
}): Promise<
  | {
      purchase: {
        id: string;
        priceCents: number;
        currency: string;
        status: string;
      };
      paymentIntent: {
        id: string;
        status: string;
        clientSecret: string | null;
      };
      provider: "stripe" | "hedera" | "mock";
      devMode: boolean;
      hedera?: HederaCheckoutInstructions | null;
    }
  | { error: "not_found" | "idempotency_conflict" | "stripe_error"; message?: string }
> {
  const { db, config, organizationId, userId, datasetId, idempotencyKey } =
    options;

  const existingIntent = await db.query.paymentIntents.findFirst({
    where: eq(paymentIntents.idempotencyKey, idempotencyKey),
  });
  if (existingIntent) {
    const purchase = await db.query.purchases.findFirst({
      where: eq(purchases.id, existingIntent.purchaseId),
    });
    if (
      !purchase ||
      purchase.organizationId !== organizationId ||
      purchase.datasetId !== datasetId
    ) {
      return { error: "idempotency_conflict" };
    }

    const mode = getPaymentProviderMode(config);
    let clientSecret: string | null = null;
    let devMode = false;

    if (mode === "stripe" && existingIntent.providerRef) {
      const secret = config.STRIPE_SECRET_KEY?.trim();
      if (secret) {
        const stripe = new Stripe(secret);
        const pi = await stripe.paymentIntents.retrieve(existingIntent.providerRef);
        clientSecret = pi.client_secret;
        devMode = false;
      } else {
        clientSecret = "dev_mode_unconfigured_stripe";
        devMode = true;
      }
    } else if (mode === "mock") {
      clientSecret = "mock_client_secret";
      devMode = true;
    } else if (mode === "hedera") {
      clientSecret = null;
      const meta =
        existingIntent.providerMetadata &&
        typeof existingIntent.providerMetadata === "object"
          ? (existingIntent.providerMetadata as Record<string, unknown>)
          : {};
      devMode = meta.devMode === true || !isHederaPaymentConfigured(config);
    } else {
      clientSecret = null;
      devMode = true;
    }

    const hederaMeta =
      mode === "hedera" &&
      existingIntent.providerMetadata &&
      typeof existingIntent.providerMetadata === "object"
        ? hederaInstructionsFromMetadata(
            config,
            existingIntent.providerMetadata as Record<string, unknown>,
          )
        : null;

    return {
      purchase: {
        id: purchase.id,
        priceCents: purchase.priceCents,
        currency: purchase.currency,
        status: purchase.status,
      },
      paymentIntent: {
        id: existingIntent.id,
        status: existingIntent.status,
        clientSecret,
      },
      provider: mode === "stripe" ? "stripe" : mode === "hedera" ? "hedera" : "mock",
      devMode,
      hedera: hederaMeta,
    };
  }

  const loaded = await loadPublishedDatasetWithLicense(db, datasetId);
  if (!loaded) {
    return { error: "not_found" };
  }
  const { dataset, license } = loaded;

  const [purchase] = await db
    .insert(purchases)
    .values({
      organizationId,
      datasetId,
      datasetLicenseId: license.id,
      purchasedByUserId: userId,
      status: "pending",
      priceCents: dataset.priceCents,
      currency: dataset.currency,
    })
    .returning();

  if (!purchase) {
    throw new Error("insert purchase failed");
  }

  const mode = getPaymentProviderMode(config);

  if (mode === "stripe") {
    const secret = config.STRIPE_SECRET_KEY?.trim();
    if (!secret) {
      const [pi] = await db
        .insert(paymentIntents)
        .values({
          purchaseId: purchase.id,
          provider: "stripe",
          amountCents: dataset.priceCents,
          currency: dataset.currency,
          status: "requires_payment",
          idempotencyKey,
          providerMetadata: { devMode: true, label: "STRIPE_SECRET_MISSING" },
        })
        .returning();
      if (!pi) {
        throw new Error("insert payment intent failed");
      }
      return {
        purchase: {
          id: purchase.id,
          priceCents: purchase.priceCents,
          currency: purchase.currency,
          status: purchase.status,
        },
        paymentIntent: {
          id: pi.id,
          status: pi.status,
          clientSecret: "dev_mode_unconfigured_stripe",
        },
        provider: "stripe",
        devMode: true,
      };
    }

    const stripe = new Stripe(secret);
    try {
      const stripePi = await stripe.paymentIntents.create(
        {
          amount: dataset.priceCents,
          currency: dataset.currency.toLowerCase(),
          automatic_payment_methods: { enabled: true },
          metadata: {
            purchase_id: purchase.id,
            organization_id: organizationId,
            dataset_id: datasetId,
          },
        },
        { idempotencyKey },
      );

      const [pi] = await db
        .insert(paymentIntents)
        .values({
          purchaseId: purchase.id,
          provider: "stripe",
          providerRef: stripePi.id,
          amountCents: dataset.priceCents,
          currency: dataset.currency,
          status: "requires_payment",
          idempotencyKey,
          providerMetadata: { stripeStatus: stripePi.status },
        })
        .returning();

      if (!pi) {
        throw new Error("insert payment intent failed");
      }

      return {
        purchase: {
          id: purchase.id,
          priceCents: purchase.priceCents,
          currency: purchase.currency,
          status: purchase.status,
        },
        paymentIntent: {
          id: pi.id,
          status: pi.status,
          clientSecret: stripePi.client_secret,
        },
        provider: "stripe",
        devMode: false,
      };
    } catch (e: unknown) {
      await db.delete(purchases).where(eq(purchases.id, purchase.id));
      const msg = e instanceof Error ? e.message : String(e);
      return { error: "stripe_error", message: msg };
    }
  }

  if (mode === "hedera") {
    const treasury = hederaTreasuryAccountId(config);
    if (!treasury) {
      const [pi] = await db
        .insert(paymentIntents)
        .values({
          purchaseId: purchase.id,
          provider: "hedera",
          amountCents: dataset.priceCents,
          currency: dataset.currency,
          status: "requires_payment",
          idempotencyKey,
          providerMetadata: {
            devMode: true,
            label: "HEDERA_NOT_CONFIGURED",
          },
        })
        .returning();
      if (!pi) {
        throw new Error("insert payment intent failed");
      }

      return {
        purchase: {
          id: purchase.id,
          priceCents: purchase.priceCents,
          currency: purchase.currency,
          status: purchase.status,
        },
        paymentIntent: {
          id: pi.id,
          status: pi.status,
          clientSecret: null,
        },
        provider: "hedera",
        devMode: true,
        hedera: null,
      };
    }

    const memo = buildHederaPaymentMemo(purchase.id);
    const amountTinybars = priceCentsToTinybars(dataset.priceCents, config);
    const network = config.HEDERA_NETWORK;
    const mirrorBaseUrl = hederaMirrorBaseUrl(config);

    const [pi] = await db
      .insert(paymentIntents)
      .values({
        purchaseId: purchase.id,
        provider: "hedera",
        amountCents: dataset.priceCents,
        currency: dataset.currency,
        status: "requires_payment",
        idempotencyKey,
        providerMetadata: {
          devMode: false,
          memo,
          amountTinybars,
          treasuryAccountId: treasury,
          network,
        },
      })
      .returning();
    if (!pi) {
      throw new Error("insert payment intent failed");
    }

    return {
      purchase: {
        id: purchase.id,
        priceCents: purchase.priceCents,
        currency: purchase.currency,
        status: purchase.status,
      },
      paymentIntent: {
        id: pi.id,
        status: pi.status,
        clientSecret: null,
      },
      provider: "hedera",
      devMode: false,
      hedera: {
        network,
        treasuryAccountId: treasury,
        amountTinybars,
        memo,
        mirrorBaseUrl,
      },
    };
  }

  const [pi] = await db
    .insert(paymentIntents)
    .values({
      purchaseId: purchase.id,
      provider: "stripe",
      amountCents: dataset.priceCents,
      currency: dataset.currency,
      status: "requires_payment",
      idempotencyKey,
      providerMetadata: { mock: true },
    })
    .returning();

  if (!pi) {
    throw new Error("insert payment intent failed");
  }

  return {
    purchase: {
      id: purchase.id,
      priceCents: purchase.priceCents,
      currency: purchase.currency,
      status: purchase.status,
    },
    paymentIntent: {
      id: pi.id,
      status: pi.status,
      clientSecret: "mock_client_secret",
    },
    provider: "mock",
    devMode: true,
  };
}
