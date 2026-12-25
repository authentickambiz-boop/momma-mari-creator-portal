import type { PortalDb } from "@/db";
import { logPortalError } from "./portal-error";
import { findCreatorById } from "./queries";

export const DRAFT_UPLOADED_EVENT = "draft.uploaded";
const WEBHOOK_TIMEOUT_MS = 5000;

export type DraftUploadedPayload = {
  event: typeof DRAFT_UPLOADED_EVENT;
  draftId: string;
  dealId: string;
  brand: string | null;
  creatorId: string | null;
  creatorEmail: string | null;
  version: number;
  filename: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  driveFileId: string | null;
  driveFileUrl: string | null;
  uploadedAt: string | null;
};

export type DraftUploadedInput = {
  draftId: string;
  dealId: string;
  brand: string | null;
  creatorId: string | null;
  version: number;
  filename: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  driveFileId: string | null;
  driveFileUrl: string | null;
  uploadedAt: string | null;
  fallbackEmail?: string | null;
};

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
type WaitUntil = (task: Promise<unknown>) => void;

let fetchOverride: FetchLike | null = null;
let waitUntilOverride: WaitUntil | undefined;

/** Tests inject fetch so webhook POSTs stay isolated from Drive mocks. */
export function setUploadWebhookFetchForTests(fn: FetchLike | null) {
  fetchOverride = fn;
}

/** Tests inject waitUntil so the upload can return before the POST finishes. */
export function setUploadWebhookWaitUntilForTests(fn: WaitUntil | undefined) {
  waitUntilOverride = fn;
}

function webhookFetch(): FetchLike {
  return fetchOverride ?? fetch;
}

function trimEnv(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function onCloudflareWorkers() {
  return typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";
}

async function cloudflareBindings(): Promise<{ env: Record<string, unknown>; waitUntil: WaitUntil | null } | null> {
  try {
    if (!onCloudflareWorkers()) return null;
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const context = await getCloudflareContext({ async: true });
    const waitUntil = typeof context.ctx?.waitUntil === "function"
      ? (task: Promise<unknown>) => context.ctx.waitUntil(task)
      : null;
    return { env: context.env as unknown as Record<string, unknown>, waitUntil };
  } catch {
    return null;
  }
}

/** Optional Webflow Cloud / Workers vars. Empty URL means skip the webhook. */
export async function uploadWebhookConfig() {
  let url = trimEnv(process.env.PORTAL_UPLOAD_WEBHOOK_URL);
  let secret = trimEnv(process.env.PORTAL_UPLOAD_WEBHOOK_SECRET);
  if (!url || !secret) {
    const bindings = await cloudflareBindings();
    if (bindings) {
      if (!url) url = trimEnv(bindings.env.PORTAL_UPLOAD_WEBHOOK_URL);
      if (!secret) secret = trimEnv(bindings.env.PORTAL_UPLOAD_WEBHOOK_SECRET);
    }
  }
  return { url, secret };
}

async function scheduleWebhook(task: Promise<void>) {
  if (waitUntilOverride) {
    waitUntilOverride(task);
    return;
  }
  const bindings = await cloudflareBindings();
  if (bindings?.waitUntil) {
    bindings.waitUntil(task);
    return;
  }
  await task;
}

async function postDraftUploaded(payload: DraftUploadedPayload) {
  const { url, secret } = await uploadWebhookConfig();
  if (!url) return { skipped: true as const, ok: false, status: null as number | null };
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (secret) headers.Authorization = `Bearer ${secret}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), WEBHOOK_TIMEOUT_MS);
  try {
    const response = await webhookFetch()(url, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!response.ok) {
      logPortalError("draft upload webhook", new Error(`Webhook returned ${response.status}`));
      return { skipped: false as const, ok: false, status: response.status };
    }
    return { skipped: false as const, ok: true, status: response.status };
  } catch (error) {
    logPortalError("draft upload webhook", error);
    return { skipped: false as const, ok: false, status: null as number | null };
  } finally {
    clearTimeout(timer);
  }
}

async function payloadForDraft(db: PortalDb, input: DraftUploadedInput): Promise<DraftUploadedPayload> {
  let creatorEmail = input.fallbackEmail ?? null;
  if (input.creatorId) {
    try {
      const creator = await findCreatorById(db, input.creatorId);
      if (creator?.email) creatorEmail = creator.email;
    } catch (error) {
      logPortalError("draft upload webhook creator", error);
    }
  }
  return {
    event: DRAFT_UPLOADED_EVENT,
    draftId: input.draftId,
    dealId: input.dealId,
    brand: input.brand,
    creatorId: input.creatorId,
    creatorEmail,
    version: input.version,
    filename: input.filename,
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
    driveFileId: input.driveFileId,
    driveFileUrl: input.driveFileUrl,
    uploadedAt: input.uploadedAt,
  };
}

/**
 * Notify the configured webhook that a draft finished uploading.
 * Never throws: a missing URL, timeout, or non-2xx response is logged and ignored.
 */
export async function notifyDraftUploaded(db: PortalDb, input: DraftUploadedInput) {
  try {
    const { url } = await uploadWebhookConfig();
    if (!url) return;
    const payload = await payloadForDraft(db, input);
    const task = postDraftUploaded(payload).then(() => undefined).catch((error) => {
      logPortalError("draft upload webhook", error);
    });
    await scheduleWebhook(task);
  } catch (error) {
    logPortalError("draft upload webhook", error);
  }
}

/** Bot-only probe. Failures are returned to the caller and never thrown. */
export async function sendDraftUploadWebhookTest() {
  try {
    const { url } = await uploadWebhookConfig();
    if (!url) {
      return { skipped: true, ok: false, status: null as number | null, error: "PORTAL_UPLOAD_WEBHOOK_URL is not set." };
    }
    const payload: DraftUploadedPayload = {
      event: DRAFT_UPLOADED_EVENT,
      draftId: "webhook-test",
      dealId: "webhook-test",
      brand: "Webhook test",
      creatorId: null,
      creatorEmail: null,
      version: 0,
      filename: "webhook-test.mp4",
      mimeType: "video/mp4",
      sizeBytes: 0,
      driveFileId: null,
      driveFileUrl: null,
      uploadedAt: new Date().toISOString(),
    };
    const result = await postDraftUploaded(payload);
    return { skipped: result.skipped, ok: result.ok, status: result.status };
  } catch (error) {
    logPortalError("draft upload webhook test", error);
    return { skipped: false, ok: false, status: null as number | null, error: "The webhook test did not finish." };
  }
}
