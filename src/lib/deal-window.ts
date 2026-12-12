import { eq } from "drizzle-orm";
import type { PortalDb } from "@/db";
import { creators, deals, drafts, revisions } from "@/db/schema";
import { setDealStage } from "./deal-stage";
import { agencyCalendarDay, deadlineFlag, isFakeCalendarDay, uploadDueDate } from "./deadlines";
import { nowIso } from "./format";
import { getDealStage } from "./stages";

export const EXPIRY_REASONS = ["missed_deadline", "post_window_passed", "open_videos"] as const;
export type ExpiryReason = (typeof EXPIRY_REASONS)[number];

export function expiryReasonLabel(reason: string | null | undefined) {
  if (reason === "missed_deadline") return "Missed the upload deadline";
  if (reason === "post_window_passed") return "The post date passed";
  if (reason === "open_videos") return "Marked posted, but another video is still open";
  return "Needs a new date";
}

type WindowRow = {
  id: string;
  postDate: string | null;
  draftDue: string | null;
  workflowStage: string | null;
  status: string;
  visibleToCreator: boolean;
  uploadEnabled: boolean;
  uploadLabel: string | null;
  postingFlexible: boolean;
  deadlineReview: string;
  deliverablesJson: string;
  createdAt: string;
  submittedDrafts: number;
};

const MONTHS: Record<string, number> = {
  january: 1,
  february: 2,
  march: 3,
  april: 4,
  may: 5,
  june: 6,
  july: 7,
  august: 8,
  september: 9,
  sept: 9,
  sep: 9,
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  jun: 6,
  jul: 7,
  aug: 8,
  october: 10,
  oct: 10,
  november: 11,
  nov: 11,
  december: 12,
  dec: 12,
};

const MONTH_PATTERN = "january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec";

