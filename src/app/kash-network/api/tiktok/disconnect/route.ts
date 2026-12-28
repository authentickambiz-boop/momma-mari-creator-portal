import { NextResponse } from "next/server";
import {
  clearTikTokCookieOptions,
  readCookie,
  readTikTokSession,
  revokeTikTokSession,
  tiktokPageUrl,
  TIKTOK_SESSION_COOKIE,
  TIKTOK_STATE_COOKIE,
  TIKTOK_UPLOAD_COOKIE,
} from "@/lib/tiktok-sandbox";

async function disconnect(request: Request) {
  const session = await readTikTokSession(readCookie(request.headers.get("cookie"), TIKTOK_SESSION_COOKIE));
  if (session) await revokeTikTokSession(session);
  const wantsJson = request.headers.get("accept")?.includes("application/json");
  const response = wantsJson
    ? NextResponse.json({ ok: true, connected: false })
    : NextResponse.redirect(tiktokPageUrl(request, { disconnected: "1" }));
  response.cookies.set(TIKTOK_SESSION_COOKIE, "", clearTikTokCookieOptions(request));
  response.cookies.set(TIKTOK_UPLOAD_COOKIE, "", clearTikTokCookieOptions(request));
  response.cookies.set(TIKTOK_STATE_COOKIE, "", clearTikTokCookieOptions(request));
  return response;
}

export async function GET(request: Request) {
  return disconnect(request);
}

export async function POST(request: Request) {
  return disconnect(request);
}
