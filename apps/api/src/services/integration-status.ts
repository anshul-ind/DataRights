import type { ApiEnv } from "@datarights/shared";

import { isHederaHcsConfigured } from "./hedera-hcs.js";
import { isHederaPaymentConfigured } from "./hedera-payment-config.js";
import { getPaymentProviderMode } from "./payment-config.js";

export function buildIntegrationStatus(config: ApiEnv) {
  const hcsConfigured = isHederaHcsConfigured(config);
  return {
    storage: {
      provider: config.STORAGE_PROVIDER ?? "local",
      status: (config.STORAGE_PROVIDER ?? "local") === "local" ? ("dev" as const) : ("ok" as const),
    },
    payments: {
      provider: getPaymentProviderMode(config),
      stripeConfigured: Boolean(config.STRIPE_SECRET_KEY?.trim()),
      hederaTreasuryConfigured: isHederaPaymentConfigured(config),
    },
    hedera: {
      hcsConfigured,
      hcsSimulate: config.HEDERA_HCS_SIMULATE,
      network: config.HEDERA_NETWORK,
      notConfiguredLabel: hcsConfigured ? null : "Not recorded (not configured)",
    },
    worldId: {
      simulate: config.WORLD_ID_SIMULATE_VERIFY,
      appIdConfigured: Boolean(config.WORLD_ID_APP_ID?.trim()),
    },
    ai: {
      provider: config.AI_PROVIDER ?? "mock",
      queueMode: config.AI_QUEUE_MODE ?? "inline",
    },
    knownLimitations: {
      adminIntegrationsUi: "missing" as const,
      adminBlockchainEventsUi: "missing" as const,
      adminCommerceSummaryUi: "missing" as const,
      liveLicensePurchaseHcsCheckout: "unverified" as const,
      financeAdminRole: "deferred" as const,
    },
  };
}
