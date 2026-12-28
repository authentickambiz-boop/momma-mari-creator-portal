import { NextResponse } from "next/server";
import {
  allowedTikTokDemoVideo,
  encryptTikTokPayload,
  grantedSandboxScopes,
  initTikTokInboxUpload,
  readCookie,
  readTikTokSession,
  tiktokChunkPlan,
  tiktokUploadCookieOptions,
  tiktokUploadMime,
  TIKTOK_SESSION_COOKIE,
  TIKTOK_UPLOAD_COOKIE,
  type TikTokUploadSession,
} from "@/lib/tiktok-sandbox";

export async function POST(request: Request) {
  const session = await readTikTokSession(readCookie(request.headers.get("cookie"), TIKTOK_SESSION_COOKIE));
  if (!session) return NextResponse.json({ error: "Connect TikTok before uploading a draft." }, { status: 401 });
  if (!grantedSandboxScopes(session.scope).includes("video.upload")) {
    return NextResponse.json({ error: "video.upload was not granted. Reconnect TikTok and accept the upload permission." }, { status: 403 });
  }
  const body = await request.json().catch(() => null) as { filename?: string; mimeType?: string; sizeBytes?: number } | null;
  const filename = body?.filename?.trim() || "draft.mp4";
  const mimeType = tiktokUploadMime(filename, body?.mimeType ?? "");
  const sizeBytes = Number(body?.sizeBytes);
  const choiceError = allowedTikTokDemoVideo({ name: filename, type: mimeType, size: sizeBytes });
  if (choiceError) return NextResponse.json({ error: choiceError }, { status: 400 });
  const started = await initTikTokInboxUpload(session.accessToken, sizeBytes);
  if (!started.ok) return NextResponse.json({ error: started.error, code: started.code }, { status: started.status >= 400 ? started.status : 502 });
  const plan = tiktokChunkPlan(sizeBytes);
  const upload: TikTokUploadSession = {
    publishId: started.publishId,
    uploadUrl: started.uploadUrl,
    mimeType,
    sizeBytes,
    chunkSize: plan.chunkSize,
    totalChunkCount: plan.totalChunkCount,
    nextChunkIndex: 0,
  };
  const response = NextResponse.json({
    publishId: started.publishId,
    chunkSize: plan.chunkSize,
    totalChunkCount: plan.totalChunkCount,
    sizeBytes,
  });
  response.cookies.set(TIKTOK_UPLOAD_COOKIE, await encryptTikTokPayload(upload), tiktokUploadCookieOptions(request));
  return response;
}
