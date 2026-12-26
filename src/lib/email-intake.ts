import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { asc, eq, gt } from "drizzle-orm";
import type { PortalDb } from "@/db";
import { emailIntakeMessages } from "@/db/schema";
import { normalizeEmail, nowIso, safeEqual } from "./format";

export const EMAIL_INTAKE_MAX_BYTES = 1_048_576;
export const EMAIL_INTAKE_MAX_BODY_CHARS = 100_000;
export const EMAIL_INTAKE_SIGNATURE_WINDOW_MS = 5 * 60 * 1000;

export const EMAIL_INTAKE_CATEGORIES = ["brand_inquiry", "creator_inquiry", "general"] as const;
export type EmailIntakeCategory = (typeof EMAIL_INTAKE_CATEGORIES)[number];

export type EmailIntakeRecord = {
  id: string;
  recipientAlias: string;
  category: string;
  sender: string;
  senderEmail: string;
  subject: string;
  body: string;
  messageId: string | null;
  timestamp: string;
  receivedAt: string;
  status: string;
  replyDraft: string | null;
  source: string;
  createdAt: string;
  updatedAt: string;
};

type IntakeResult = { status: number; body: Record<string, unknown> };

function trimEnv(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function onCloudflareWorkers() {
  return typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";
}

async function cloudflareSecret() {
  try {
    if (!onCloudflareWorkers()) return "";
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const context = await getCloudflareContext({ async: true });
    return trimEnv((context.env as unknown as Record<string, unknown>).EMAIL_INTAKE_WEBHOOK_SECRET);
  } catch {
    return "";
  }
}

/** Shared secret for the inbound intake webhook. Empty means the route stores nothing. */
export async function emailIntakeWebhookSecret() {
  const fromEnv = trimEnv(process.env.EMAIL_INTAKE_WEBHOOK_SECRET);
  if (fromEnv) return fromEnv;
  return cloudflareSecret();
}

function bearerToken(header: string | null) {
  const match = header?.match(/^Bearer\s+(\S+)\s*$/i);
  return match?.[1] ?? "";
}

function intakeSecretMatches(request: Request, secret: string) {
  const headerSecret = trimEnv(request.headers.get("x-intake-secret"));
  const bearer = bearerToken(request.headers.get("authorization"));
  if (headerSecret && safeEqual(headerSecret, secret)) return true;
  if (bearer && safeEqual(bearer, secret)) return true;
  return false;
}

function hexEqual(left: string, right: string) {
  const a = Buffer.from(left, "utf8");
  const b = Buffer.from(right, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function emailIntakeSignature(secret: string, timestamp: string, rawBody: string) {
  return createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
}

function parseSignatureHeader(value: string | null) {
  const raw = trimEnv(value);
  if (!raw) return "";
  return raw.toLowerCase().startsWith("sha256=") ? raw.slice("sha256=".length).trim() : raw;
}

function timestampFresh(value: string, nowMs: number) {
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) {
    const seconds = Number(value);
    if (!Number.isFinite(seconds)) return false;
    return Math.abs(nowMs - seconds * 1000) <= EMAIL_INTAKE_SIGNATURE_WINDOW_MS;
  }
  return Math.abs(nowMs - parsed) <= EMAIL_INTAKE_SIGNATURE_WINDOW_MS;
}

/**
 * Reject when the secret is missing or wrong.
 * Optional HMAC headers are checked when either one is present.
 */
export async function authorizeEmailIntake(request: Request, rawBody: string, nowMs = Date.now()): Promise<IntakeResult | null> {
  const secret = await emailIntakeWebhookSecret();
  if (!secret) {
    return { status: 503, body: { error: "Email intake webhook secret is not configured." } };
  }
  if (!intakeSecretMatches(request, secret)) {
    return { status: 401, body: { error: "Missing or invalid intake secret." } };
  }
  const timestamp = trimEnv(request.headers.get("x-intake-timestamp"));
  const signature = parseSignatureHeader(request.headers.get("x-intake-signature"));
  if (timestamp || signature) {
    if (!timestamp || !signature || !timestampFresh(timestamp, nowMs)) {
      return { status: 401, body: { error: "Missing or invalid intake signature." } };
    }
    const expected = emailIntakeSignature(secret, timestamp, rawBody);
    if (!hexEqual(signature.toLowerCase(), expected)) {
      return { status: 401, body: { error: "Missing or invalid intake signature." } };
    }
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function extractEmail(value: string) {
  const angled = value.match(/<([^>]+)>/);
  const candidate = (angled?.[1] ?? value).trim();
  const emailMatch = candidate.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  return emailMatch ? normalizeEmail(emailMatch[0]) : normalizeEmail(candidate);
}

export function classifyIntakeRecipient(recipient: string): EmailIntakeCategory {
  const email = extractEmail(recipient);
  if (email === "brands@mommamari.com") return "brand_inquiry";
  if (email === "creators@mommamari.com") return "creator_inquiry";
  return "general";
}

/** Keep RFC Message-IDs intact. Angle brackets are part of the id, not HTML. */
export function sanitizeMessageId(value: string) {
  const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, "").trim();
  if (!cleaned) return null;
  return cleaned.length > 998 ? cleaned.slice(0, 998) : cleaned;
}

export function sanitizeIntakeText(value: string, maxChars: number) {
  const stripped = value
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;/gi, "'")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
  return stripped.length > maxChars ? stripped.slice(0, maxChars) : stripped;
}

function parseReceivedAt(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return nowIso();
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed).toISOString();
}

function dedupeKey(messageId: string | null, recipientAlias: string, fingerprintParts: string[]) {
  if (messageId) return `mid:${messageId}|${recipientAlias}`;
  const digest = createHash("sha256").update(fingerprintParts.join("\n")).digest("hex");
  return `fp:${digest}`;
}

function toRecord(row: typeof emailIntakeMessages.$inferSelect): EmailIntakeRecord {
  return {
    id: row.id,
    recipientAlias: row.recipientAlias,
    category: row.category,
    sender: row.sender,
    senderEmail: row.senderEmail,
    subject: row.subject,
    body: row.body,
    messageId: row.messageId,
    timestamp: row.receivedAt,
    receivedAt: row.receivedAt,
    status: row.status,
    replyDraft: row.replyDraft,
    source: row.source,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function storeEmailIntake(db: PortalDb, rawBody: string): Promise<IntakeResult> {
  if (Buffer.byteLength(rawBody, "utf8") > EMAIL_INTAKE_MAX_BYTES) {
    return { status: 400, body: { error: "Intake body is larger than 1 MiB." } };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return { status: 400, body: { error: "Expected a JSON object." } };
  }
  if (!isRecord(parsed)) return { status: 400, body: { error: "Expected a JSON object." } };
  if (typeof parsed.sender !== "string" || !parsed.sender.trim()) {
    return { status: 400, body: { error: "sender is required." } };
  }
  if (typeof parsed.recipient !== "string" || !parsed.recipient.trim()) {
    return { status: 400, body: { error: "recipient is required." } };
  }
  if (typeof parsed.subject !== "string") {
    return { status: 400, body: { error: "subject is required." } };
  }
  if (typeof parsed.body !== "string") {
    return { status: 400, body: { error: "body is required." } };
  }
  const receivedAt = parseReceivedAt(parsed.timestamp);
  if (!receivedAt) return { status: 400, body: { error: "timestamp must be an ISO timestamp." } };

  const sender = sanitizeIntakeText(parsed.sender, 500);
  const senderEmail = extractEmail(parsed.sender) || sender;
  const recipientAlias = extractEmail(parsed.recipient) || sanitizeIntakeText(parsed.recipient, 320);
  const subject = sanitizeIntakeText(parsed.subject, 998);
  const body = sanitizeIntakeText(parsed.body, EMAIL_INTAKE_MAX_BODY_CHARS);
  const messageId = typeof parsed.messageId === "string" ? sanitizeMessageId(parsed.messageId) : null;
  if (!sender || !recipientAlias) {
    return { status: 400, body: { error: "sender and recipient are required." } };
  }

  const key = dedupeKey(messageId, recipientAlias, [senderEmail, recipientAlias, subject, body, receivedAt]);
  const existing = await db.select().from(emailIntakeMessages).where(eq(emailIntakeMessages.dedupeKey, key));
  if (existing[0]) {
    return { status: 200, body: { duplicate: true, id: existing[0].id, message: toRecord(existing[0]) } };
  }

  const timestamp = nowIso();
  const id = crypto.randomUUID();
  try {
    await db.insert(emailIntakeMessages).values({
      id,
      recipientAlias,
      category: classifyIntakeRecipient(recipientAlias),
      sender,
      senderEmail,
      subject,
      body,
      messageId,
      dedupeKey: key,
      receivedAt,
      status: "unread",
      replyDraft: null,
      approvalId: null,
      source: "cloudflare-email-worker",
      createdAt: timestamp,
      updatedAt: timestamp,
    });
  } catch (error) {
    const raced = await db.select().from(emailIntakeMessages).where(eq(emailIntakeMessages.dedupeKey, key));
    if (raced[0]) {
      return { status: 200, body: { duplicate: true, id: raced[0].id, message: toRecord(raced[0]) } };
    }
    throw error;
  }

  const stored = await db.select().from(emailIntakeMessages).where(eq(emailIntakeMessages.id, id));
  return {
    status: 201,
    body: { duplicate: false, id, message: stored[0] ? toRecord(stored[0]) : null },
  };
}

export async function handleEmailIntakeWebhook(db: PortalDb, request: Request): Promise<IntakeResult> {
  const rawBody = await request.text();
  const denied = await authorizeEmailIntake(request, rawBody);
  if (denied) return denied;
  return storeEmailIntake(db, rawBody);
}

export async function listEmailIntakeSince(db: PortalDb, since: string | null) {
  const rows = since
    ? await db.select().from(emailIntakeMessages).where(gt(emailIntakeMessages.createdAt, since)).orderBy(asc(emailIntakeMessages.createdAt))
    : await db.select().from(emailIntakeMessages).orderBy(asc(emailIntakeMessages.createdAt));
  return rows.map(toRecord);
}
