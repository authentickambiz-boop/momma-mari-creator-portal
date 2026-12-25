import type { PortalDb } from "@/db";
import { nowIso } from "./format";
import { insertPortalError } from "./queries";

/** Short id a creator can read to Kamron. It is not a secret and contains no account data. */
export function portalErrorRef(digest?: string | null) {
  const clean = (digest ?? "").replace(/[^a-zA-Z0-9]/g, "");
  if (clean.length >= 6) return clean.slice(0, 8).toLowerCase();
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Drop tokens and long secrets before anything is written to the server log. */
export function redactPortalLog(text: string) {
  return text
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/ya29\.[A-Za-z0-9._-]+/g, "[redacted]")
    .replace(/v1:[A-Za-z0-9+/=]{16,}/g, "[redacted]")
    .replace(/\b[0-9a-f]{32,}\b/gi, "[redacted]");
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error ?? "");
}

/** Safe sentence a creator or the bot can read. Never includes tokens or raw Drive payloads. */
export function portalErrorCause(error: unknown) {
  const message = errorText(error);
  if (/invalid_grant|unauthorized_client|invalid_client|invalid_token|Google refused the Drive credential|Drive credential/i.test(message)) {
    return "Google Drive isn't authorized or the saved token expired.";
  }
  if (/no Drive folder|GOOGLE_DRIVE_ROOT_FOLDER_ID|drive_folder_id/i.test(message)) {
    return "This creator's Google Drive folder isn't set up.";
  }
  if (/Drive|googleapis\.com\/upload|googleapis\.com\/drive/i.test(message)) {
    return "Google Drive rejected the upload.";
  }
  if (/no such column|no such table|D1_|SQLITE_|database is locked|Failed query/i.test(message)) {
    return "The portal database couldn't save this upload.";
  }
  if (/ENOENT|EROFS|EPERM|EACCES|not supported|read-only|filesystem|draft-media|R2|storage/i.test(message)) {
    return "The portal couldn't store the video file.";
  }
  return "The portal hit an unexpected error.";
}

export function uploadStartFailureMessage(cause: string, ref: string) {
  return `The upload didn't start. ${cause} Reference ${ref}. Nothing was sent for review.`;
}

export function uploadFinishFailureMessage(cause: string, ref: string) {
  return `The upload didn't finish. ${cause} Reference ${ref}. Nothing was sent for review. Try the video again.`;
}

/** Log the real error on the server. The creator only sees `ref`. */
export function logPortalError(label: string, error: unknown, digest?: string | null) {
  const ref = portalErrorRef(digest);
  const message = errorText(error);
  const stack = error instanceof Error ? error.stack ?? "" : "";
  const safeMessage = redactPortalLog(message).slice(0, 500);
  const safeStack = redactPortalLog(stack).slice(0, 2000);
  console.error(`[portal-server-error] ref=${ref} ${label}: ${safeMessage}`);
  console.error(`[portal-error ref=${ref}] ${label}: ${safeMessage}`);
  if (safeStack) console.error(`[portal-server-error] ref=${ref} ${safeStack}`);
  return ref;
}

/** Persist a redacted failure so GET /api/bot/errors can find it by reference. */
export async function recordPortalError(
  db: PortalDb | null,
  input: { route: string; label: string; error: unknown; digest?: string | null },
) {
  const ref = logPortalError(input.label, input.error, input.digest);
  const cause = portalErrorCause(input.error);
  const message = redactPortalLog(errorText(input.error)).slice(0, 500) || cause;
  if (db) {
    try {
      await insertPortalError(db, {
        ref,
        route: input.route,
        label: input.label,
        message,
        createdAt: nowIso(),
      });
    } catch (storeError) {
      logPortalError("portal error store", storeError);
    }
  }
  return { ref, cause, message };
}

/**
 * One data source can fail without taking the page down.
 * The failure is logged with a reference id. The page keeps the fallback.
 */
export async function guardPortal<T>(label: string, fallback: T, task: () => Promise<T>): Promise<T> {
  try {
    return await task();
  } catch (error) {
    logPortalError(label, error);
    return fallback;
  }
}
