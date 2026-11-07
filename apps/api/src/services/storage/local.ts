import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

import { sha256Hex } from "../../lib/asset-crypto.js";
import type {
  StorageAdapter,
  StorageGetInput,
  StoragePutInput,
  StoragePutResult,
} from "./types.js";

/**
 * Development / single-node object store. Files are envelope-encrypted before
 * they reach this adapter, so disk contents are never plaintext.
 */
export class LocalStorageAdapter implements StorageAdapter {
  readonly provider = "local" as const;

  constructor(private readonly baseDir: string) {}

  async put(input: StoragePutInput): Promise<StoragePutResult> {
    const target = this.resolve(input.objectKey);
    await mkdir(path.dirname(target), { recursive: true });

    // Write-then-rename keeps a partial object from ever being visible.
    const temp = `${target}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(temp, input.data, { flag: "wx", mode: 0o600 });
    await rename(temp, target);

    return {
      provider: this.provider,
      objectKey: input.objectKey,
      rootHash: `0x${sha256Hex(input.data)}`,
      sizeBytes: input.data.byteLength,
    };
  }

  async get(input: StorageGetInput): Promise<Buffer> {
    const target = this.resolve(input.objectKey);
    const data = await readFile(target);
    const actual = `0x${sha256Hex(data)}`;
    if (actual !== input.rootHash) {
      throw new Error(
        `Stored object integrity check failed: expected ${input.rootHash}, got ${actual}`,
      );
    }
    return data;
  }

  private resolve(objectKey: string): string {
    const base = path.resolve(this.baseDir);
    const target = path.resolve(base, objectKey);
    if (target !== base && !target.startsWith(base + path.sep)) {
      throw new Error("Object key escapes the storage root");
    }
    return target;
  }
}
