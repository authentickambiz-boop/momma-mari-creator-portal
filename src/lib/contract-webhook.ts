import type { PortalDb } from "@/db";
import { logPortalError } from "./portal-error";
import { findCreatorById } from "./queries";

export const CONTRACT_SIGNED_EVENT = "contract.signed";
const WEBHOOK_TIMEOUT_MS = 5000;

export type ContractSignedPayload = {
  event: typeof CONTRACT_SIGNED_EVENT;
  signatureId: string;
  dealId: string;
  brand: string | null;
  creatorId: string | null;
  creatorEmail: string | null;
  contractId: string;
  version: number;
  filename: string | null;
  documentSha256: string | null;
  signerName: string | null;
  signerEmail: string | null;
  signatureKind: string | null;
  signedAt: string | null;
};

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
type WaitUntil = (task: Promise<unknown>) => void;

let fetchOverride: FetchLike | null = null;
let waitUntilOverride: WaitUntil | undefined;

export function setContractWebhookFetchForTests(fn: FetchLike | null) {
  fetchOverride = fn;
}

export function setContractWebhookWaitUntilForTests(fn: WaitUntil | undefined) {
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

export async function contractWebhookConfig() {
  let url = trimEnv(process.env.PORTAL_CONTRACT_WEBHOOK_URL);
  let secret = trimEnv(process.env.PORTAL_CONTRACT_WEBHOOK_SECRET);
  if (!url || !secret) {
    const bindings = await cloudflareBindings();
    if (bindings) {
      if (!url) url = trimEnv(bindings.env.PORTAL_CONTRACT_WEBHOOK_URL);
      if (!secret) secret = trimEnv(bindings.env.PORTAL_CONTRACT_WEBHOOK_SECRET);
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

async function postContractSigned(payload: ContractSignedPayload) {
  const { url, secret } = await contractWebhookConfig();
  if (!url) return;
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
      logPortalError("contract signed webhook", new Error(`Webhook returned ${response.status}`));
    }
  } catch (error) {
    logPortalError("contract signed webhook", error);
  } finally {
    clearTimeout(timer);
  }
}

/** Never throws. A missing URL, timeout, or non-2xx response is logged and ignored. */
export async function notifyContractSigned(db: PortalDb, input: Omit<ContractSignedPayload, "event" | "creatorEmail"> & { fallbackEmail?: string | null }) {
  try {
    const { url } = await contractWebhookConfig();
    if (!url) return;
    let creatorEmail = input.fallbackEmail ?? null;
    if (input.creatorId) {
      try {
        const creator = await findCreatorById(db, input.creatorId);
        if (creator?.email) creatorEmail = creator.email;
      } catch (error) {
        logPortalError("contract signed webhook creator", error);
      }
    }
    const payload: ContractSignedPayload = {
      event: CONTRACT_SIGNED_EVENT,
      signatureId: input.signatureId,
      dealId: input.dealId,
      brand: input.brand,
      creatorId: input.creatorId,
      creatorEmail,
      contractId: input.contractId,
      version: input.version,
      filename: input.filename,
      documentSha256: input.documentSha256,
      signerName: input.signerName,
      signerEmail: input.signerEmail,
      signatureKind: input.signatureKind,
      signedAt: input.signedAt,
    };
    const task = postContractSigned(payload).then(() => undefined).catch((error) => {
      logPortalError("contract signed webhook", error);
    });
    await scheduleWebhook(task);
  } catch (error) {
    logPortalError("contract signed webhook", error);
  }
}
