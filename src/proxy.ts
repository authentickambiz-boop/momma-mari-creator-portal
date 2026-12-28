import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { publicPageCacheControl } from "@/lib/public-cache";
import { isKashNetworkPath } from "@/lib/tiktok-sandbox-client";

function fastPortalPath(pathname: string) {
  return pathname === "/login" || pathname === "/signup" || pathname === "/portal/login" || pathname === "/portal/signup";
}

/** Login and sign-up skip the seasonal read. KA$H Network skips portal chrome. */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const kashDemo = isKashNetworkPath(pathname);
  if (!fastPortalPath(pathname) && !kashDemo) return NextResponse.next();
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-pathname", pathname);
  if (fastPortalPath(pathname) || kashDemo) requestHeaders.set("x-portal-fast", "1");
  if (kashDemo) requestHeaders.set("x-kash-demo", "1");
  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });
  const cache = publicPageCacheControl(pathname, request.cookies.has("mm_session"));
  if (cache) {
    response.headers.set("Cache-Control", cache);
    response.headers.set("CDN-Cache-Control", cache);
  }
  return response;
}

export const config = {
  matcher: [
    "/login",
    "/signup",
    "/portal/login",
    "/portal/signup",
    "/kash-network",
    "/kash-network/:path*",
    "/portal/kash-network",
    "/portal/kash-network/:path*",
  ],
};
