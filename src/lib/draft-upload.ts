import { eq } from "drizzle-orm";
import type { PortalDb } from "@/db";
import { draftSafetyFlags } from "@/db/schema";
import { creatorFilmingBlocked } from "./brand-deposits";
import { blockCreatorUpload } from "./deal-window";
import { draftMediaSize, draftPreviewUrl, saveDraftMediaChunk } from "./draft-media";
import { driveConfigured, forwardChunk, openResumableSession, prepareDriveFolder } from "./drive";
import {
  logPortalError,
  recordPortalError,
  uploadFinishFailureMessage,
  uploadStartFailureMessage,
} from "./portal-error";
import {
  findCreatorById,
  getDealAccessRow,
  getDraftRow,
  insertDraft,
  markDraftProgress,
  nextDraftVersion,
  noteDraftUploadError,
  setDraftDriveSession,
} from "./queries";
import { recordDraftSafety } from "./safety";
import type { Viewer } from "./types";
import { canSeeDeal } from "./authz";
import { allowedVideoType, assertCanUpload, chunkSizeBytes, maxUploadBytes, parseContentRange, safeFilename, validateChunk } from "./uploads";
import { notifyDraftUploaded } from "./upload-webhook";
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

export type StartDraftInput = {
  filename?: string;
  mimeType?: string;
  sizeBytes?: number;
  caption?: string;
  locationTag?: string;
};

/** Open a draft row, then a Drive session when Drive is configured. */
export async function startDraftUpload(
  db: PortalDb,
  viewer: Viewer | null,
  dealId: string,
  body: StartDraftInput | null,
): Promise<DraftChunkResult> {
  if (!viewer) return { status: 401, body: { error: "Sign in required." } };
  let draftId: string | null = null;
  try {
    const deal = await getDealAccessRow(db, dealId);
    if (!deal) return { status: 404, body: { error: "That deal isn't on your list." } };
    const blocked = await blockCreatorUpload(db, deal.id);
    if (blocked) return { status: blocked.status, body: { error: blocked.error } };
    const fresh = await getDealAccessRow(db, dealId);
    if (!fresh) return { status: 404, body: { error: "That deal isn't on your list." } };
    const allowed = assertCanUpload(viewer, fresh);
    if (!allowed.ok) return { status: allowed.status, body: { error: allowed.error } };
    const filming = await creatorFilmingBlocked(db, fresh.id, viewer.role);
    if (filming) return { status: filming.status, body: { error: filming.error } };

    if (!body || typeof body.filename !== "string" || typeof body.sizeBytes !== "number") {
      return { status: 400, body: { error: "filename and sizeBytes are required." } };
    }
    const mimeType = typeof body.mimeType === "string" ? body.mimeType : "video/mp4";
    if (!allowedVideoType(mimeType)) return { status: 400, body: { error: "Upload a video file." } };
    if (body.sizeBytes <= 0 || body.sizeBytes > maxUploadBytes()) {
      return { status: 400, body: { error: "That file is empty or larger than the portal allows." } };
    }

    const creator = await findCreatorById(db, deal.creatorId);
    const version = await nextDraftVersion(db, deal.id);
    const filename = `v${version}-${safeFilename(body.filename)}`;
    draftId = crypto.randomUUID();
    let mode: "drive" | "demo" = "demo";
    let folderId: string | null = deal.driveFolderId;

    await insertDraft(db, {
      id: draftId,
      dealId: deal.id,
      version,
      filename,
      mimeType,
      sizeBytes: body.sizeBytes,
      uploadSessionUrl: "demo://local",
      driveFolderId: folderId,
      gmailThreadId: deal.gmailThreadId,
      status: "uploading",
    });

    if (driveConfigured()) {
      folderId = await prepareDriveFolder(db, {
        id: deal.id,
        brand: deal.brand,
        driveFolderId: deal.driveFolderId,
        creatorFolderId: creator?.driveFolderId ?? null,
      });
      const sessionUrl = await openResumableSession({ folderId, filename, mimeType, sizeBytes: body.sizeBytes });
      await setDraftDriveSession(db, draftId, { uploadSessionUrl: sessionUrl, driveFolderId: folderId });
      mode = "drive";
    }

    const safety = await recordDraftSafety(db, {
      draftId,
      dealId: deal.id,
      filename,
      caption: typeof body.caption === "string" ? body.caption : null,
      locationTag: typeof body.locationTag === "string" ? body.locationTag : null,
    });

    return {
      status: 200,
      body: {
        draftId,
        version,
        filename,
        mode,
        chunkBytes: chunkSizeBytes(),
        held: safety.kinds.length > 0,
        safetyKinds: safety.kinds,
      },
    };
  } catch (error) {
    const recorded = await recordPortalError(db, {
      route: `POST /api/deals/${dealId}/uploads`,
      label: "draft upload",
      error,
    });
    const driveFailure = /Drive|invalid_grant|unauthorized_client|invalid_client|credential|folder/i.test(
      error instanceof Error ? error.message : String(error ?? ""),
    );
    const message = uploadStartFailureMessage(recorded.cause, recorded.ref);
    if (draftId) await rememberUploadError(db, draftId, message);
    return { status: driveFailure ? 502 : 500, body: { error: message, cause: recorded.cause, ref: recorded.ref } };
  }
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
  const recorded = await recordPortalError(db, {
    route: `POST /api/deals/${input.dealId}/uploads/${input.draftId}`,
    label: "draft upload stalled",
    error: new Error(reason),
  });
  const message = uploadFinishFailureMessage("The phone stopped sending the video.", recorded.ref);
  await rememberUploadError(db, draft.id, message);
  return { status: 500, body: { error: message, cause: recorded.cause, ref: recorded.ref } };
}

