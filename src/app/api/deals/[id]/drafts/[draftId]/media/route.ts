import { getDb } from "@/db/getDb";
import { currentViewer } from "@/lib/current-user";
import { buildDraftMediaResponse, streamDealDraft } from "@/lib/draft-media";
import { logPortalError, recordPortalError } from "@/lib/portal-error";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string; draftId: string }> }) {
  let db: Awaited<ReturnType<typeof getDb>> | null = null;
  try {
    const viewer = await currentViewer();
    db = await getDb();
    const { id, draftId } = await context.params;
    const result = await streamDealDraft(db, viewer, {
      dealId: id,
      draftId,
      range: request.headers.get("range"),
    });
    return buildDraftMediaResponse(result);
  } catch (error) {
    const recorded = db
      ? await recordPortalError(db, {
        route: "GET /api/deals/[id]/drafts/[draftId]/media",
        label: "draft video stream",
        error,
      })
      : { ref: logPortalError("draft video stream", error) };
    return Response.json(
      { error: `This video didn't load. Reference ${recorded.ref}.` },
      { status: 500, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
