import type { PortalDb } from "@/db";
import { appBaseUrl, nowIso } from "./format";
import { logPortalError } from "./portal-error";
import { findCreatorById } from "./queries";

export const DRAFT_UPLOADED_EVENT = "draft_uploaded";
const WEBHOOK_TIMEOUT_MS = 5000;

export type DraftUploadedPayload = {
  event: typeof DRAFT_UPLOADED_EVENT;
  uploadedAt: string;
  creatorId: string | null;
  creatorName: string | null;
  dealId: string;
  brandName: string | null;
  dueDate?: string;
  draftId: string;
  version: number;
  fileName: string | null;
  portalUrl: string;
};

export type DraftUploadedInput = {
  draftId: string;
  dealId: string;
  brandName: string | null;
  creatorId: string | null;
  dueDate?: string | null;
  version: number;
  fileName: string | null;
  uploadedAt: string | null;
  fallbackName?: string | null;
};

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
type WaitUntil = (task: Promise<unknown>) => void;

let fetchOverride: FetchLike | null = null;
let waitUntilOverride: WaitUntil | undefined;
let timeoutOverride: number | null = null;

/** Tests inject fetch so webhook POSTs stay isolated from Drive mocks. */
export function setUploadWebhookFetchForTests(fn: FetchLike | null) {
  fetchOverride = fn;
}

/** Tests inject waitUntil so the upload can return before the POST finishes. */
export function setUploadWebhookWaitUntilForTests(fn: WaitUntil | undefined) {
  waitUntilOverride = fn;
}

/** Tests shorten the abort timer so a hung webhook does not wait the full 5s. */
export function setUploadWebhookTimeoutForTests(ms: number | null) {
  timeoutOverride = ms;
}

function webhookFetch(): FetchLike {
  return fetchOverride ?? fetch;
}

function webhookTimeoutMs() {
  return timeoutOverride ?? WEBHOOK_TIMEOUT_MS;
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

function firstEnv(...values: unknown[]) {
  for (const value of values) {
    const trimmed = trimEnv(value);
    if (trimmed) return trimmed;
  }
  return "";
}

/** Optional Webflow Cloud / Workers vars. Empty URL means skip the webhook. */
export async function uploadWebhookConfig() {
  let url = firstEnv(process.env.DRAFT_UPLOAD_WEBHOOK_URL, process.env.PORTAL_UPLOAD_WEBHOOK_URL);
  let secret = firstEnv(process.env.DRAFT_UPLOAD_WEBHOOK_SECRET, process.env.PORTAL_UPLOAD_WEBHOOK_SECRET);
  if (!url || !secret) {
    const bindings = await cloudflareBindings();
    if (bindings) {
      if (!url) {
        url = firstEnv(bindings.env.DRAFT_UPLOAD_WEBHOOK_URL, bindings.env.PORTAL_UPLOAD_WEBHOOK_URL);
      }
      if (!secret) {
        secret = firstEnv(bindings.env.DRAFT_UPLOAD_WEBHOOK_SECRET, bindings.env.PORTAL_UPLOAD_WEBHOOK_SECRET);
      }
    }
  }
  return { url, secret };
}

export function draftDealPortalUrl(dealId: string, base = appBaseUrl()) {
  return `${base.replace(/\/$/, "")}/deals/${encodeURIComponent(dealId)}`;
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
  try {
    const { after } = await import("next/server");
    after(() => task);
    return;
  } catch {
    // Tests and non-request runtimes have no Next.js after() context.
  }
  void task;
}

async function postDraftUploaded(payload: DraftUploadedPayload) {
  const { url, secret } = await uploadWebhookConfig();
  if (!url) return { skipped: true as const, ok: false, status: null as number | null };
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (secret) {
    headers.Authorization = `Bearer ${secret}`;
    headers["X-Webhook-Secret"] = secret;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), webhookTimeoutMs());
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
  let creatorName = input.fallbackName ?? null;
  if (input.creatorId) {
    try {
      const creator = await findCreatorById(db, input.creatorId);
      if (creator?.name) creatorName = creator.name;
    } catch (error) {
      logPortalError("draft upload webhook creator", error);
    }
  }
  const dueDate = input.dueDate?.trim() || "";
  const payload: DraftUploadedPayload = {
    event: DRAFT_UPLOADED_EVENT,
    uploadedAt: input.uploadedAt?.trim() || nowIso(),
    creatorId: input.creatorId,
    creatorName,
    dealId: input.dealId,
    brandName: input.brandName,
    draftId: input.draftId,
    version: input.version,
    fileName: input.fileName,
    portalUrl: draftDealPortalUrl(input.dealId),
  };
  if (dueDate) payload.dueDate = dueDate;
  return payload;
}

/**
 * Notify the configured webhook that a draft finished uploading.
 * Never throws and never waits on the remote POST: a missing URL, timeout, or
 * non-2xx response is logged and ignored so the creator upload still succeeds.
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
      return { skipped: true, ok: false, status: null as number | null, error: "DRAFT_UPLOAD_WEBHOOK_URL is not set." };
    }
    const payload: DraftUploadedPayload = {
      event: DRAFT_UPLOADED_EVENT,
      uploadedAt: nowIso(),
      creatorId: null,
      creatorName: null,
      dealId: "webhook-test",
      brandName: "Webhook test",
      draftId: "webhook-test",
      version: 0,
      fileName: "webhook-test.mp4",
      portalUrl: draftDealPortalUrl("webhook-test"),
    };
    const result = await postDraftUploaded(payload);
    return { skipped: result.skipped, ok: result.ok, status: result.status };
  } catch (error) {
    logPortalError("draft upload webhook test", error);
    return { skipped: false, ok: false, status: null as number | null, error: "The webhook test did not finish." };
  }
}
