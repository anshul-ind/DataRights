import type { HederaHcsResult, HederaIntegration } from "./types";

export function createHederaIntegration(): HederaIntegration {
  return {
    async recordLicenseEvent(): Promise<HederaHcsResult> {
      return { ok: false, reason: "Not configured" };
    },
  };
}
