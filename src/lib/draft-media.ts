import { createReadStream } from "node:fs";
import { mkdir, open, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import type { PortalDb } from "@/db";
import { canSeeDeal } from "./authz";
import { logPortalError } from "./portal-error";
import { getDealAccessRow, getDraftRow } from "./queries";
import type { Viewer } from "./types";

const DRAFT_ID = /^[A-Za-z0-9_-]{1,80}$/;

export function draftMediaDir() {
  return process.env.DRAFT_MEDIA_DIR || path.join(process.cwd(), "data", "draft-media");
}

export function draftPreviewUrl(dealId: string, draftId: string) {
  return `/api/deals/${dealId}/drafts/${draftId}/media`;
}

function mediaFile(draftId: string) {
  if (!DRAFT_ID.test(draftId)) throw new Error("Unsafe draft id.");
  const root = path.resolve(draftMediaDir());
  const file = path.resolve(root, `${draftId}.bin`);
  if (file !== path.join(root, `${draftId}.bin`)) throw new Error("Unsafe draft path.");
  return file;
}

type MediaWriter = (draftId: string, offset: number, bytes: Uint8Array) => Promise<void>;

let writerOverride: MediaWriter | null = null;

/** Tests inject a writer that fails so a save error is logged instead of swallowed. */
export function setDraftMediaWriterForTests(writer: MediaWriter | null) {
  writerOverride = writer;
}

export async function writeDraftMediaAt(draftId: string, offset: number, bytes: Uint8Array) {
  const file = mediaFile(draftId);
  await mkdir(path.dirname(file), { recursive: true });
  let handle: Awaited<ReturnType<typeof open>>;
  try {
    handle = await open(file, "r+");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ENOENT") throw error;
    handle = await open(file, "w+");
  }
  try {
    await handle.write(Buffer.from(bytes), 0, bytes.byteLength, offset);
  } finally {
    await handle.close();
  }
}

export async function saveDraftMediaChunk(draftId: string, offset: number, bytes: Uint8Array) {
  if (writerOverride) {
    await writerOverride(draftId, offset, bytes);
    return;
  }
  await writeDraftMediaAt(draftId, offset, bytes);
}

export async function draftMediaSize(draftId: string): Promise<number | null> {
  try {
    const info = await stat(mediaFile(draftId));
    return info.size;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return null;
    throw error;
  }
}

export function streamDraftMedia(draftId: string, start: number, endInclusive: number) {
  const nodeStream = createReadStream(mediaFile(draftId), { start, end: endInclusive });
  return Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>;
}

export type ByteRange =
  | { kind: "full" }
  | { kind: "partial"; start: number; end: number }
  | { kind: "unsatisfiable" };

/** HTTP Range for video. Supports `bytes=start-end`, `bytes=start-`, and `bytes=-suffix`. */
export function resolveByteRange(header: string | null, size: number): ByteRange {
  if (!header || !header.trim()) return { kind: "full" };
  const trimmed = header.trim();
  if (!trimmed.toLowerCase().startsWith("bytes=")) return { kind: "unsatisfiable" };
  const spec = trimmed.slice(trimmed.indexOf("=") + 1).split(",")[0]?.trim() ?? "";
  const match = /^(\d*)-(\d*)$/.exec(spec);
  if (!match || size <= 0) return { kind: "unsatisfiable" };
  const startRaw = match[1] ?? "";
  const endRaw = match[2] ?? "";
  if (startRaw === "" && endRaw === "") return { kind: "unsatisfiable" };
  if (startRaw === "") {
    const suffix = Number(endRaw);
    if (!Number.isFinite(suffix) || suffix <= 0) return { kind: "unsatisfiable" };
    const length = Math.min(suffix, size);
    return { kind: "partial", start: size - length, end: size - 1 };
  }
  const start = Number(startRaw);
  if (!Number.isFinite(start) || start < 0 || start >= size) return { kind: "unsatisfiable" };
  const end = endRaw === "" ? size - 1 : Math.min(Number(endRaw), size - 1);
  if (!Number.isFinite(end) || end < start) return { kind: "unsatisfiable" };
  return { kind: "partial", start, end };
}

export type DraftStreamResult =
  | { ok: false; status: number; error: string; headers?: Record<string, string> }
  | { ok: true; status: 200 | 206; headers: Record<string, string>; body: ReadableStream<Uint8Array> };

function videoType(mimeType: string | null) {
  if (mimeType && mimeType.toLowerCase().startsWith("video/")) return mimeType;
  return "video/mp4";
}

function inlineName(filename: string | null) {
  const cleaned = (filename || "draft.mp4").replace(/["\r\n\\]/g, "").slice(0, 120).trim();
  return cleaned || "draft.mp4";
}

export async function streamDealDraft(
  db: PortalDb,
  viewer: Viewer | null,
  input: { dealId: string; draftId: string; range: string | null },
): Promise<DraftStreamResult> {
  if (!viewer) return { ok: false, status: 401, error: "Sign in required." };
  const deal = await getDealAccessRow(db, input.dealId);
  if (!deal || !canSeeDeal(viewer, deal)) {
    return { ok: false, status: 404, error: "That deal isn't on your list." };
  }
  const draft = await getDraftRow(db, input.draftId);
  if (!draft || draft.dealId !== deal.id) {
    return { ok: false, status: 404, error: "That video isn't on this deal." };
  }
  if (draft.status === "uploading" || !draft.mediaStored) {
    return { ok: false, status: 404, error: "That video isn't ready to play." };
  }
  try {
    const size = await draftMediaSize(draft.id);
    if (size == null || size <= 0) {
      const ref = logPortalError("draft video stream", new Error(`missing bytes for ${draft.id}`));
      return { ok: false, status: 500, error: `This video didn't load. Reference ${ref}.` };
    }
    const slice = resolveByteRange(input.range, size);
    if (slice.kind === "unsatisfiable") {
      return {
        ok: false,
        status: 416,
        error: "That byte range is outside the video.",
        headers: { "Content-Range": `bytes */${size}`, "Accept-Ranges": "bytes" },
      };
    }
    const start = slice.kind === "full" ? 0 : slice.start;
    const end = slice.kind === "full" ? size - 1 : slice.end;
    const headers: Record<string, string> = {
      "Content-Type": videoType(draft.mimeType),
      "Content-Length": String(end - start + 1),
      "Accept-Ranges": "bytes",
      "Content-Disposition": `inline; filename="${inlineName(draft.filename)}"`,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    };
    if (slice.kind === "partial") headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
    return {
      ok: true,
      status: slice.kind === "partial" ? 206 : 200,
      headers,
      body: streamDraftMedia(draft.id, start, end),
    };
  } catch (error) {
    const ref = logPortalError("draft video stream", error);
    return { ok: false, status: 500, error: `This video didn't load. Reference ${ref}.` };
  }
}

export function buildDraftMediaResponse(result: DraftStreamResult): Response {
  if (!result.ok) {
    return Response.json(
      { error: result.error },
      { status: result.status, headers: { "Cache-Control": "private, no-store", ...(result.headers ?? {}) } },
    );
  }
  return new Response(result.body, { status: result.status, headers: result.headers });
}
