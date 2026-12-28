import { NextResponse } from "next/server";
import {
  clearTikTokCookieOptions,
  encryptTikTokPayload,
  exchangeTikTokCode,
  missingSandboxScopes,
  readCookie,
  tiktokPageUrl,
  tiktokRedirectUri,
  tiktokSessionCookieOptions,
  TIKTOK_SESSION_COOKIE,
  TIKTOK_STATE_COOKIE,
  verifyTikTokOAuthState,
} from "@/lib/tiktok-sandbox";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const error = url.searchParams.get("error");
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const cookie = readCookie(request.headers.get("cookie"), TIKTOK_STATE_COOKIE);
  const fail = (reason: string) => {
    const response = NextResponse.redirect(tiktokPageUrl(request, { error: reason }));
    response.cookies.set(TIKTOK_STATE_COOKIE, "", clearTikTokCookieOptions(request));
    return response;
  };
  if (error) return fail(error === "access_denied" ? "denied" : "oauth");
  const valid = await verifyTikTokOAuthState(cookie, state);
  if (!valid || !code) return fail("oauth");
  const exchanged = await exchangeTikTokCode(code, tiktokRedirectUri(request));
  if (!exchanged.ok) return fail("token");
  const missing = missingSandboxScopes(exchanged.session.scope);
  const response = NextResponse.redirect(
    tiktokPageUrl(request, missing.length ? { connected: "1", missing: missing.join(",") } : { connected: "1" }),
  );
  response.cookies.set(TIKTOK_STATE_COOKIE, "", clearTikTokCookieOptions(request));
  response.cookies.set(TIKTOK_SESSION_COOKIE, await encryptTikTokPayload(exchanged.session), tiktokSessionCookieOptions(request));
  return response;
}
