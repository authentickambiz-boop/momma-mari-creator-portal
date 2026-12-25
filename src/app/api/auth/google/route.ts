import { NextResponse } from "next/server";
import { appBaseUrl } from "@/lib/format";
import { createOAuthState, googleAuthUrl, googleConfigured, oauthStateCookieName } from "@/lib/google-oauth";
import { PORTAL_HOME_COOKIE, portalHomeReturn } from "@/lib/portal-return";
import { sessionCookieOptions } from "@/lib/session";

export async function GET(request: Request) {
  const rawNext = new URL(request.url).searchParams.get("next");
  const home = portalHomeReturn(rawNext);
  if (!googleConfigured()) {
    const target = home
      ? `${appBaseUrl()}/login?error=not_configured&next=${home}`
      : `${appBaseUrl()}/login?error=not_configured`;
    return NextResponse.redirect(target);
  }
  const state = await createOAuthState();
  const response = NextResponse.redirect(googleAuthUrl(state));
  response.cookies.set(oauthStateCookieName(), state, { ...sessionCookieOptions(), maxAge: 600 });
  if (home) {
    response.cookies.set(PORTAL_HOME_COOKIE, home, { ...sessionCookieOptions(), maxAge: 600 });
  } else {
    response.cookies.set(PORTAL_HOME_COOKIE, "", { ...sessionCookieOptions(), maxAge: 0 });
  }
  return response;
}
