import type { ApiEnv } from "@datarights/shared";

export type PaymentProviderMode = "stripe" | "hedera" | "mock";

export function getPaymentProviderMode(config: ApiEnv): PaymentProviderMode {
  return config.PAYMENT_PROVIDER;
}

/** Platform fee in basis points (100 = 1%). Remainder goes to contributors. */
export function platformFeeRateBps(config: ApiEnv): number {
  return config.PLATFORM_FEE_BPS;
}

/** Mock / Hedera stub finalize — enabled explicitly or automatically in development. */
export function isDevPaymentFinalizeEnabled(config: ApiEnv): boolean {
  if (config.PAYMENT_MOCK_CONFIRM) {
    return true;
  }
  return config.NODE_ENV === "development";
}
