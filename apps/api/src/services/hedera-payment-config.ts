import type { ApiEnv } from "@datarights/shared";

const ACCOUNT_RE = /^0\.0\.\d+$/;

export function hederaMirrorBaseUrl(config: ApiEnv): string {
  const custom = config.HEDERA_MIRROR_URL?.trim();
  if (custom) {
    return custom.replace(/\/$/, "");
  }
  return config.HEDERA_NETWORK === "mainnet"
    ? "https://mainnet-public.mirrornode.hedera.com"
    : "https://testnet.mirrornode.hedera.com";
}

export function hederaTreasuryAccountId(config: ApiEnv): string | null {
  const id =
    config.HEDERA_TREASURY_ACCOUNT_ID?.trim() ??
    config.HEDERA_ACCOUNT_ID?.trim();
  if (!id || !ACCOUNT_RE.test(id)) {
    return null;
  }
  return id;
}

export function isHederaPaymentConfigured(config: ApiEnv): boolean {
  return hederaTreasuryAccountId(config) !== null;
}

/** USD cents → tinybars for testnet checkout (not a live FX feed). */
export function priceCentsToTinybars(priceCents: number, config: ApiEnv): number {
  const rate = config.HEDERA_TINYBARS_PER_USD_CENT;
  const raw = priceCents * rate;
  return Math.max(config.HEDERA_MIN_TINYBARS, raw);
}

export function buildHederaPaymentMemo(purchaseId: string): string {
  const compact = purchaseId.replace(/-/g, "").slice(0, 40);
  return `DR-${compact}`;
}

export type HederaCheckoutInstructions = {
  network: "testnet" | "mainnet";
  treasuryAccountId: string;
  amountTinybars: number;
  memo: string;
  mirrorBaseUrl: string;
};

export function hederaInstructionsFromMetadata(
  config: ApiEnv,
  meta: Record<string, unknown>,
): HederaCheckoutInstructions | null {
  const treasury = meta.treasuryAccountId;
  const memo = meta.memo;
  const amountTinybars = meta.amountTinybars;
  if (
    typeof treasury !== "string" ||
    typeof memo !== "string" ||
    typeof amountTinybars !== "number"
  ) {
    return null;
  }
  return {
    network: config.HEDERA_NETWORK,
    treasuryAccountId: treasury,
    amountTinybars,
    memo,
    mirrorBaseUrl: hederaMirrorBaseUrl(config),
  };
}
