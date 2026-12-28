import { NextResponse } from "next/server";
import {
  decryptTikTokPayload,
  fetchTikTokPublishStatus,
  readCookie,
  readTikTokSession,
  TIKTOK_SESSION_COOKIE,
  TIKTOK_UPLOAD_COOKIE,
  type TikTokUploadSession,
} from "@/lib/tiktok-sandbox";

export async function GET(request: Request) {
  const session = await readTikTokSession(readCookie(request.headers.get("cookie"), TIKTOK_SESSION_COOKIE));
  if (!session) return NextResponse.json({ error: "Connect TikTok before checking upload status." }, { status: 401 });
  const url = new URL(request.url);
  const upload = await decryptTikTokPayload<TikTokUploadSession>(readCookie(request.headers.get("cookie"), TIKTOK_UPLOAD_COOKIE));
  const publishId = url.searchParams.get("publish_id") || upload?.publishId;
  if (!publishId) return NextResponse.json({ error: "No draft upload is in progress." }, { status: 400 });
  const status = await fetchTikTokPublishStatus(session.accessToken, publishId);
  if (!status.ok) return NextResponse.json({ error: status.error, code: status.code }, { status: status.status >= 400 ? status.status : 502 });
  return NextResponse.json({
    publishId,
    status: status.status,
    failReason: status.failReason,
    uploadedBytes: status.uploadedBytes,
  });
}
