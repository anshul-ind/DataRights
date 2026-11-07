import type { ApiEnv } from "@datarights/shared";

import { LocalStorageAdapter } from "./local.js";
import type { StorageAdapter } from "./types.js";
import { ZerogStorageAdapter } from "./zerog.js";

export type { StorageAdapter } from "./types.js";

export function createStorageAdapter(
  config: Pick<
    ApiEnv,
    | "STORAGE_PROVIDER"
    | "ASSET_STORAGE_DIR"
    | "ZEROG_INDEXER_RPC"
    | "ZEROG_RPC"
    | "ZEROG_PRIVATE_KEY"
  >,
): StorageAdapter {
  if (config.STORAGE_PROVIDER === "zerog") {
    const missing = [
      ["ZEROG_INDEXER_RPC", config.ZEROG_INDEXER_RPC],
      ["ZEROG_RPC", config.ZEROG_RPC],
      ["ZEROG_PRIVATE_KEY", config.ZEROG_PRIVATE_KEY],
    ]
      .filter(([, value]) => !value)
      .map(([name]) => name);

    if (missing.length > 0) {
      throw new Error(
        `STORAGE_PROVIDER=zerog requires ${missing.join(", ")}; refusing to fall back to local storage`,
      );
    }

    return new ZerogStorageAdapter({
      indexerRpc: config.ZEROG_INDEXER_RPC!,
      evmRpc: config.ZEROG_RPC!,
      privateKey: config.ZEROG_PRIVATE_KEY!,
    });
  }

  return new LocalStorageAdapter(config.ASSET_STORAGE_DIR);
}
