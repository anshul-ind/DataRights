import type {
  StorageAdapter,
  StorageGetInput,
  StoragePutInput,
  StoragePutResult,
} from "./types.js";

export type ZerogStorageConfig = {
  indexerRpc: string;
  evmRpc: string;
  privateKey: string;
};

/**
 * 0G Storage adapter (official `@0gfoundation/0g-storage-ts-sdk`).
 *
 * The encrypted object is uploaded as in-memory data, never plaintext. Reads
 * request Merkle proofs and then the asset service re-verifies the plaintext
 * SHA-256 after decryption.
 *
 * Network access is only attempted when STORAGE_PROVIDER=zerog; the SDK is
 * imported lazily so local development and tests do not touch the network.
 */
export class ZerogStorageAdapter implements StorageAdapter {
  readonly provider = "zerog" as const;

  constructor(private readonly config: ZerogStorageConfig) {}

  async put(input: StoragePutInput): Promise<StoragePutResult> {
    const [{ Indexer, MemData }, { JsonRpcProvider, Wallet }] =
      await Promise.all([
        import("@0gfoundation/0g-storage-ts-sdk"),
        import("ethers"),
      ]);

    const provider = new JsonRpcProvider(this.config.evmRpc);
    const signer = new Wallet(this.config.privateKey, provider);
    const indexer = new Indexer(this.config.indexerRpc);
    const file = new MemData(input.data);

    const [tx, error] = await indexer.upload(
      file,
      this.config.evmRpc,
      // ethers v6 ESM/CJS declaration mismatch in the SDK (documented gotcha).
      signer as unknown as Parameters<typeof indexer.upload>[2],
    );
    if (error) {
      throw new Error(`0G upload failed: ${error.message}`);
    }

    const rootHash =
      "rootHash" in tx ? tx.rootHash : (tx.rootHashes[0] ?? null);
    if (!rootHash) {
      throw new Error("0G upload returned no root hash");
    }

    return {
      provider: this.provider,
      objectKey: input.objectKey,
      rootHash,
      sizeBytes: input.data.byteLength,
    };
  }

  async get(input: StorageGetInput): Promise<Buffer> {
    const { Indexer } = await import("@0gfoundation/0g-storage-ts-sdk");
    const indexer = new Indexer(this.config.indexerRpc);

    const [blob, error] = await indexer.downloadToBlob(input.rootHash, {
      proof: true,
    });
    if (error) {
      throw new Error(`0G download failed: ${error.message}`);
    }

    return Buffer.from(await blob.arrayBuffer());
  }
}
