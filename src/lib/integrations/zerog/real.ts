import type { ZerogIntegration, ZerogUploadResult } from "./types";

export function createZerogIntegration(): ZerogIntegration {
  return {
    async uploadFile(): Promise<ZerogUploadResult> {
      return { ok: false, reason: "Not configured" };
    },
  };
}