function realDay(year: number, month: number, day: number) {
  if (month < 1 || month > 12 || day < 1) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function lastDay(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function bumpIfBeforeCreated(point: string | null, created: string | null, explicitYear: boolean, year: number, month: number, day: number) {
  if (!point || explicitYear || !created || point >= created) return point;
  const createdMs = Date.parse(`${created.slice(0, 10)}T00:00:00Z`);
  const pointMs = Date.parse(`${point}T00:00:00Z`);
  if (!Number.isFinite(createdMs) || !Number.isFinite(pointMs)) return point;
  if (createdMs - pointMs <= 60 * 24 * 60 * 60 * 1000) return point;
  return realDay(year + 1, month, day);
}

/**
 * The last calendar day of a posting window written in the deal.
 * "TBD" and "none" are not deadlines. A date with no year uses the year the deal was created.
 */
export function postingWindowEnd(text: string | null | undefined, createdOn?: string | null) {
  const raw = text?.trim() ?? "";
  if (!raw) return null;
  if (/\b(tbd|none|n\/a|no pre-approval|no deadline|not set)\b/i.test(raw)) return null;
  const isoDates = [...raw.matchAll(/\b(20\d{2})-(\d{2})-(\d{2})\b/g)]
    .map((match) => realDay(Number(match[1]), Number(match[2]), Number(match[3])))
    .filter((day): day is string => Boolean(day))
    .sort();
  if (isoDates.length > 0) return isoDates.at(-1) ?? null;

  const explicit = raw.match(/\b(20\d{2})\b/);
  const createdMatch = createdOn?.match(/^(20\d{2})-(\d{2})-(\d{2})/);
  const created = createdMatch ? createdMatch[0] : null;
  const year = explicit ? Number(explicit[1]) : createdMatch ? Number(createdMatch[1]) : Number(agencyCalendarDay().slice(0, 4));
  const explicitYear = Boolean(explicit);
  const dated = [...raw.matchAll(new RegExp(`\\b(${MONTH_PATTERN})\\.?\\s+(\\d{1,2})\\b`, "gi"))];
  const points: string[] = [];
  for (const match of dated) {
    const month = MONTHS[match[1].toLowerCase()];
    const day = Number(match[2]);
    if (!month) continue;
    const point = bumpIfBeforeCreated(realDay(year, month, day), created, explicitYear, year, month, day);
    if (point) points.push(point);
  }
  if (points.length > 0) return points.sort().at(-1) ?? null;

  const names = [...raw.matchAll(new RegExp(`\\b(${MONTH_PATTERN})\\b`, "gi"))];
  let latest = "";
  for (const match of names) {
    const month = MONTHS[match[1].toLowerCase()];
    if (!month) continue;
    const day = lastDay(year, month);
    const point = bumpIfBeforeCreated(realDay(year, month, day), created, explicitYear, year, month, lastDay(year + 1, month));
    if (point && point > latest) latest = point;
  }
  return latest || null;
}

export function promisedVideoCount(deliverablesJson: string | null | undefined) {
  let items: unknown = [];
  try {
    items = JSON.parse(deliverablesJson || "[]");
  } catch {
    return null;
  }
  if (!Array.isArray(items)) return null;
  let count = 0;
  for (const item of items) {
    if (typeof item !== "string") continue;
    const match = item.match(/\b(\d+)\s+videos?\b/i);
    if (match) count = Math.max(count, Number(match[1]));
  }
  return count > 0 ? count : null;
}

function versionStillDue(uploadLabel: string | null, submittedDrafts: number) {
  const match = uploadLabel?.match(/\bv(\d+)\b/i);
  if (!match) return false;
  return submittedDrafts < Number(match[1]);
}

function markedPostedEarly(deal: WindowRow) {
  if (deal.status === "paid" || deal.workflowStage === "paid" || deal.workflowStage === "payment_pending") return false;
  if (deal.workflowStage === "cancelled" || deal.workflowStage === "creator_declined") return false;
  return deal.status === "delivered" || deal.workflowStage === "scheduled_posted";
}

/** Why a visible deal should leave the creator's upload list. Null means she can still work it. */
export function expiryReason(deal: WindowRow, now = new Date()): ExpiryReason | null {
  if (deal.postingFlexible) return null;
  if (deal.deadlineReview === "pending" || deal.deadlineReview === "archived") return null;
  if (deal.status === "paid" || deal.workflowStage === "paid") return null;
  if (deal.workflowStage === "cancelled" || deal.workflowStage === "creator_declined") return null;
  if (!deal.visibleToCreator) return null;

  if (markedPostedEarly(deal) && !deal.uploadEnabled) {
    const promised = promisedVideoCount(deal.deliverablesJson);
    if ((promised != null && deal.submittedDrafts < promised) || versionStillDue(deal.uploadLabel, deal.submittedDrafts)) {
      return "open_videos";
    }
    return null;
  }
  if (markedPostedEarly(deal)) return null;

  const today = agencyCalendarDay(now);
  const order = getDealStage(deal.workflowStage)?.order ?? null;
  const isoPost = deal.postDate?.trim().match(/^(\d{4}-\d{2}-\d{2})/)?.[1] ?? null;
  if (isoPost && !isFakeCalendarDay(isoPost)) {
    if (deadlineFlag(isoPost, deal.workflowStage, now) === "overdue") return "missed_deadline";
    if (today > isoPost && (order == null || order < 21)) return "post_window_passed";
    return null;
  }

  const end = postingWindowEnd(deal.postDate, deal.createdAt);
  if (!end) {
    const draftIso = deal.draftDue?.trim().match(/^(\d{4}-\d{2}-\d{2})/)?.[1] ?? null;
    if (draftIso && !isFakeCalendarDay(draftIso) && today > draftIso && (order == null || order < 16)) return "missed_deadline";
    return null;
  }
  if (today <= end) return null;
  if (order != null && order >= 21) return null;
  if (order == null || order < 16) return "missed_deadline";
  return "post_window_passed";
}

function ownerOnly() {
  return { ok: false as const, status: 403, error: "Only Kamron can change a deal's posting window." };
}

async function loadDeal(db: PortalDb, dealId: string) {
  const rows = await db.select().from(deals).where(eq(deals.id, dealId));
  return rows[0] ?? null;
}

async function submittedDrafts(db: PortalDb, dealId: string) {
  const rows = await db.select({ status: drafts.status }).from(drafts).where(eq(drafts.dealId, dealId));
  return rows.filter((row) => row.status !== "uploading").length;
}

function toWindow(row: typeof deals.$inferSelect, draftCount: number): WindowRow {
  return {
    id: row.id,
    postDate: row.postDate,
    draftDue: row.draftDue,
    workflowStage: row.workflowStage,
    status: row.status,
    visibleToCreator: row.visibleToCreator,
    uploadEnabled: row.uploadEnabled,
    uploadLabel: row.uploadLabel,
    postingFlexible: row.postingFlexible,
    deadlineReview: row.deadlineReview,
    deliverablesJson: row.deliverablesJson,
    createdAt: row.createdAt,
    submittedDrafts: draftCount,
  };
}

async function noteWindow(db: PortalDb, dealId: string, summary: string, timestamp: string) {
  const prior = await db.select({ sortOrder: revisions.sortOrder }).from(revisions).where(eq(revisions.dealId, dealId));
  const sortOrder = prior.reduce((max, row) => Math.max(max, row.sortOrder), 0) + 1;
  await db.insert(revisions).values({
    id: crypto.randomUUID(),
    dealId,
    draftId: null,
    occurredLabel: timestamp.slice(0, 16).replace("T", " "),
    occurredAt: timestamp,
    source: "us",
    summary,
    emailUrl: null,
    sortOrder,
    isSeed: false,
    createdAt: timestamp,
  });
}

const WINDOW_NOTE: Record<ExpiryReason, string> = {
  missed_deadline: "The upload deadline passed, so this deal left your list until Kamron sets a new date.",
  post_window_passed: "The post date passed, so this deal left your list until Kamron sets a new date.",
  open_videos: "Another video is still open, so this deal left your list until Kamron opens upload again.",
};

async function holdForWindowReview(db: PortalDb, row: typeof deals.$inferSelect, reason: ExpiryReason, now = new Date()) {
  const timestamp = nowIso();
  await db.update(deals).set({
    deadlineReview: "pending",
    visibleToCreator: false,
    uploadEnabled: false,
    expiredAt: row.expiredAt ?? timestamp,
    expiryReason: reason,
    updatedAt: timestamp,
  }).where(eq(deals.id, row.id));
  await noteWindow(db, row.id, WINDOW_NOTE[reason], timestamp);
  return { held: true as const, reason };
}

/** Move every deal whose window has closed onto Kamron's review list. Safe to run more than once. */
export async function sweepExpiredDeals(db: PortalDb, now = new Date()) {
  const [rows, draftRows] = await Promise.all([
    db.select().from(deals),
    db.select({ dealId: drafts.dealId, status: drafts.status }).from(drafts),
  ]);
  const counts = new Map<string, number>();
  for (const draft of draftRows) {
    if (draft.status === "uploading") continue;
    counts.set(draft.dealId, (counts.get(draft.dealId) ?? 0) + 1);
  }
  let moved = 0;
  for (const row of rows) {
    const reason = expiryReason(toWindow(row, counts.get(row.id) ?? 0), now);
    if (!reason) continue;
    await holdForWindowReview(db, row, reason, now);
    moved += 1;
  }
  return moved;
}

export async function refreshDealWindow(db: PortalDb, dealId: string, now = new Date(), options?: { whenShown?: boolean }) {
  const row = await loadDeal(db, dealId);
  if (!row) return { held: false as const, reason: null };
  if (row.deadlineReview === "pending" || row.deadlineReview === "archived") {
    return { held: row.deadlineReview === "pending", reason: row.expiryReason };
  }
  const view = toWindow(row, await submittedDrafts(db, dealId));
  if (options?.whenShown) view.visibleToCreator = true;
  const reason = expiryReason(view, now);
  if (!reason) return { held: false as const, reason: null };
  await holdForWindowReview(db, row, reason, now);
  return { held: true as const, reason };
}

/** Block a creator upload when the deal is in review, archived, or its window just closed. */
export async function blockCreatorUpload(db: PortalDb, dealId: string) {
  const row = await loadDeal(db, dealId);
  if (!row) return null;
  if (row.deadlineReview === "archived") {
    return { status: 403 as const, error: "This deal was archived. Kamron has to open it again before you can upload." };
  }
  if (row.deadlineReview === "pending") {
    return { status: 403 as const, error: "This deal is with Kamron until he sets a new date or open posting." };
  }
  if (!row.postingFlexible) {
    const closed = await refreshDealWindow(db, dealId);
    if (closed.held) {
      return { status: 403 as const, error: "This deal is with Kamron until he sets a new date or open posting." };
    }
  }
  return null;
}

function postedTooEarly(deal: typeof deals.$inferSelect) {
  if (deal.status === "paid" || deal.workflowStage === "paid" || deal.workflowStage === "payment_pending") return false;
  return deal.status === "delivered" || deal.workflowStage === "scheduled_posted";
}

async function reopenStage(db: PortalDb, deal: typeof deals.$inferSelect, actorEmail: string) {
  if (!postedTooEarly(deal)) return { ok: true as const };
  return setDealStage(db, {
    dealId: deal.id,
    toStage: "draft_due",
    actorEmail,
    actorRole: "admin",
    note: "Reopened so the next video can be uploaded.",
  });
}

const REOPEN_CLEAR = {
  deadlineReview: "clear",
  expiredAt: null,
  expiryReason: null,
  proposedPostDate: null,
  proposedFlexible: false,
  archivedAt: null,
  visibleToCreator: true,
  uploadEnabled: true,
};

export async function reopenDealWithDate(
  db: PortalDb,
  input: { dealId: string; actorRole: string; actorEmail: string; postDate: string },
) {
  if (input.actorRole !== "admin") return ownerOnly();
  const deal = await loadDeal(db, input.dealId);
  if (!deal) return { ok: false as const, status: 404, error: "Deal not found." };
  const postDate = input.postDate.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(postDate) || isFakeCalendarDay(postDate)) {
    return { ok: false as const, status: 400, error: "Use a date like 2026-11-20." };
  }
  const due = uploadDueDate(postDate);
  const today = agencyCalendarDay();
  if (!due || due < today) {
    return { ok: false as const, status: 400, error: "Pick a post date at least 3 days out, or turn on open posting." };
  }
  const moved = await reopenStage(db, deal, input.actorEmail);
  if (!moved.ok) return moved;
  const timestamp = nowIso();
  await db.update(deals).set({
    ...REOPEN_CLEAR,
    postDate,
    postingFlexible: false,
    updatedAt: timestamp,
  }).where(eq(deals.id, deal.id));
  await noteWindow(db, deal.id, `Post date is ${postDate}. You can upload.`, timestamp);
  return { ok: true as const };
}

export async function reopenDealFlexible(
  db: PortalDb,
  input: { dealId: string; actorRole: string; actorEmail: string },
) {
  if (input.actorRole !== "admin") return ownerOnly();
  const deal = await loadDeal(db, input.dealId);
  if (!deal) return { ok: false as const, status: 404, error: "Deal not found." };
  const moved = await reopenStage(db, deal, input.actorEmail);
  if (!moved.ok) return moved;
  const timestamp = nowIso();
  await db.update(deals).set({
    ...REOPEN_CLEAR,
    postingFlexible: true,
    updatedAt: timestamp,
  }).where(eq(deals.id, deal.id));
  await noteWindow(db, deal.id, "Open posting is on. You can upload on your own time.", timestamp);
  return { ok: true as const };
}

export async function archiveDeal(
  db: PortalDb,
  input: { dealId: string; actorRole: string },
) {
  if (input.actorRole !== "admin" && input.actorRole !== "bot") return ownerOnly();
  const deal = await loadDeal(db, input.dealId);
  if (!deal) return { ok: false as const, status: 404, error: "Deal not found." };
  const timestamp = nowIso();
  if (deal.deadlineReview === "archived" && !deal.visibleToCreator && !deal.uploadEnabled) {
    return { ok: true as const, changed: false };
  }
  await db.update(deals).set({
    deadlineReview: "archived",
    visibleToCreator: false,
    uploadEnabled: false,
    postingFlexible: false,
    archivedAt: deal.archivedAt ?? timestamp,
    updatedAt: timestamp,
  }).where(eq(deals.id, deal.id));
  return { ok: true as const, changed: true };
}

export function botWantsReopen(body: Record<string, unknown>) {
  if (body.archive === true) return false;
  if (typeof body.postDate === "string" && body.postDate.trim()) return true;
  if (body.visibleToCreator === true) return true;
  if (body.uploadEnabled === true) return true;
  if (body.postingFlexible === true || body.flexible === true) return true;
  return false;
}

/** A bot reschedule of a closed deal waits for Kamron. The creator does not see it yet. */
export async function routeBotReopen(db: PortalDb, dealId: string, body: Record<string, unknown>) {
  const deal = await loadDeal(db, dealId);
  if (!deal) return { status: 404 as const, body: { error: "Deal not found." } };
  const proposed = typeof body.postDate === "string" ? body.postDate.trim() : "";
  if (proposed && isFakeCalendarDay(proposed)) {
    return { status: 400 as const, body: { error: "postDate must be a real day like 2026-11-20." } };
  }
  const timestamp = nowIso();
  const reason = deal.expiryReason
    ?? expiryReason({ ...toWindow(deal, await submittedDrafts(db, dealId)), deadlineReview: "clear" })
    ?? "post_window_passed";
  await db.update(deals).set({
    deadlineReview: "pending",
    visibleToCreator: false,
    uploadEnabled: false,
    expiredAt: deal.expiredAt ?? timestamp,
    expiryReason: EXPIRY_REASONS.includes(reason as ExpiryReason) ? reason : "post_window_passed",
    proposedPostDate: proposed || deal.proposedPostDate,
    proposedFlexible: body.postingFlexible === true || body.flexible === true ? true : deal.proposedFlexible,
    archivedAt: null,
    updatedAt: timestamp,
  }).where(eq(deals.id, deal.id));
  const saved = await loadDeal(db, deal.id);
  return {
    status: 200 as const,
    body: {
      id: deal.id,
      routedToAdminReview: true,
      visibleToCreator: false,
      uploadEnabled: false,
      deadlineReview: "pending",
      expiryReason: saved?.expiryReason ?? reason,
      proposedPostDate: saved?.proposedPostDate ?? null,
      workflowStage: saved?.workflowStage ?? deal.workflowStage,
      status: saved?.status ?? deal.status,
    },
  };
}

export async function dealNeedsAdminReopen(db: PortalDb, dealId: string, now = new Date()) {
  const deal = await loadDeal(db, dealId);
  if (!deal) return false;
  if (deal.deadlineReview === "pending" || deal.deadlineReview === "archived") return true;
  const reason = expiryReason(toWindow(deal, await submittedDrafts(db, dealId)), now);
  return Boolean(reason);
}

export async function listWindowReviews(db: PortalDb) {
  const [rows, people] = await Promise.all([
    db.select().from(deals).where(eq(deals.deadlineReview, "pending")),
    db.select({ id: creators.id, name: creators.name }).from(creators),
  ]);
  const names = new Map(people.map((person) => [person.id, person.name]));
  return rows
    .sort((left, right) => left.brand.localeCompare(right.brand))
    .map((row) => ({
      id: row.id,
      brand: row.brand,
      creatorId: row.creatorId,
      creatorName: names.get(row.creatorId) ?? "Creator",
      workflowStage: row.workflowStage,
      postDate: row.postDate,
      uploadEnabled: row.uploadEnabled,
      expiryReason: row.expiryReason,
      proposedPostDate: row.proposedPostDate,
      proposedFlexible: row.proposedFlexible,
    }));
}

export function windowFilter(value: string | null) {
  if (!value || value === "all") return "all" as const;
  if (value === "expired" || value === "review" || value === "active" || value === "archived") return value;
  return null;
}
