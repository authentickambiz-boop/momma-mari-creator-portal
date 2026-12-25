import type { Viewer } from "./types";
import { canSeeDeal } from "./authz";

export const CHUNK_MULTIPLE = 256 * 1024;
const MAX_CHUNK = 32 * 1024 * 1024;

export function maxUploadBytes() {
  const raw = Number(process.env.MAX_UPLOAD_BYTES ?? 8 * 1024 * 1024 * 1024);
  return Number.isFinite(raw) && raw > 0 ? raw : 8 * 1024 * 1024 * 1024;
}

export function chunkSizeBytes() {
  const fallback = 8 * 1024 * 1024;
  const raw = Number(process.env.UPLOAD_CHUNK_BYTES ?? fallback);
  if (!Number.isFinite(raw) || raw <= 0 || raw % CHUNK_MULTIPLE !== 0 || raw > MAX_CHUNK) return fallback;
  return raw;
}

export function safeFilename(name: string) {
  const base = name.split(/[/\\]/).pop() ?? "draft.mp4";
  const cleaned = base.replace(/[^\w.\- ()]+/g, "").trim().slice(0, 120);
  return cleaned || "draft.mp4";
}

const VIDEO_EXTENSION = /\.(mp4|mov|m4v|webm|qt|mkv|avi|hevc|3gp)$/i;

export function allowedVideoType(mimeType: string) {
  if (!mimeType || mimeType === "application/octet-stream") return true;
  return mimeType.startsWith("video/");
}

export function formatUploadSize(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) {
    const mb = bytes / (1024 * 1024);
    const rounded = mb >= 10 ? Math.round(mb) : Math.round(mb * 10) / 10;
    return `${rounded} MB`;
  }
  const gb = bytes / (1024 * 1024 * 1024);
  const rounded = gb >= 10 ? Math.round(gb) : Math.round(gb * 10) / 10;
  return `${rounded} GB`;
}

/** 0–100 for bytes already handed to the network, including the current chunk. */
export function uploadPercent(sent: number, total: number) {
  if (!Number.isFinite(total) || total <= 0) return 0;
  const ratio = Math.min(Math.max(sent, 0), total) / total;
  return Math.min(100, Math.max(0, Math.round(ratio * 100)));
}

/**
 * Why a picked file cannot start. Empty MIME is allowed: iPhone camera roll
 * often omits the type on .mov / HEVC clips. Images and other types are not.
 */
export function videoChoiceError(
  file: { name: string; type: string; size: number },
  maxBytes = maxUploadBytes(),
) {
  const name = file.name.trim() || "That file";
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return `${name} is empty. Choose the video again.`;
  }
  if (file.size > maxBytes) {
    return `${name} is ${formatUploadSize(file.size)}. That's larger than the portal allows (${formatUploadSize(maxBytes)}).`;
  }
  const type = file.type.trim().toLowerCase();
  if (type.startsWith("video/") || VIDEO_EXTENSION.test(name)) return null;
  if (!type || type === "application/octet-stream") return null;
  return `${name} isn't a video. Choose an MP4 or MOV from your camera roll.`;
}

export function parseContentRange(header: string | null) {
  if (!header) return null;
  const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(header.trim());
  if (!match) return null;
  return { start: Number(match[1]), end: Number(match[2]), total: Number(match[3]) };
}

export function validateChunk(input: {
  start: number;
  end: number;
  total: number;
  bytesReceived: number;
  sizeBytes: number;
  bodyLength: number;
}) {
  if (input.total !== input.sizeBytes) {
    return { ok: false as const, error: "Upload size does not match the file you started." };
  }
  if (input.start !== input.bytesReceived) {
    return {
      ok: false as const,
      error: "This chunk is out of order. Send the next missing byte.",
      expectedStart: input.bytesReceived,
    };
  }
  if (input.end < input.start || input.end >= input.total) {
    return { ok: false as const, error: "That byte range is outside the file." };
  }
  const length = input.end - input.start + 1;
  if (length !== input.bodyLength) {
    return { ok: false as const, error: "Chunk length does not match Content-Range." };
  }
  if (length > MAX_CHUNK) return { ok: false as const, error: "Chunk is larger than 32 MB." };
  const complete = input.end === input.total - 1;
  if (!complete && length % CHUNK_MULTIPLE !== 0) {
    return { ok: false as const, error: "Each chunk except the last must be a multiple of 256 KB." };
  }
  return { ok: true as const, complete };
}

export function assertCanUpload(
  viewer: Viewer,
  deal: { creatorId: string; visibleToCreator: boolean; uploadEnabled: boolean },
) {
  if (!canSeeDeal(viewer, deal)) {
    return { ok: false as const, status: 404, error: "That deal isn't on your list." };
  }
  if (!deal.uploadEnabled) {
    return { ok: false as const, status: 403, error: "This deal isn't ready for a draft." };
  }
  return { ok: true as const };
}
