import type { WorldIntegration, WorldVerifyResult } from "./types";

export function createWorldIntegration(): WorldIntegration {
  return {
    async verifyProof(): Promise<WorldVerifyResult> {
      return { ok: false, reason: "Not configured" };
    },
  };
}
