import { NextResponse, type NextRequest } from "next/server";

import { verifyAccessTokenEdge } from "@/lib/auth/edge-jwt";

export const ACCESS_COOKIE = "dr_access";

const PROTECTED_PREFIXES = [
  "/contributor",
  "/verify",
  "/upload",
  "/contributions",
  "/earnings",
  "/purchased",
  "/account",
  "/checkout",
  "/admin",
];

function isProtected(pathname: string) {
  return PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

function loginRedirect(req: NextRequest, clearCookie = false) {
  const url = new URL("/login", req.url);
  url.searchParams.set("next", `${req.nextUrl.pathname}${req.nextUrl.search}`);
  const response = NextResponse.redirect(url);
  if (clearCookie) {
    response.cookies.delete(ACCESS_COOKIE);
  }
  return response;
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (!isProtected(pathname)) {
    return NextResponse.next();
  }

  const token = req.cookies.get(ACCESS_COOKIE)?.value;
  if (!token) {
    return loginRedirect(req);
  }

  const claims = await verifyAccessTokenEdge(
    token,
    process.env.JWT_SECRET ?? "",
  );

  if (!claims) {
    return loginRedirect(req, true);
  }

  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    if (claims.platformRole !== "platform_admin") {
      const url = new URL("/", req.url);
      url.searchParams.set("denied", "admin");
      return NextResponse.redirect(url);
    }
  }

  const UPLOAD_PREFIX = "/upload";
  if (pathname === UPLOAD_PREFIX || pathname.startsWith(`${UPLOAD_PREFIX}/`)) {
    if (!claims.worldIdVerified) {
      const url = new URL("/verify", req.url);
      url.searchParams.set("next", `${req.nextUrl.pathname}${req.nextUrl.search}`);
      return NextResponse.redirect(url);
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/contributor/:path*",
    "/verify/:path*",
    "/upload/:path*",
    "/contributions/:path*",
    "/earnings/:path*",
    "/purchased/:path*",
    "/account/:path*",
    "/checkout/:path*",
    "/admin/:path*",
  ],
};
