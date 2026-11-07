/**
 * Browser API base for credentialed `fetch` calls. Prefer same-origin `/api/v1`
 * (Next rewrite/proxy) so `NEXT_PUBLIC_API_URL` is optional in local dev.
 */
export function getBrowserApiBase(): string {
  if (typeof window !== "undefined") {
    return "/api/v1";
  }
  return (
    process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ??
    "http://127.0.0.1:3001/v1"
  );
}
