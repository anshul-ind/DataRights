/**
 * Hedera (HCS / HTS) integration surface (implementation in real.ts, later phases).
 */

export type HederaHcsResult =
  | { ok: true; transactionId: string }
  | { ok: false; reason: string };

export interface HederaIntegration {
  recordLicenseEvent(_payload: unknown): Promise<HederaHcsResult>;
}
