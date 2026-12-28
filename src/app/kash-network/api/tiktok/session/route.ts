import { NextResponse } from "next/server";
import {
  encryptTikTokPayload,
  loadKashTikTokView,
  readCookie,
  tiktokSessionCookieOptions,
  TIKTOK_SESSION_COOKIE,
} from "@/lib/tiktok-sandbox";

export async function GET(request: Request) {
  const view = await loadKashTikTokView(readCookie(request.headers.get("cookie"), TIKTOK_SESSION_COOKIE));
  const { session, ...body } = view;
  const response = NextResponse.json(body);
  if (session) {
    response.cookies.set(TIKTOK_SESSION_COOKIE, await encryptTikTokPayload(session), tiktokSessionCookieOptions(request));
  }
  return response;
}
