import type { ApiEnv } from "@datarights/shared";

import {
  buildHederaPaymentMemo,
  hederaMirrorBaseUrl,
  hederaTreasuryAccountId,
  priceCentsToTinybars,
} from "./hedera-payment-config.js";

export type HederaTransferVerifyInput = {
  config: ApiEnv;
  transactionId: string;
  purchaseId: string;
  priceCents: number;
  expectedMemo?: string;
};

export type HederaTransferVerifyResult =
  | { ok: true; transactionId: string; amountTinybars: number }
  | {
      error:
        | "mirror_unreachable"
        | "transaction_not_found"
        | "not_transfer"
        | "treasury_mismatch"
        | "amount_too_low"
        | "memo_mismatch"
        | "invalid_transaction_id";
    };

type MirrorTransfer = { account: string; amount: number };

type MirrorTransactionRow = {
  name?: string;
  transaction_id?: string;
  memo_base64?: string;
  transfers?: MirrorTransfer[];
};

function decodeMemoBase64(b64: string | undefined): string {
  if (!b64) {
    return "";
  }
  try {
    return Buffer.from(b64, "base64").toString("utf8");
  } catch {
    return "";
  }
}

function verifySimulatedTransfer(
  input: HederaTransferVerifyInput,
): HederaTransferVerifyResult {
  const { transactionId, priceCents, config } = input;
  const expectedTinybars = priceCentsToTinybars(priceCents, config);
  const treasury = hederaTreasuryAccountId(config);
  if (!treasury) {
    return { error: "treasury_mismatch" };
  }

  if (transactionId === "sim_hedera_invalid") {
    return { error: "memo_mismatch" };
  }

  if (!transactionId.startsWith("sim_hedera_ok_")) {
    return { error: "transaction_not_found" };
  }

  return {
    ok: true,
    transactionId,
    amountTinybars: expectedTinybars,
  };
}

export async function verifyHederaTransferReceipt(
  input: HederaTransferVerifyInput,
): Promise<HederaTransferVerifyResult> {
  const { config, transactionId, purchaseId, priceCents } = input;
  const treasury = hederaTreasuryAccountId(config);
  if (!treasury) {
    return { error: "treasury_mismatch" };
  }

  if (!transactionId || transactionId.length < 10) {
    return { error: "invalid_transaction_id" };
  }

  if (
    config.HEDERA_PAYMENT_SIMULATE_VERIFY &&
    transactionId.startsWith("sim_hedera_")
  ) {
    return verifySimulatedTransfer(input);
  }

  const expectedMemo = input.expectedMemo ?? buildHederaPaymentMemo(purchaseId);
  const expectedTinybars = priceCentsToTinybars(priceCents, config);
  const mirror = hederaMirrorBaseUrl(config);
  const url = `${mirror}/api/v1/transactions/${encodeURIComponent(transactionId)}`;

  let payload: { transactions?: MirrorTransactionRow[] };
  try {
    const res = await fetch(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(20_000),
    });
    if (res.status === 404) {
      return { error: "transaction_not_found" };
    }
    if (!res.ok) {
      return { error: "mirror_unreachable" };
    }
    payload = (await res.json()) as { transactions?: MirrorTransactionRow[] };
  } catch {
    return { error: "mirror_unreachable" };
  }

  const row = payload.transactions?.[0];
  if (!row) {
    return { error: "transaction_not_found" };
  }

  const txName = (row.name ?? "").toUpperCase();
  if (!txName.includes("CRYPTOTRANSFER")) {
    return { error: "not_transfer" };
  }

  const memo = decodeMemoBase64(row.memo_base64);
  if (memo !== expectedMemo) {
    return { error: "memo_mismatch" };
  }

  const credit = (row.transfers ?? []).find(
    (t) => t.account === treasury && t.amount > 0,
  );
  if (!credit) {
    return { error: "treasury_mismatch" };
  }

  if (credit.amount < expectedTinybars) {
    return { error: "amount_too_low" };
  }

  return {
    ok: true,
    transactionId: row.transaction_id ?? transactionId,
    amountTinybars: credit.amount,
  };
}
