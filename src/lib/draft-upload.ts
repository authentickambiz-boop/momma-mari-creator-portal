import { eq } from "drizzle-orm";
import type { PortalDb } from "@/db";
import { draftSafetyFlags } from "@/db/schema";
import { creatorFilmingBlocked } from "./brand-deposits";
import { draftMediaSize, draftPreviewUrl, saveDraftMediaChunk } from "./draft-media";
import { forwardChunk } from "./drive";
import { logPortalError } from "./portal-error";
import { getDealAccessRow, getDraftRow, markDraftProgress, noteDraftUploadError } from "./queries";
import type { Viewer } from "./types";
import { canSeeDeal } from "./authz";
import { assertCanUpload, parseContentRange, validateChunk } from "./uploads";
import { onDraftSubmitted } from "./video-review";

export type DraftChunkResult = { status: number; body: Record<string, unknown> };

async function rememberUploadError(db: PortalDb, draftId: string, message: string) {
  try {
    await noteDraftUploadError(db, draftId, message);
  } catch (error) {
    logPortalError("draft upload error note", error);
  }
}

async function completeBody(
  db: PortalDb,
  draft: { id: string; version: number; filename: string | null; mimeType: string | null; gmailThreadId: string | null },
  dealId: string,
  uploadedAt: string | null,
  mode: "drive" | "demo",
  extra: Record<string, unknown>,
) {
  const flags = await db
    .select({ held: draftSafetyFlags.held })
    .from(draftSafetyFlags)
    .where(eq(draftSafetyFlags.draftId, draft.id));
  return {
    status: "complete",
    confirmation: "Upload complete",
    mode,
    draftId: draft.id,
    version: draft.version,
    filename: draft.filename,
    mimeType: draft.mimeType,
    uploadedAt,
    reviewStatus: "new",
    previewUrl: draftPreviewUrl(dealId, draft.id),
    held: flags.some((flag) => flag.held),
    gmailThreadId: draft.gmailThreadId,
    ...extra,
  };
}

/** The phone gave up (timeout or a dropped connection). Log it and keep the row in "uploading". */
export async function reportDraftUploadStall(
  db: PortalDb,
  viewer: Viewer | null,
  input: { dealId: string; draftId: string; reason: string },
): Promise<DraftChunkResult> {
  if (!viewer) return { status: 401, body: { error: "Sign in required." } };
  const deal = await getDealAccessRow(db, input.dealId);
  if (!deal || !canSeeDeal(viewer, deal)) {
    return { status: 404, body: { error: "That deal isn't on your list." } };
  }
  const draft = await getDraftRow(db, input.draftId);
  if (!draft || draft.dealId !== deal.id) {
    return { status: 404, body: { error: "That upload isn't on this deal." } };
  }
  if (draft.status !== "uploading") {
    return { status: 409, body: { error: "This upload already finished." } };
  }
  const reason = input.reason.replace(/\s+/g, " ").trim().slice(0, 180) || "client stall";
  const ref = logPortalError("draft upload stalled", new Error(reason));
  const message = `The upload didn't finish. Reference ${ref}. Nothing was sent for review. Try the video again.`;
  await rememberUploadError(db, draft.id, message);
  return { status: 500, body: { error: message } };
}

export async function receiveDraftChunk(
  db: PortalDb,
  viewer: Viewer | null,
  input: { dealId: string; draftId: string; rangeHeader: string | null; bytes: Uint8Array },
): Promise<DraftChunkResult> {
  if (!viewer) return { status: 401, body: { error: "Sign in required." } };
  const deal = await getDealAccessRow(db, input.dealId);
  if (!deal) return { status: 404, body: { error: "That deal isn't on your list." } };
  const allowed = assertCanUpload(viewer, deal);
  if (!allowed.ok) return { status: allowed.status, body: { error: allowed.error } };
  const filming = await creatorFilmingBlocked(db, deal.id, viewer.role);
  if (filming) return { status: filming.status, body: { error: filming.error } };
  const draft = await getDraftRow(db, input.draftId);
  if (!draft || draft.dealId !== deal.id) return { status: 404, body: { error: "That upload isn't on this deal." } };
  if (draft.status !== "uploading") return { status: 409, body: { error: "This upload already finished." } };

  const range = parseContentRange(input.rangeHeader);
  if (!range || draft.sizeBytes == null) {
    return { status: 400, body: { error: "Content-Range must look like bytes start-end/total." } };
  }
  const check = validateChunk({
    ...range,
    bytesReceived: draft.bytesReceived,
    sizeBytes: draft.sizeBytes,
    bodyLength: input.bytes.byteLength,
  });
  if (!check.ok) {
    return { status: 409, body: { error: check.error, expectedStart: check.expectedStart } };
  }

  try {
    await saveDraftMediaChunk(draft.id, range.start, input.bytes);
  } catch (error) {
    const ref = logPortalError("draft video save", error);
    const message = `We couldn't save that video. Reference ${ref}. Try the file again. Nothing was sent for review.`;
    await rememberUploadError(db, draft.id, message);
    return { status: 500, body: { error: message } };
  }

  if (check.complete) {
    const size = await draftMediaSize(draft.id);
    if (size !== draft.sizeBytes) {
      const ref = logPortalError("draft video size", new Error(`stored ${size ?? "missing"} of ${draft.sizeBytes} for ${draft.id}`));
      const message = `The saved video looks incomplete. Reference ${ref}. Try the file again. Nothing was sent for review.`;
      await rememberUploadError(db, draft.id, message);
      return { status: 500, body: { error: message } };
    }
  }

  const received = range.end + 1;
  if (draft.uploadSessionUrl && draft.uploadSessionUrl !== "demo://local") {
    try {
      const result = await forwardChunk({
        sessionUrl: draft.uploadSessionUrl,
        bytes: input.bytes,
        start: range.start,
        end: range.end,
        total: range.total,
      });
      if (!result.complete) {
        await markDraftProgress(db, draft.id, { bytesReceived: received });
        return { status: 200, body: { status: "incomplete", bytesReceived: received, mode: "drive" } };
      }
      const saved = await markDraftProgress(db, draft.id, {
        bytesReceived: received,
        status: "new",
        driveFileId: result.fileId,
        driveFileUrl: result.fileUrl,
        mediaStored: true,
      });
      await onDraftSubmitted(db, deal.id, { email: viewer.email });
      return {
        status: 200,
        body: await completeBody(db, draft, deal.id, saved.uploadedAt, "drive", {
          bytesReceived: received,
          driveFileId: result.fileId,
          driveFileUrl: result.fileUrl,
        }),
      };
    } catch (error) {
      const ref = logPortalError("draft drive chunk", error);
      const message = `The upload didn't finish. Reference ${ref}. Nothing was sent for review. Try the video again.`;
      await rememberUploadError(db, draft.id, message);
      return { status: 502, body: { error: message } };
    }
  }

  const saved = await markDraftProgress(db, draft.id, {
    bytesReceived: received,
    status: check.complete ? "new" : "uploading",
    driveFileId: check.complete ? "demo-not-uploaded" : null,
    driveFileUrl: null,
    mediaStored: check.complete ? true : undefined,
  });
  if (!check.complete) {
    return { status: 200, body: { status: "incomplete", mode: "demo", bytesReceived: received, driveFileId: null } };
  }
  await onDraftSubmitted(db, deal.id, { email: viewer.email });
  return {
    status: 200,
    body: await completeBody(db, draft, deal.id, saved.uploadedAt, "demo", {
      bytesReceived: received,
      driveFileId: "demo-not-uploaded",
    }),
  };
}