export async function receiveDraftChunk(
  db: PortalDb,
  viewer: Viewer | null,
  input: { dealId: string; draftId: string; rangeHeader: string | null; bytes: Uint8Array },
): Promise<DraftChunkResult> {
  if (!viewer) return { status: 401, body: { error: "Sign in required." } };
  const deal = await getDealAccessRow(db, input.dealId);
  if (!deal) return { status: 404, body: { error: "That deal isn't on your list." } };
  const blocked = await blockCreatorUpload(db, deal.id);
  if (blocked) return { status: blocked.status, body: { error: blocked.error } };
  const fresh = await getDealAccessRow(db, input.dealId);
  if (!fresh) return { status: 404, body: { error: "That deal isn't on your list." } };
  const allowed = assertCanUpload(viewer, fresh);
  if (!allowed.ok) return { status: allowed.status, body: { error: allowed.error } };
  const filming = await creatorFilmingBlocked(db, fresh.id, viewer.role);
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

  const driveSession = Boolean(draft.uploadSessionUrl && draft.uploadSessionUrl !== "demo://local");
  let stored = false;
  try {
    stored = await saveDraftMediaChunk(draft.id, range.start, input.bytes);
  } catch (error) {
    const recorded = await recordPortalError(db, {
      route: `PUT /api/deals/${input.dealId}/uploads/${input.draftId}`,
      label: "draft video save",
      error,
    });
    const message = `We couldn't save that video. ${recorded.cause} Reference ${recorded.ref}. Try the file again. Nothing was sent for review.`;
    await rememberUploadError(db, draft.id, message);
    return { status: 500, body: { error: message, cause: recorded.cause, ref: recorded.ref } };
  }

  if (!stored && !driveSession) {
    const recorded = await recordPortalError(db, {
      route: `PUT /api/deals/${input.dealId}/uploads/${input.draftId}`,
      label: "draft video save",
      error: new Error("No writable draft storage is available on this server."),
    });
    const message = `We couldn't save that video. ${recorded.cause} Reference ${recorded.ref}. Try the file again. Nothing was sent for review.`;
    await rememberUploadError(db, draft.id, message);
    return { status: 500, body: { error: message, cause: recorded.cause, ref: recorded.ref } };
  }

  if (check.complete && stored) {
    const size = await draftMediaSize(draft.id);
    if (size !== draft.sizeBytes) {
      const recorded = await recordPortalError(db, {
        route: `PUT /api/deals/${input.dealId}/uploads/${input.draftId}`,
        label: "draft video size",
        error: new Error(`stored ${size ?? "missing"} of ${draft.sizeBytes} for ${draft.id}`),
      });
      const message = `The saved video looks incomplete. Reference ${recorded.ref}. Try the file again. Nothing was sent for review.`;
      await rememberUploadError(db, draft.id, message);
      return { status: 500, body: { error: message, cause: recorded.cause, ref: recorded.ref } };
    }
  }

  const received = range.end + 1;
  if (driveSession && draft.uploadSessionUrl) {
    let finished: {
      uploadedAt: string | null;
      driveFileId: string | null;
      driveFileUrl: string | null;
    } | null = null;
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
      finished = {
        uploadedAt: saved.uploadedAt,
        driveFileId: result.fileId,
        driveFileUrl: result.fileUrl,
      };
    } catch (error) {
      const recorded = await recordPortalError(db, {
        route: `PUT /api/deals/${input.dealId}/uploads/${input.draftId}`,
        label: "draft drive chunk",
        error,
      });
      const message = uploadFinishFailureMessage(recorded.cause, recorded.ref);
      await rememberUploadError(db, draft.id, message);
      return { status: 502, body: { error: message, cause: recorded.cause, ref: recorded.ref } };
    }
    if (!finished) {
      return { status: 500, body: { error: "The upload didn't finish." } };
    }
    const body = await completeBody(db, draft, deal.id, finished.uploadedAt, "drive", {
      bytesReceived: received,
      driveFileId: finished.driveFileId,
      driveFileUrl: finished.driveFileUrl,
    });
    await notifyDraftUploaded(db, {
      draftId: draft.id,
      dealId: deal.id,
      brand: deal.brand,
      creatorId: deal.creatorId,
      version: draft.version,
      filename: draft.filename,
      mimeType: draft.mimeType,
      sizeBytes: draft.sizeBytes,
      driveFileId: finished.driveFileId,
      driveFileUrl: finished.driveFileUrl,
      uploadedAt: finished.uploadedAt,
      fallbackEmail: viewer.email,
    });
    return { status: 200, body };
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
  const body = await completeBody(db, draft, deal.id, saved.uploadedAt, "demo", {
    bytesReceived: received,
    driveFileId: "demo-not-uploaded",
  });
  await notifyDraftUploaded(db, {
    draftId: draft.id,
    dealId: deal.id,
    brand: deal.brand,
    creatorId: deal.creatorId,
    version: draft.version,
    filename: draft.filename,
    mimeType: draft.mimeType,
    sizeBytes: draft.sizeBytes,
    driveFileId: "demo-not-uploaded",
    driveFileUrl: null,
    uploadedAt: saved.uploadedAt,
    fallbackEmail: viewer.email,
  });
  return { status: 200, body };
}
