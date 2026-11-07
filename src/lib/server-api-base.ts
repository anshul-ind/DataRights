/**
 * Server-side fetch base for calling Fastify directly (no `/api/v1` Next proxy).
 * Matches `src/app/api/v1/[...path]/route.ts` defaults.
 */
export function getServerApiBaseUrl(): string {
  return (
    process.env.API_PROXY_TARGET?.replace(/\/$/, "") ??
    process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ??
    "http://127.0.0.1:3001"
  );
}
