import type { PortalDb } from "@/db";
import { getDraftMediaBucket } from "@/db";
import { canSeeDeal } from "./authz";
import { driveFileReady, openDriveMedia } from "./drive";
import { logPortalError } from "./portal-error";
import { getDealAccessRow, getDraftRow } from "./queries";
import type { Viewer } from "./types";

const DRAFT_ID = /^[A-Za-z0-9_-]{1,80}$/;

export function draftMediaDir() {
  return process.env.DRAFT_MEDIA_DIR || "data/draft-media";
}

function defaultMediaRoot(path: typeof import("node:path")) {
  return process.env.DRAFT_MEDIA_DIR || path.join(process.cwd(), "data", "draft-media");
}

export function draftPreviewUrl(dealId: string, draftId: string) {
  return `/api/deals/${dealId}/drafts/${draftId}/media`;
}

export function onCloudflareWorkers() {
  if (runtimeOverride) return runtimeOverride === "workers";
  return typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";
}

type MediaWriter = (draftId: string, offset: number, bytes: Uint8Array) => Promise<void>;

export type DraftObjectStore = {
  put(key: string, bytes: Uint8Array): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
  list(prefix: string): Promise<string[]>;
};

let writerOverride: MediaWriter | null = null;
let storeOverride: DraftObjectStore | null | undefined;
let runtimeOverride: "node" | "workers" | null = null;

/** Tests inject a writer that fails so a save error is logged instead of swallowed. */
export function setDraftMediaWriterForTests(writer: MediaWriter | null) {
  writerOverride = writer;
}

export function setDraftMediaStoreForTests(store: DraftObjectStore | null | undefined) {
  storeOverride = store;
}

export function setDraftMediaRuntimeForTests(runtime: "node" | "workers" | null) {
  runtimeOverride = runtime;
}

function assertDraftId(draftId: string) {
  if (!DRAFT_ID.test(draftId)) throw new Error("Unsafe draft id.");
}

function partKey(draftId: string, offset: number) {
  return `draft-media/${draftId}/${String(offset).padStart(16, "0")}`;
}

function partPrefix(draftId: string) {
  return `draft-media/${draftId}/`;
}

function partOffset(key: string) {
  const tail = key.split("/").pop() ?? "";
  const offset = Number(tail);
  return Number.isFinite(offset) ? offset : -1;
}

async function localPath() {
  const path = await import("node:path");
  const root = path.resolve(/* turbopackIgnore: true */ defaultMediaRoot(path));
  return { path, root };
}

async function mediaFile(draftId: string) {
  assertDraftId(draftId);
  const { path, root } = await localPath();
  const file = path.resolve(root, `${draftId}.bin`);
  if (file !== path.join(root, `${draftId}.bin`)) throw new Error("Unsafe draft path.");
  return file;
}

function r2Store(bucket: {
  put(key: string, value: Uint8Array): Promise<unknown>;
  get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>;
  list(options?: { prefix?: string }): Promise<{ objects: { key: string }[] }>;
}): DraftObjectStore {
  return {
    async put(key, bytes) {
      await bucket.put(key, bytes);
    },
    async get(key) {
      const object = await bucket.get(key);
      if (!object) return null;
      return new Uint8Array(await object.arrayBuffer());
    },
    async list(prefix) {
      const listed = await bucket.list({ prefix });
      return listed.objects.map((object) => object.key);
    },
  };
}

async function objectStore(): Promise<DraftObjectStore | null> {
  if (storeOverride !== undefined) return storeOverride;
  try {
    const bucket = await getDraftMediaBucket();
    return bucket ? r2Store(bucket) : null;
  } catch {
    return null;
  }
}

export async function writeDraftMediaAt(draftId: string, offset: number, bytes: Uint8Array) {
  const file = await mediaFile(draftId);
  const { mkdir, open } = await import("node:fs/promises");
  const { path } = await localPath();
  await mkdir(path.dirname(file), { recursive: true });
  let handle: Awaited<ReturnType<typeof open>>;
  try {
    handle = await open(/* turbopackIgnore: true */ file, "r+");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ENOENT") throw error;
    handle = await open(/* turbopackIgnore: true */ file, "w+");
  }
  try {
    await handle.write(bytes, 0, bytes.byteLength, offset);
  } finally {
    await handle.close();
  }
}

async function writeObjectChunk(store: DraftObjectStore, draftId: string, offset: number, bytes: Uint8Array) {
  assertDraftId(draftId);
  await store.put(partKey(draftId, offset), bytes);
}

async function objectMediaSize(store: DraftObjectStore, draftId: string) {
  const keys = (await store.list(partPrefix(draftId))).filter((key) => partOffset(key) >= 0);
  if (keys.length === 0) return null;
  let size = 0;
  for (const key of keys) {
    const bytes = await store.get(key);
    if (!bytes) continue;
    size = Math.max(size, partOffset(key) + bytes.byteLength);
  }
  return size > 0 ? size : null;
}

function bytesStream(bytes: Uint8Array) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

async function streamObjectMedia(store: DraftObjectStore, draftId: string, start: number, endInclusive: number) {
  const keys = (await store.list(partPrefix(draftId)))
    .map((key) => ({ key, offset: partOffset(key) }))
    .filter((part) => part.offset >= 0)
    .sort((a, b) => a.offset - b.offset);
  const pieces: Uint8Array[] = [];
  for (const part of keys) {
    const bytes = await store.get(part.key);
    if (!bytes) continue;
    const partStart = part.offset;
    const partEnd = part.offset + bytes.byteLength - 1;
    if (partEnd < start || partStart > endInclusive) continue;
    const sliceStart = Math.max(0, start - partStart);
    const sliceEnd = Math.min(bytes.byteLength, endInclusive - partStart + 1);
    pieces.push(bytes.subarray(sliceStart, sliceEnd));
  }
  const total = pieces.reduce((sum, piece) => sum + piece.byteLength, 0);
  const joined = new Uint8Array(total);
  let cursor = 0;
  for (const piece of pieces) {
    joined.set(piece, cursor);
    cursor += piece.byteLength;
  }
  return bytesStream(joined);
}

