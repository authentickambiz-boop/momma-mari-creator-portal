import { NextResponse } from "next/server";
import { getDb } from "@/db/getDb";
import { currentViewer } from "@/lib/current-user";
import { driveConfigured, openResumableSession, prepareDriveFolder } from "@/lib/drive";
import { findCreatorById, getDealAccessRow, insertDraft, nextDraftVersion } from "@/lib/queries";
import { recordDraftSafety } from "@/lib/safety";
import { creatorFilmingBlocked } from "@/lib/brand-deposits";
import { blockCreatorUpload } from "@/lib/deal-window";
import { loggedRouteError } from "@/lib/http";
import { logPortalError } from "@/lib/portal-error";
import { allowedVideoType, assertCanUpload, chunkSizeBytes, maxUploadBytes, safeFilename } from "@/lib/uploads";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const viewer = await currentViewer();
  if (!viewer) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const { id } = await context.params;
  try {
    const db = await getDb();
    const deal = await getDealAccessRow(db, id);
    if (!deal) return NextResponse.json({ error: "That deal isn't on your list." }, { status: 404 });
    const blocked = await blockCreatorUpload(db, deal.id);
    if (blocked) return NextResponse.json({ error: blocked.error }, { status: blocked.status });
    const fresh = await getDealAccessRow(db, id);
    if (!fresh) return NextResponse.json({ error: "That deal isn't on your list." }, { status: 404 });
    const allowed = assertCanUpload(viewer, fresh);
    if (!allowed.ok) return NextResponse.json({ error: allowed.error }, { status: allowed.status });
    const filming = await creatorFilmingBlocked(db, fresh.id, viewer.role);
    if (filming) return NextResponse.json({ error: filming.error }, { status: filming.status });

    const body = await request.json().catch(() => null) as {
      filename?: string;
      mimeType?: string;
      sizeBytes?: number;
      caption?: string;
      locationTag?: string;
    } | null;
    if (!body || typeof body.filename !== "string" || typeof body.sizeBytes !== "number") {
      return NextResponse.json({ error: "filename and sizeBytes are required." }, { status: 400 });
    }
    const mimeType = typeof body.mimeType === "string" ? body.mimeType : "video/mp4";
    if (!allowedVideoType(mimeType)) return NextResponse.json({ error: "Upload a video file." }, { status: 400 });
    if (body.sizeBytes <= 0 || body.sizeBytes > maxUploadBytes()) {
      return NextResponse.json({ error: "That file is empty or larger than the portal allows." }, { status: 400 });
    }

    const creator = await findCreatorById(db, fresh.creatorId);
    const version = await nextDraftVersion(db, fresh.id);
    const filename = `v${version}-${safeFilename(body.filename)}`;
    const draftId = crypto.randomUUID();
    let mode: "drive" | "demo" = "demo";
    let sessionUrl: string | null = null;
    let folderId: string | null = fresh.driveFolderId;

    if (driveConfigured()) {
      try {
        folderId = await prepareDriveFolder(db, {
          id: fresh.id,
          brand: fresh.brand,
          driveFolderId: fresh.driveFolderId,
          creatorFolderId: creator?.driveFolderId ?? null,
        });
        sessionUrl = await openResumableSession({ folderId, filename, mimeType, sizeBytes: body.sizeBytes });
        mode = "drive";
      } catch (error) {
        logPortalError("draft upload drive", error);
        const message = error instanceof Error ? error.message : "Drive upload failed.";
        return NextResponse.json({ error: message }, { status: 502 });
      }
    }

    await insertDraft(db, {
      id: draftId,
      dealId: fresh.id,
      version,
      filename,
      mimeType,
      sizeBytes: body.sizeBytes,
      uploadSessionUrl: sessionUrl ?? "demo://local",
      driveFolderId: folderId,
      gmailThreadId: fresh.gmailThreadId,
      status: "uploading",
    });
    const safety = await recordDraftSafety(db, {
      draftId,
      dealId: fresh.id,
      filename,
      caption: typeof body.caption === "string" ? body.caption : null,
      locationTag: typeof body.locationTag === "string" ? body.locationTag : null,
    });

    return NextResponse.json({
      draftId,
      version,
      mode,
      chunkBytes: chunkSizeBytes(),
      held: safety.kinds.length > 0,
      safetyKinds: safety.kinds,
    });
  } catch (error) {
    return loggedRouteError("draft upload", error);
  }
}
