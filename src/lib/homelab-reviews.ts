import { and, desc, eq } from "drizzle-orm";
import type { PortalDb } from "@/db";
import { homelabJobs, homelabReviews } from "@/db/schema";
import { nowIso, parseJson } from "./format";
import { enqueueHomelabJob } from "./homelab-jobs";
import { handoffClipToTikTokDrafts } from "./homelab-tiktok-draft";
import type { Viewer } from "./types";

export const HOMELAB_REVIEW_DECISIONS = ["approve", "request_changes", "send_to_tiktok_drafts"] as const;
export type HomelabReviewDecision = (typeof HOMELAB_REVIEW_DECISIONS)[number];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isDecision(value: unknown): value is HomelabReviewDecision {
  return typeof value === "string" && (HOMELAB_REVIEW_DECISIONS as readonly string[]).includes(value);
}

export function publicReview(row: typeof homelabReviews.$inferSelect) {
  return {
    id: row.id,
    creatorId: row.creatorId,
    renderJobId: row.renderJobId,
    scoreJobId: row.scoreJobId,
    sourceKey: row.sourceKey,
    outputKey: row.outputKey,
    scoreReport: row.scoreReportJson ? parseJson(row.scoreReportJson, null) : null,
    status: row.status,
    decision: row.decision,
    notes: row.notes,
    rating: row.rating,
    tiktokPublishId: row.tiktokPublishId,
    autoPost: false as const,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function listHomelabReviews(db: PortalDb, creatorId: string | null) {
  const rows = creatorId
    ? await db.select().from(homelabReviews).where(and(eq(homelabReviews.creatorId, creatorId), eq(homelabReviews.status, "pending"))).orderBy(desc(homelabReviews.createdAt))
    : await db.select().from(homelabReviews).where(eq(homelabReviews.status, "pending")).orderBy(desc(homelabReviews.createdAt));
  return { status: 200, body: { reviews: rows.map(publicReview) } };
}

export async function decideHomelabReview(
  db: PortalDb,
  reviewId: string,
  body: unknown,
  viewer: Viewer | null,
  request: Request,
) {
  if (!isRecord(body) || !isDecision(body.decision)) {
    return { status: 400, body: { error: "decision must be approve, request_changes, or send_to_tiktok_drafts." } };
  }
  const rows = await db.select().from(homelabReviews).where(eq(homelabReviews.id, reviewId));
  const review = rows[0];
  if (!review) return { status: 404, body: { error: "Review not found." } };
  if (viewer?.role === "creator" && viewer.creatorId !== review.creatorId) {
    return { status: 403, body: { error: "You can only review your own clips." } };
  }
  if (review.status !== "pending") {
    return { status: 409, body: { error: "This clip already has a decision." } };
  }
  const render = (await db.select().from(homelabJobs).where(eq(homelabJobs.id, review.renderJobId)))[0];
  if (!render || render.autoPost) {
    return { status: 400, body: { error: "autoPost must be false before a review decision." } };
  }
  const notes = typeof body.notes === "string" ? body.notes.trim() : null;
  const rating = typeof body.rating === "number" && Number.isFinite(body.rating)
    ? Math.min(5, Math.max(1, Math.trunc(body.rating)))
    : null;
  let tiktokPublishId: string | null = null;
  if (body.decision === "send_to_tiktok_drafts") {
    const handoff = await handoffClipToTikTokDrafts({
      request,
      outputKey: review.outputKey,
      autoPost: false,
    });
    if (!handoff.ok) return { status: handoff.status, body: { error: handoff.error } };
    tiktokPublishId = handoff.publishId;
  }
  const status = body.decision === "approve"
    ? "approved"
    : body.decision === "request_changes"
      ? "changes_requested"
      : "sent_to_tiktok";
  const timestamp = nowIso();
  await db.update(homelabReviews).set({
    status,
    decision: body.decision,
    notes,
    rating,
    tiktokPublishId,
    autoPost: false,
    updatedAt: timestamp,
  }).where(eq(homelabReviews.id, reviewId));
  const learned = await enqueueHomelabJob(db, {
    type: "style_learn",
    creatorId: review.creatorId,
    sourceKey: review.outputKey,
    params: {
      autoPost: false,
      reviewId: review.id,
      decision: body.decision,
      notes,
      rating,
      renderJobId: review.renderJobId,
      scoreJobId: review.scoreJobId,
    },
  });
  const updated = (await db.select().from(homelabReviews).where(eq(homelabReviews.id, reviewId)))[0]!;
  return {
    status: 200,
    body: {
      review: publicReview(updated),
      styleLearnJob: learned.status < 300 ? (learned.body as { job: unknown }).job : null,
      autoPost: false as const,
    },
  };
}
