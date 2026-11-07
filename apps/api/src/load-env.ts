/**
 * When you run `pnpm dev` from `apps/api`, Node's cwd is `apps/api` and the
 * default `dotenv/config` only looks for `.env` there — not the repo root where
 * people usually copy `.env.example`.
 *
 * Load order (later files override earlier):
 *   repo/.env → repo/.env.local → apps/api/.env → apps/api/.env.local
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import dotenv from "dotenv";

const here = path.dirname(fileURLToPath(import.meta.url));
/** `apps/api` (parent of `src/`) */
const apiDir = path.resolve(here, "..");
/** Monorepo root: parent of `apps/` */
const repoRoot = path.resolve(apiDir, "..", "..");

const candidates = [
  path.join(repoRoot, ".env"),
  path.join(repoRoot, ".env.local"),
  path.join(apiDir, ".env"),
  path.join(apiDir, ".env.local"),
];

export function loadEnv(): void {
  for (const filePath of candidates) {
    if (existsSync(filePath)) {
      dotenv.config({ path: filePath, override: true });
    }
  }
}
