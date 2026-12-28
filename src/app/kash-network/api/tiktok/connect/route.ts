import { NextResponse } from "next/server";
import {
  createTikTokOAuthState,
  tiktokAuthorizeUrl,
  tiktokConfigured,
  tiktokPageUrl,
  tiktokRedirectUri,
  tiktokStateCookieOptions,
  TIKTOK_STATE_COOKIE,
} from "@/lib/tiktok-sandbox";

export async function GET(request: Request) {
  if (!tiktokConfigured()) {
    return NextResponse.redirect(tiktokPageUrl(request, { error: "not_configured" }));
  }
  const state = await createTikTokOAuthState();
  const redirectUri = tiktokRedirectUri(request);
  const response = NextResponse.redirect(tiktokAuthorizeUrl(state, redirectUri));
  response.cookies.set(TIKTOK_STATE_COOKIE, state, tiktokStateCookieOptions(request));
  return response;
}
