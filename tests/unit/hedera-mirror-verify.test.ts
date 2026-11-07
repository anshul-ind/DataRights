import { describe, expect, it } from "vitest";

import { verifyHederaTransferReceipt } from "../../apps/api/src/services/hedera-mirror-verify.js";
import type { ApiEnv } from "@datarights/shared";

function hederaEnv(overrides: Partial<ApiEnv> = {}): ApiEnv {
  return {
    NODE_ENV: "test",
    DATABASE_URL: "postgresql://unused",
    JWT_SECRET: "x".repeat(32),
    PAYMENT_PROVIDER: "hedera",
    HEDERA_NETWORK: "testnet",
    HEDERA_TREASURY_ACCOUNT_ID: "0.0.12345",
    HEDERA_PAYMENT_SIMULATE_VERIFY: true,
    HEDERA_TINYBARS_PER_USD_CENT: 100_000,
    HEDERA_MIN_TINYBARS: 100_000,
    ...overrides,
  } as ApiEnv;
}

describe("Hedera mirror verify (simulated)", () => {
  const purchaseId = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

  it("accepts a simulated valid transfer id", async () => {
    const result = await verifyHederaTransferReceipt({
      config: hederaEnv(),
      transactionId: "sim_hedera_ok_test",
      purchaseId,
      priceCents: 1000,
    });
    expect("ok" in result && result.ok).toBe(true);
  });

  it("rejects forged simulated transfer", async () => {
    const result = await verifyHederaTransferReceipt({
      config: hederaEnv(),
      transactionId: "sim_hedera_invalid",
      purchaseId,
      priceCents: 1000,
    });
    expect("error" in result && result.error).toBe("memo_mismatch");
  });
});
