import { NextResponse } from "next/server";
import {
  decryptTikTokPayload,
  encryptTikTokPayload,
  putTikTokUploadChunk,
  readCookie,
  readTikTokSession,
  tiktokChunkRange,
  tiktokUploadCookieOptions,
  TIKTOK_SESSION_COOKIE,
  TIKTOK_UPLOAD_COOKIE,
  type TikTokUploadSession,
} from "@/lib/tiktok-sandbox";
import { parseContentRange } from "@/lib/uploads";

export async function PUT(request: Request) {
  const session = await readTikTokSession(readCookie(request.headers.get("cookie"), TIKTOK_SESSION_COOKIE));
  if (!session) return NextResponse.json({ error: "Connect TikTok before uploading a draft." }, { status: 401 });
  const upload = await decryptTikTokPayload<TikTokUploadSession>(readCookie(request.headers.get("cookie"), TIKTOK_UPLOAD_COOKIE));
  if (!upload?.uploadUrl || !upload.publishId) {
    return NextResponse.json({ error: "Start the draft upload again." }, { status: 409 });
  }
  const range = parseContentRange(request.headers.get("content-range"));
  if (!range) return NextResponse.json({ error: "Content-Range must look like bytes start-end/total." }, { status: 400 });
  const expected = tiktokChunkRange(
    { chunkSize: upload.chunkSize, totalChunkCount: upload.totalChunkCount },
    upload.sizeBytes,
    upload.nextChunkIndex,
  );
  if (range.total !== upload.sizeBytes || range.start !== expected.start || range.end !== expected.end) {
    return NextResponse.json({
      error: "This chunk is out of order. Send the next TikTok byte range.",
      expectedStart: expected.start,
      expectedEnd: expected.end,
    }, { status: 409 });
  }
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength !== expected.length) {
    return NextResponse.json({ error: "Chunk length does not match Content-Range." }, { status: 400 });
  }
  const forwarded = await putTikTokUploadChunk({
    uploadUrl: upload.uploadUrl,
    mimeType: upload.mimeType,
    bytes,
    start: range.start,
    end: range.end,
    total: range.total,
  });
  if (!forwarded.ok) {
    return NextResponse.json({ error: forwarded.error }, { status: forwarded.status >= 400 ? forwarded.status : 502 });
  }
  const next: TikTokUploadSession = { ...upload, nextChunkIndex: upload.nextChunkIndex + 1 };
  const complete = next.nextChunkIndex >= upload.totalChunkCount || forwarded.complete;
  const response = NextResponse.json({
    publishId: upload.publishId,
    receivedBytes: range.end + 1,
    nextChunkIndex: next.nextChunkIndex,
    complete,
    tiktokStatus: forwarded.status,
  });
  response.cookies.set(TIKTOK_UPLOAD_COOKIE, await encryptTikTokPayload(next), tiktokUploadCookieOptions(request));
  return response;
}
