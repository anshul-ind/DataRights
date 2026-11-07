/**
 * World ID integration surface (implementation in real.ts, Phase 3).
 */

export type WorldVerifyResult =
  | { ok: true }
  | { ok: false; reason: string };

export interface WorldIntegration {
  verifyProof(_input: unknown): Promise<WorldVerifyResult>;
}
