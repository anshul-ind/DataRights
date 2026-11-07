/**
 * Server-side Postgres client will be wired when Next.js calls the API or DB directly.
 * API uses `packages/database` + `DATABASE_URL`. Do not import `pg` from client components.
 */

const databaseUrl = process.env.DATABASE_URL;

export function requireDatabaseUrl(): string {
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is not set");
  }

  return databaseUrl;
}
