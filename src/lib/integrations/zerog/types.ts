/**
 * 0G Storage integration surface (implementation in real.ts, Phase 4).
 */

export type ZerogUploadResult =
  | { ok: true; rootHash: string }
  | { ok: false; reason: string };

export interface ZerogIntegration {
  uploadFile(_file: File): Promise<ZerogUploadResult>;
}
