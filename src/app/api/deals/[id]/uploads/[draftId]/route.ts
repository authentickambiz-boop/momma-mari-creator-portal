import { NextResponse } from "next/server";
import { getDb } from "@/db/getDb";
import { currentViewer } from "@/lib/current-user";
import { receiveDraftChunk, reportDraftUploadStall } from "@/lib/draft-upload";
import { logPortalError, recordPortalError, uploadFinishFailureMessage } from "@/lib/portal-error";
import { noteDraftUploadError } from "@/lib/queries";

export async function PUT(request: Request, context: { params: Promise<{ id: string; draftId: string }> }) {
  const viewer = await currentViewer();
  if (!viewer) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const { id, draftId } = await context.params;
  let db: Awaited<ReturnType<typeof getDb>> | null = null;
  try {
    db = await getDb();
    const bytes = new Uint8Array(await request.arrayBuffer());
    const result = await receiveDraftChunk(db, viewer, {
      dealId: id,
      draftId,
      rangeHeader: request.headers.get("content-range"),
      bytes,
    });
    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    const recorded = db
      ? await recordPortalError(db, {
        route: `PUT /api/deals/${id}/uploads/${draftId}`,
        label: "draft upload chunk",
        error,
      })
      : { ref: logPortalError("draft upload chunk", error), cause: "The portal hit an unexpected error." };
    const message = uploadFinishFailureMessage(recorded.cause, recorded.ref);
    try {
      const database = db ?? await getDb();
      await noteDraftUploadError(database, draftId, message);
    } catch (noteError) {
      logPortalError("draft upload error note", noteError);
    }
    return NextResponse.json({ error: message, cause: recorded.cause, ref: recorded.ref }, { status: 500 });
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
    const message = uploadFinishFailureMessage("The portal hit an unexpected error.", ref);
    return NextResponse.json({ error: message, ref }, { status: 500 });
  }
}
