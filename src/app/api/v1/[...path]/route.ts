import { NextResponse } from "next/server";

/**
 * Same-origin proxy to the Fastify API so the browser can call `/api/v1/...`
 * without CORS and without setting `NEXT_PUBLIC_API_URL` during local dev.
 *
 * Configure `API_PROXY_TARGET` (server-only) or `NEXT_PUBLIC_API_URL` as the upstream base.
 */
const UPSTREAM =
  process.env.API_PROXY_TARGET?.replace(/\/$/, "") ??
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ??
  "http://127.0.0.1:3001";

function buildTarget(pathSegments: string[], request: Request): string {
  const path = pathSegments.join("/");
  const url = new URL(request.url);
  return `${UPSTREAM}/v1/${path}${url.search}`;
}

const hopByHop = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailers",
  "transfer-encoding",
  "upgrade",
  "host",
  "content-length",
]);

function forwardHeaders(request: Request): Headers {
  const out = new Headers();
  request.headers.forEach((value, key) => {
    if (!hopByHop.has(key.toLowerCase())) {
      out.set(key, value);
    }
  });
  return out;
}

async function proxy(request: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const target = buildTarget(path, request);
  const headers = forwardHeaders(request);
  const init: RequestInit = {
    method: request.method,
    headers,
    redirect: "manual",
  };
  if (request.method !== "GET" && request.method !== "HEAD") {
    init.body = await request.arrayBuffer();
  }

  const res = await fetch(target, init);

  const responseHeaders = new Headers();
  res.headers.forEach((value, key) => {
    if (key.toLowerCase() !== "transfer-encoding") {
      responseHeaders.set(key, value);
    }
  });

  return new NextResponse(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers: responseHeaders,
  });
}

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
