export type StorageProvider = "local" | "zerog";

export type StoragePutInput = {
  /** Stable logical key. Never derived from client-supplied paths. */
  objectKey: string;
  data: Buffer;
};

export type StoragePutResult = {
  provider: StorageProvider;
  objectKey: string;
  /** Content address: sha256 of the stored bytes (local) or 0G Merkle root. */
  rootHash: string;
  sizeBytes: number;
};

export type StorageGetInput = {
  objectKey: string;
  rootHash: string;
};

export interface StorageAdapter {
  readonly provider: StorageProvider;
  put(input: StoragePutInput): Promise<StoragePutResult>;
  /** Returns the exact stored bytes or throws an integrity error. */
  get(input: StorageGetInput): Promise<Buffer>;
}
