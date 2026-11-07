import {
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type UploadManifest = {
  uploadId: string;
  assetId: string;
  contributorUserId: string;
  assetType: string;
  mimeType: string;
  originalFilename: string | null;
  sizeBytes: number;
  checksumSha256: string;
  chunkSize: number;
  totalChunks: number;
  createdAt: string;
  expiresAt: string;
};

export class UploadSessionError extends Error {
  constructor(
    message: string,
    readonly code:
      | "not_found"
      | "expired"
      | "invalid_chunk"
      | "incomplete"
      | "checksum_mismatch",
  ) {
    super(message);
    this.name = "UploadSessionError";
  }
}

/**
 * Filesystem-backed chunk store. Each session is one directory with a
 * manifest and numbered `.chunk` files. Chunk bytes are plaintext only until
 * `complete` succeeds; the directory is then removed.
 */
export class UploadSessionStore {
  constructor(private readonly baseDir: string) {}

  async create(manifest: UploadManifest): Promise<void> {
    const dir = this.dirOf(manifest.uploadId);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await this.writeJson(path.join(dir, "manifest.json"), manifest);
  }

  async readManifest(uploadId: string): Promise<UploadManifest> {
    const file = path.join(this.dirOf(uploadId), "manifest.json");
    try {
      return JSON.parse(await readFile(file, "utf8")) as UploadManifest;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        throw new UploadSessionError("Upload session not found", "not_found");
      }
      throw error;
    }
  }

  async writeChunk(
    uploadId: string,
    index: number,
    data: Buffer,
  ): Promise<void> {
    const dir = this.dirOf(uploadId);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const target = path.join(dir, `${index}.chunk`);
    const temp = path.join(dir, `${index}.${process.pid}.tmp`);
    await writeFile(temp, data, { mode: 0o600 });
    await rename(temp, target);
  }

  /** Number of chunk files currently on disk for this session. */
  async receivedChunks(uploadId: string): Promise<number> {
    try {
      const entries = await readdir(this.dirOf(uploadId));
      return entries.filter((name) => name.endsWith(".chunk")).length;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return 0;
      }
      throw error;
    }
  }

  /** Read every chunk in order; fails when any index is missing. */
  async assemble(
    uploadId: string,
    manifest: UploadManifest,
  ): Promise<Buffer> {
    const dir = this.dirOf(uploadId);
    const chunks: Buffer[] = [];

    for (let index = 0; index < manifest.totalChunks; index += 1) {
      const file = path.join(dir, `${index}.chunk`);
      try {
        const info = await stat(file);
        const expected =
          index === manifest.totalChunks - 1
            ? manifest.sizeBytes - manifest.chunkSize * index
            : manifest.chunkSize;
        if (info.size !== expected) {
          throw new UploadSessionError(
            `Chunk ${index} has ${info.size} bytes, expected ${expected}`,
            "invalid_chunk",
          );
        }
        chunks.push(await readFile(file));
      } catch (error) {
        if (error instanceof UploadSessionError) {
          throw error;
        }
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
          throw new UploadSessionError(
            `Chunk ${index} has not been uploaded`,
            "incomplete",
          );
        }
        throw error;
      }
    }

    const combined = Buffer.concat(chunks);
    if (combined.byteLength !== manifest.sizeBytes) {
      throw new UploadSessionError(
        `Uploaded ${combined.byteLength} bytes, expected ${manifest.sizeBytes}`,
        "incomplete",
      );
    }
    return combined;
  }

  async remove(uploadId: string): Promise<void> {
    await rm(this.dirOf(uploadId), { recursive: true, force: true });
  }

  private dirOf(uploadId: string): string {
    if (!UUID_RE.test(uploadId)) {
      throw new UploadSessionError("Invalid upload id", "not_found");
    }
    const base = path.resolve(this.baseDir);
    const dir = path.resolve(base, uploadId);
    if (!dir.startsWith(base + path.sep)) {
      throw new UploadSessionError("Invalid upload id", "not_found");
    }
    return dir;
  }

  private async writeJson(file: string, value: unknown): Promise<void> {
    const temp = `${file}.${process.pid}.tmp`;
    await writeFile(temp, JSON.stringify(value), { mode: 0o600 });
    await rename(temp, file);
  }
}