/**
 * Save a chunk for preview. Returns true when the bytes were stored locally or in R2.
 * On Cloudflare Workers a missing disk is not an error: Drive or R2 holds the file.
 */
export async function saveDraftMediaChunk(draftId: string, offset: number, bytes: Uint8Array) {
  if (writerOverride) {
    await writerOverride(draftId, offset, bytes);
    return true;
  }
  const store = await objectStore();
  if (store) {
    await writeObjectChunk(store, draftId, offset, bytes);
    return true;
  }
  if (onCloudflareWorkers()) return false;
  await writeDraftMediaAt(draftId, offset, bytes);
  return true;
}

export async function draftMediaSize(draftId: string): Promise<number | null> {
  const store = await objectStore();
  if (store) return objectMediaSize(store, draftId);
  if (onCloudflareWorkers()) return null;
  try {
    const { stat } = await import("node:fs/promises");
    const info = await stat(/* turbopackIgnore: true */ await mediaFile(draftId));
    return info.size;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return null;
    throw error;
  }
}

export async function streamDraftMedia(draftId: string, start: number, endInclusive: number) {
  const store = await objectStore();
  if (store) return streamObjectMedia(store, draftId, start, endInclusive);
  const { createReadStream } = await import("node:fs");
  const { Readable } = await import("node:stream");
  const nodeStream = createReadStream(/* turbopackIgnore: true */ await mediaFile(draftId), { start, end: endInclusive });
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

function mediaHeaders(input: {
  mimeType: string | null;
  filename: string | null;
  start: number;
  end: number;
  size: number;
  partial: boolean;
}) {
  const headers: Record<string, string> = {
    "Content-Type": videoType(input.mimeType),
    "Content-Length": String(input.end - input.start + 1),
    "Accept-Ranges": "bytes",
    "Content-Disposition": `inline; filename="${inlineName(input.filename)}"`,
    "Cache-Control": "private, max-age=3600",
    "X-Content-Type-Options": "nosniff",
  };
  if (input.partial) headers["Content-Range"] = `bytes ${input.start}-${input.end}/${input.size}`;
  return headers;
}

type DriveMediaOpener = (
  fileId: string,
  rangeHeader: string | null,
) => Promise<
  | { ok: false; status: 416; size: null; body: null; contentRange: string | null; contentType?: string | null }
  | {
    ok: true;
    status: 200 | 206;
    size: number | null;
    body: ReadableStream<Uint8Array> | null;
    contentRange: string | null;
    contentType: string | null;
  }
>;
let driveMediaOverride: DriveMediaOpener | null = null;

export function setDriveMediaOpenerForTests(opener: DriveMediaOpener | null) {
  driveMediaOverride = opener;
}

async function streamFromDrive(
  draft: { mimeType: string | null; filename: string | null; driveFileId: string | null; sizeBytes: number | null },
  rangeHeader: string | null,
): Promise<DraftStreamResult> {
  if (!driveFileReady(draft.driveFileId) || !draft.driveFileId) {
    return { ok: false, status: 404, error: "That video isn't ready to play." };
  }
  const opener = driveMediaOverride ?? openDriveMedia;
  const opened = await opener(draft.driveFileId, rangeHeader);
  if (!opened.ok) {
    const size = draft.sizeBytes ?? 0;
    return {
      ok: false,
      status: 416,
      error: "That byte range is outside the video.",
      headers: { "Content-Range": opened.contentRange || `bytes */${size}`, "Accept-Ranges": "bytes" },
    };
  }
  if (!opened.body) {
    return { ok: false, status: 500, error: "This video didn't load." };
  }
  const size = opened.size ?? draft.sizeBytes ?? 0;
  const slice = resolveByteRange(rangeHeader, size || 1);
  const start = slice.kind === "partial" ? slice.start : 0;
  const end = slice.kind === "partial" ? slice.end : Math.max(0, size - 1);
  const headers = mediaHeaders({
    mimeType: draft.mimeType,
    filename: draft.filename,
    start,
    end: size > 0 ? end : 0,
    size: size || 1,
    partial: opened.status === 206 || slice.kind === "partial",
  });
  if (opened.contentRange) headers["Content-Range"] = opened.contentRange;
  if (opened.contentType && opened.contentType.startsWith("video/")) headers["Content-Type"] = opened.contentType;
  return {
    ok: true,
    status: opened.status === 206 || slice.kind === "partial" ? 206 : 200,
    headers,
    body: opened.body,
  };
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
  const driveReady = driveFileReady(draft.driveFileId);
  if (draft.status === "uploading" || (!draft.mediaStored && !driveReady)) {
    return { ok: false, status: 404, error: "That video isn't ready to play." };
  }
  try {
    const size = await draftMediaSize(draft.id);
    if (size != null && size > 0) {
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
      return {
        ok: true,
        status: slice.kind === "partial" ? 206 : 200,
        headers: mediaHeaders({
          mimeType: draft.mimeType,
          filename: draft.filename,
          start,
          end,
          size,
          partial: slice.kind === "partial",
        }),
        body: await streamDraftMedia(draft.id, start, end),
      };
    }
    if (driveReady) return streamFromDrive(draft, input.range);
    const ref = logPortalError("draft video stream", new Error(`missing bytes for ${draft.id}`));
    return { ok: false, status: 500, error: `This video didn't load. Reference ${ref}.` };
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
