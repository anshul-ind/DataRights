import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { PGlite } from "@electric-sql/pglite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Apply every generated Drizzle migration, in filename order, to a PGlite
 * instance. This mirrors `drizzle-kit migrate` for integration tests.
 */
export async function applyMigrations(db: PGlite) {
  const migrationsDir = path.resolve(
    __dirname,
    "../../packages/database/migrations",
  );

  const files = readdirSync(migrationsDir)
    .filter((file) => file.endsWith(".sql"))
    .sort();

  for (const file of files) {
    const raw = readFileSync(path.join(migrationsDir, file), "utf8");
    const statements = raw
      .split("--> statement-breakpoint")
      .map((statement) => statement.trim())
      .filter(Boolean);

    for (const statement of statements) {
      await db.exec(statement);
    }
  }
}

/** @deprecated Use `applyMigrations`. Kept for existing Sprint 1 tests. */
export const applyInitialSchema = applyMigrations;
