/**
 * HS256 JWT verification for the Next.js edge middleware.
 *
 * The API remains the authorization authority (it re-reads the user from the
 * database on every request). The middleware only decides whether a request
 * may render a protected route, and whether an admin route is allowed.
 */

export type EdgeAccessClaims = {
  sub: string;
  platformRole: "user" | "platform_admin";
  worldIdVerified: boolean;
};

function base64UrlToBytes(input: string): Uint8Array {
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(
    normalized.length + ((4 - (normalized.length % 4)) % 4),
    "=",
  );
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function decodeJson(input: string): Record<string, unknown> | null {
  try {
    const value = JSON.parse(new TextDecoder().decode(base64UrlToBytes(input)));
    return typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export async function verifyAccessTokenEdge(
  token: string,
  secret: string,
): Promise<EdgeAccessClaims | null> {
  if (!secret || secret.length < 32) {
    return null;
  }

  const parts = token.split(".");
  if (parts.length !== 3) {
    return null;
  }
  const [encodedHeader, encodedPayload, encodedSignature] = parts;

  const header = decodeJson(encodedHeader);
  if (!header || header.alg !== "HS256" || header.typ !== "JWT") {
    return null;
  }

  const key = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(new TextEncoder().encode(secret)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );

  const valid = await crypto.subtle.verify(
    "HMAC",
    key,
    toArrayBuffer(base64UrlToBytes(encodedSignature)),
    toArrayBuffer(new TextEncoder().encode(`${encodedHeader}.${encodedPayload}`)),
  );
  if (!valid) {
    return null;
  }

  const payload = decodeJson(encodedPayload);
  if (!payload || typeof payload.sub !== "string" || payload.typ !== "access") {
    return null;
  }
  if (typeof payload.exp !== "number" || payload.exp * 1000 <= Date.now()) {
    return null;
  }

  return {
    sub: payload.sub,
    platformRole:
      payload.platformRole === "platform_admin" ? "platform_admin" : "user",
    worldIdVerified: payload.worldIdVerified === true,
  };
}
