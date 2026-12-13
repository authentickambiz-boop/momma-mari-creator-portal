import { NextResponse } from "next/server";
import { getDb } from "@/db/getDb";
import { currentViewer } from "@/lib/current-user";
import { receiveDraftChunk, reportDraftUploadStall } from "@/lib/draft-upload";
import { logPortalError } from "@/lib/portal-error";
import { noteDraftUploadError } from "@/lib/queries";

export async function PUT(request: Request, context: { params: Promise<{ id: string; draftId: string }> }) {
  const viewer = await currentViewer();
  if (!viewer) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const { id, draftId } = await context.params;
  try {
    const db = await getDb();
    const bytes = new Uint8Array(await request.arrayBuffer());
    const result = await receiveDraftChunk(db, viewer, {
      dealId: id,
      draftId,
      rangeHeader: request.headers.get("content-range"),
      bytes,
    });
    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    const ref = logPortalError("draft upload chunk", error);
    const message = `The upload didn't finish. Reference ${ref}. Nothing was sent for review. Try the video again.`;
    try {
      const db = await getDb();
      await noteDraftUploadError(db, draftId, message);
    } catch (noteError) {
      logPortalError("draft upload error note", noteError);
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request, context: { params: Promise<{ id: string; draftId: string }> }) {
  const viewer = await currentViewer();
  if (!viewer) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const { id, draftId } = await context.params;
  try {
    const body = await request.json().catch(() => null) as { reason?: string } | null;
    const db = await getDb();
    const result = await reportDraftUploadStall(db, viewer, {
      dealId: id,
      draftId,
      reason: typeof body?.reason === "string" ? body.reason : "client stall",
    });
    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    const ref = logPortalError("draft upload stalled", error);
    const message = `The upload didn't finish. Reference ${ref}. Nothing was sent for review. Try the video again.`;
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
