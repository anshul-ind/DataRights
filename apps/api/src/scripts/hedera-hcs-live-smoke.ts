/**
 * Safe Testnet-only HCS smoke test. Does not touch purchases.
 * Usage (from repo root): pnpm --filter @datarights/api exec tsx src/scripts/hedera-hcs-live-smoke.ts
 */
import { loadEnv } from "../load-env.js";
import { parseApiEnv } from "@datarights/shared";

import { submitHcsStandaloneSmokeTest } from "../services/hedera-hcs.js";

loadEnv();
process.env.HEDERA_HCS_SIMULATE = "false";

const config = parseApiEnv(process.env);

async function main() {
  const result = await submitHcsStandaloneSmokeTest(config);
  if (!result.ok) {
    console.error(JSON.stringify({ ok: false, error: result.error }));
    process.exit(1);
  }
  console.log(
    JSON.stringify({
      ok: true,
      transactionId: result.transactionId,
      topicId: result.topicId,
      mirrorUrl: result.mirrorUrl,
      explorerUrl: `https://hashscan.io/testnet/transaction/${encodeURIComponent(result.transactionId)}`,
      messageType: "sprint7_hcs_smoke",
    }),
  );
}

main().catch((e) => {
  const msg = e instanceof Error ? e.message : String(e);
  console.error(JSON.stringify({ ok: false, error: msg }));
  process.exit(1);
});
