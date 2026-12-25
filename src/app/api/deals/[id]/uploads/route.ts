import { NextResponse } from "next/server";
import { getDb } from "@/db/getDb";
import { currentViewer } from "@/lib/current-user";
import { startDraftUpload } from "@/lib/draft-upload";
import { logPortalError, recordPortalError, uploadStartFailureMessage } from "@/lib/portal-error";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const viewer = await currentViewer();
  if (!viewer) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const { id } = await context.params;
  let db: Awaited<ReturnType<typeof getDb>> | null = null;
  try {
    db = await getDb();
    const body = await request.json().catch(() => null) as {
      filename?: string;
      mimeType?: string;
      sizeBytes?: number;
      caption?: string;
      locationTag?: string;
    } | null;
    const result = await startDraftUpload(db, viewer, id, body);
    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    const recorded = db
      ? await recordPortalError(db, { route: `POST /api/deals/${id}/uploads`, label: "draft upload", error })
      : { ref: logPortalError("draft upload", error), cause: "The portal hit an unexpected error." };
    const message = uploadStartFailureMessage(recorded.cause, recorded.ref);
    return NextResponse.json({ error: message, cause: recorded.cause, ref: recorded.ref }, { status: 500 });
  }
}
