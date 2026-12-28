import { and, desc, eq, inArray, lte, or } from "drizzle-orm";
import type { PortalDb } from "@/db";
import { homelabJobs, homelabReviews, homelabStyleProfiles, homelabWorkers } from "@/db/schema";
import { nowIso, parseJson } from "./format";
import { isSafeHomelabKey } from "./homelab-r2";

export const HOMELAB_JOB_TYPES = ["render_v2", "score_clip", "style_learn"] as const;
export const HOMELAB_JOB_STATES = ["queued", "claimed", "running", "completed", "failed", "canceled"] as const;
export type HomelabJobType = (typeof HOMELAB_JOB_TYPES)[number];
export type HomelabJobState = (typeof HOMELAB_JOB_STATES)[number];

export const HOMELAB_LEASE_MS_DEFAULT = 5 * 60 * 1000;
const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_LIST_LIMIT = 50;
const MAX_LIST_LIMIT = 200;
const MAX_POLL_JOBS = 10;

export type HomelabJobRow = typeof homelabJobs.$inferSelect;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isHomelabJobType(value: unknown): value is HomelabJobType {
  return typeof value === "string" && (HOMELAB_JOB_TYPES as readonly string[]).includes(value);
}

export function isHomelabJobState(value: unknown): value is HomelabJobState {
  return typeof value === "string" && (HOMELAB_JOB_STATES as readonly string[]).includes(value);
}

export function homelabLeaseMs() {
  const raw = Number(process.env.HOMELAB_JOB_LEASE_MS);
  if (Number.isFinite(raw) && raw >= 5_000) return Math.floor(raw);
  return HOMELAB_LEASE_MS_DEFAULT;
}

function leaseExpiry(from = Date.now()) {
  return new Date(from + homelabLeaseMs()).toISOString();
}

/** autoPost is always false. Incoming true is ignored. */
export function forceAutoPostFalse<T extends Record<string, unknown>>(params: T) {
  return { ...params, autoPost: false as const };
}

export function publicJob(row: HomelabJobRow) {
  return {
    id: row.id,
    type: row.type,
    status: row.status,
    creatorId: row.creatorId,
    sourceKey: row.sourceKey,
    sourceUrl: row.sourceUrl,
    params: forceAutoPostFalse(parseJson<Record<string, unknown>>(row.paramsJson, {})),
    autoPost: false as const,
    priority: row.priority,
    maxAttempts: row.maxAttempts,
    attempt: row.attempt,
    claimedBy: row.claimedBy,
    claimedAt: row.claimedAt,
    leaseExpiresAt: row.leaseExpiresAt,
    progressPct: row.progressPct,
    message: row.message,
    outputKey: row.outputKey,
    outputSha256: row.outputSha256,
    sizeBytes: row.sizeBytes,
    scoreReport: row.scoreReportJson ? parseJson(row.scoreReportJson, null) : null,
    styleUpdate: row.styleUpdateJson ? parseJson(row.styleUpdateJson, null) : null,
    error: row.error,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function enqueueHomelabJob(db: PortalDb, body: unknown, scopedCreatorId?: string | null) {
  if (!isRecord(body)) return { status: 400, body: { error: "Expected a JSON object." } };
  if (!isHomelabJobType(body.type)) {
    return { status: 400, body: { error: "type must be render_v2, score_clip, or style_learn." } };
  }
  const creatorId = typeof body.creatorId === "string" ? body.creatorId.trim() : "";
  if (!creatorId) return { status: 400, body: { error: "creatorId is required." } };
  if (scopedCreatorId && scopedCreatorId !== creatorId) {
    return { status: 403, body: { error: "You can only enqueue jobs for your own creator account." } };
  }
  if (typeof body.sourceKey !== "string" || !isSafeHomelabKey(body.sourceKey)) {
    return { status: 400, body: { error: "sourceKey must be a safe homelab/ or creators/ object key." } };
  }
  const params = isRecord(body.params) ? forceAutoPostFalse(body.params) : { autoPost: false as const };
  const priority = typeof body.priority === "number" && Number.isFinite(body.priority) ? Math.trunc(body.priority) : 0;
  const maxAttempts = typeof body.maxAttempts === "number" && Number.isFinite(body.maxAttempts)
    ? Math.min(10, Math.max(1, Math.trunc(body.maxAttempts)))
    : DEFAULT_MAX_ATTEMPTS;
  const timestamp = nowIso();
  const id = crypto.randomUUID();
  await db.insert(homelabJobs).values({
    id,
    type: body.type,
    status: "queued",
    creatorId,
    sourceKey: body.sourceKey.trim(),
    sourceUrl: typeof body.sourceUrl === "string" ? body.sourceUrl.trim() || null : null,
    paramsJson: JSON.stringify(params),
    autoPost: false,
    priority,
    maxAttempts,
    attempt: 0,
    createdAt: timestamp,
    updatedAt: timestamp,
  });
  const rows = await db.select().from(homelabJobs).where(eq(homelabJobs.id, id));
  return { status: 201, body: { job: publicJob(rows[0]!) } };
}

export async function listHomelabJobs(
  db: PortalDb,
  filters: { status?: string | null; type?: string | null; creatorId?: string | null; limit?: string | null },
) {
  if (filters.status && !isHomelabJobState(filters.status)) {
    return { status: 400, body: { error: "status is not a known job state." } };
  }
  if (filters.type && !isHomelabJobType(filters.type)) {
    return { status: 400, body: { error: "type is not a known job type." } };
  }
  const limitRaw = Number(filters.limit);
  const limit = Number.isFinite(limitRaw) ? Math.min(MAX_LIST_LIMIT, Math.max(1, Math.trunc(limitRaw))) : DEFAULT_LIST_LIMIT;
  const clauses = [] as ReturnType<typeof eq>[];
  if (filters.status) clauses.push(eq(homelabJobs.status, filters.status));
  if (filters.type) clauses.push(eq(homelabJobs.type, filters.type));
  if (filters.creatorId) clauses.push(eq(homelabJobs.creatorId, filters.creatorId));
  const rows = clauses.length
    ? await db.select().from(homelabJobs).where(and(...clauses)).orderBy(desc(homelabJobs.priority), desc(homelabJobs.createdAt)).limit(limit)
    : await db.select().from(homelabJobs).orderBy(desc(homelabJobs.priority), desc(homelabJobs.createdAt)).limit(limit);
  return { status: 200, body: { jobs: rows.map(publicJob) } };
}

export async function reclaimExpiredHomelabLeases(db: PortalDb, now = nowIso()) {
  const expired = await db.select().from(homelabJobs).where(
    and(
      or(eq(homelabJobs.status, "claimed"), eq(homelabJobs.status, "running")),
      lte(homelabJobs.leaseExpiresAt, now),
    ),
  );
  for (const row of expired) {
    await db.update(homelabJobs).set({
      status: "queued",
      claimedBy: null,
      claimedAt: null,
      leaseExpiresAt: null,
      message: "Lease expired. Job returned to the queue.",
      updatedAt: now,
    }).where(eq(homelabJobs.id, row.id));
  }
  return expired.length;
}

function pollAcceptTypes(body: Record<string, unknown>) {
  const raw = Array.isArray(body.acceptTypes) ? body.acceptTypes : Array.isArray(body.capabilities) ? body.capabilities : [];
  return raw.filter(isHomelabJobType);
}

function bridgeJob(row: HomelabJobRow) {
  const job = publicJob(row);
  return {
    id: job.id,
    type: job.type,
    payload: {
      sourceKey: job.sourceKey,
      sourceUrl: job.sourceUrl,
      params: job.params,
      creatorId: job.creatorId,
      autoPost: false as const,
    },
    timeoutMs: homelabLeaseMs(),
    status: job.status,
    claimedBy: job.claimedBy,
    attempt: job.attempt,
    autoPost: false as const,
  };
}

async function recordWorkerHeartbeat(db: PortalDb, body: Record<string, unknown>, workerId: string, now: string) {
  const acceptTypes = pollAcceptTypes(body);
  const maxJobs = typeof body.maxJobs === "number" && Number.isFinite(body.maxJobs) ? Math.trunc(body.maxJobs) : null;
  const claim = body.claim === false ? false : true;
  const backpressure = body.backpressure === true;
  const reason = typeof body.backpressureReason === "string" ? body.backpressureReason : null;
  const hostMetricsJson = isRecord(body.hostMetrics) ? JSON.stringify(body.hostMetrics) : null;
  const existing = await db.select().from(homelabWorkers).where(eq(homelabWorkers.workerId, workerId));
  const values = {
    lastSeenAt: now,
    backpressure,
    backpressureReason: reason,
    acceptTypesJson: JSON.stringify(acceptTypes),
    claim,
    maxJobs,
    hostMetricsJson,
  };
  if (existing[0]) {
    await db.update(homelabWorkers).set(values).where(eq(homelabWorkers.workerId, workerId));
  } else {
    await db.insert(homelabWorkers).values({ workerId, ...values });
  }
}

export async function pollHomelabJobs(db: PortalDb, body: unknown) {
  if (!isRecord(body) || typeof body.workerId !== "string" || !body.workerId.trim()) {
    return { status: 400, body: { error: "workerId is required." } };
  }
  const workerId = body.workerId.trim();
  const now = nowIso();
  await recordWorkerHeartbeat(db, body, workerId, now);
  const paused = body.claim === false || body.maxJobs === 0 || body.backpressure === true;
  if (paused) {
    return { status: 200, body: { jobs: [] } };
  }
  const capabilities = pollAcceptTypes(body);
  if (capabilities.length === 0) {
    return { status: 400, body: { error: "acceptTypes must include render_v2, score_clip, or style_learn." } };
  }
  const maxJobsRaw = typeof body.maxJobs === "number" ? body.maxJobs : 1;
  const maxJobs = Math.min(MAX_POLL_JOBS, Math.max(1, Math.trunc(maxJobsRaw)));
  await reclaimExpiredHomelabLeases(db, now);
  const queued = await db.select().from(homelabJobs)
    .where(and(eq(homelabJobs.status, "queued"), inArray(homelabJobs.type, capabilities)))
    .orderBy(desc(homelabJobs.priority), homelabJobs.createdAt);
  const claimed = [];
  const hostMetricsJson = isRecord(body.hostMetrics) ? JSON.stringify(body.hostMetrics) : null;
  for (const row of queued) {
    if (claimed.length >= maxJobs) break;
    const nextAttempt = row.attempt + 1;
    await db.update(homelabJobs).set({
      status: "claimed",
      claimedBy: workerId,
      claimedAt: now,
      leaseExpiresAt: leaseExpiry(),
      attempt: nextAttempt,
      hostMetricsJson,
      autoPost: false,
      updatedAt: now,
    }).where(and(eq(homelabJobs.id, row.id), eq(homelabJobs.status, "queued")));
    const updated = (await db.select().from(homelabJobs).where(eq(homelabJobs.id, row.id)))[0];
    if (updated?.status === "claimed" && updated.claimedBy === workerId && updated.attempt === nextAttempt) {
      claimed.push(bridgeJob(updated));
    }
  }
  return { status: 200, body: { jobs: claimed } };
}

async function maybeOpenReview(db: PortalDb, job: HomelabJobRow) {
  if (job.status !== "completed") return;
  if (job.type !== "render_v2" && job.type !== "score_clip") return;
  const renders = job.type === "render_v2"
    ? [job]
    : await db.select().from(homelabJobs).where(and(
      eq(homelabJobs.creatorId, job.creatorId),
      eq(homelabJobs.type, "render_v2"),
      eq(homelabJobs.status, "completed"),
    ));
  const scores = job.type === "score_clip"
    ? [job]
    : await db.select().from(homelabJobs).where(and(
      eq(homelabJobs.creatorId, job.creatorId),
      eq(homelabJobs.type, "score_clip"),
      eq(homelabJobs.status, "completed"),
    ));
  for (const render of renders) {
    if (!render.outputKey) continue;
    const match = scores.find((score) => {
      const params = parseJson<Record<string, unknown>>(score.paramsJson, {});
      if (typeof params.renderJobId === "string") return params.renderJobId === render.id;
      return score.sourceKey === render.outputKey || score.sourceKey === render.sourceKey;
    });
    if (!match) continue;
    const existing = await db.select().from(homelabReviews).where(and(
      eq(homelabReviews.renderJobId, render.id),
      eq(homelabReviews.scoreJobId, match.id),
    ));
    if (existing[0]) continue;
    const timestamp = nowIso();
    await db.insert(homelabReviews).values({
      id: crypto.randomUUID(),
      creatorId: render.creatorId,
      renderJobId: render.id,
      scoreJobId: match.id,
      sourceKey: render.sourceKey,
      outputKey: render.outputKey,
      scoreReportJson: match.scoreReportJson,
      status: "pending",
      autoPost: false,
      createdAt: timestamp,
      updatedAt: timestamp,
    });
  }
}

async function saveStyleProfile(db: PortalDb, creatorId: string, styleUpdate: unknown) {
  if (styleUpdate == null) return;
  const timestamp = nowIso();
  const existing = await db.select().from(homelabStyleProfiles).where(eq(homelabStyleProfiles.creatorId, creatorId));
  const profileJson = JSON.stringify(styleUpdate);
  if (existing[0]) {
    await db.update(homelabStyleProfiles).set({ profileJson, updatedAt: timestamp }).where(eq(homelabStyleProfiles.creatorId, creatorId));
  } else {
    await db.insert(homelabStyleProfiles).values({ creatorId, profileJson, updatedAt: timestamp });
  }
}

const BRIDGE_STATUS_VALUES = ["running", "completed", "failed", "timed_out", "rejected", "claimed", "canceled"] as const;

function statusPayload(body: Record<string, unknown>) {
  const result = isRecord(body.result) ? body.result : {};
  return {
    outputKey: typeof body.outputKey === "string" ? body.outputKey : typeof result.outputKey === "string" ? result.outputKey : undefined,
    outputSha256: typeof body.outputSha256 === "string" ? body.outputSha256 : typeof result.outputSha256 === "string" ? result.outputSha256 : undefined,
    sizeBytes: typeof body.sizeBytes === "number" ? body.sizeBytes : typeof result.sizeBytes === "number" ? result.sizeBytes : undefined,
    scoreReport: body.scoreReport !== undefined ? body.scoreReport : result.scoreReport,
    styleUpdate: body.styleUpdate !== undefined ? body.styleUpdate : result.styleUpdate,
    error: typeof body.error === "string" ? body.error : typeof result.error === "string" ? result.error : undefined,
  };
}

export async function updateHomelabJobStatus(db: PortalDb, jobId: string, body: unknown) {
  if (!isRecord(body) || typeof body.workerId !== "string" || !body.workerId.trim()) {
    return { status: 400, body: { error: "workerId is required." } };
  }
  if (typeof body.status !== "string" || !(BRIDGE_STATUS_VALUES as readonly string[]).includes(body.status) || body.status === "queued") {
    return { status: 400, body: { error: "status must be running, completed, failed, timed_out, or rejected." } };
  }
  const mappedStatus = body.status === "timed_out" ? "failed" : body.status === "rejected" ? "canceled" : body.status;
  const resultFields = statusPayload(body);
  const rows = await db.select().from(homelabJobs).where(eq(homelabJobs.id, jobId));
  const job = rows[0];
  if (!job) return { status: 404, body: { error: "Job not found." } };
  if (job.status === "completed" || job.status === "canceled") {
    return { status: 409, body: { error: "This job is already finished." } };
  }
  if (job.claimedBy && job.claimedBy !== body.workerId.trim()) {
    return { status: 409, body: { error: "This job is claimed by another worker." } };
  }
  const now = nowIso();
  const progressPct = typeof body.progressPct === "number" && Number.isFinite(body.progressPct)
    ? Math.min(100, Math.max(0, Math.trunc(body.progressPct)))
    : job.progressPct;
  const message = typeof body.message === "string" ? body.message : job.message;
  if (mappedStatus === "running" || mappedStatus === "claimed") {
    await db.update(homelabJobs).set({
      status: mappedStatus,
      claimedBy: body.workerId.trim(),
      leaseExpiresAt: leaseExpiry(),
      progressPct,
      message,
      autoPost: false,
      updatedAt: now,
    }).where(eq(homelabJobs.id, jobId));
  } else if (mappedStatus === "completed") {
    const outputKey = typeof resultFields.outputKey === "string" ? resultFields.outputKey.trim() : job.outputKey;
    if (job.type === "render_v2" && (!outputKey || !isSafeHomelabKey(outputKey))) {
      return { status: 400, body: { error: "completed render_v2 jobs need a safe outputKey." } };
    }
    await db.update(homelabJobs).set({
      status: "completed",
      progressPct: progressPct ?? 100,
      message,
      outputKey: outputKey ?? null,
      outputSha256: typeof resultFields.outputSha256 === "string" ? resultFields.outputSha256 : job.outputSha256,
      sizeBytes: typeof resultFields.sizeBytes === "number" ? Math.trunc(resultFields.sizeBytes) : job.sizeBytes,
      scoreReportJson: resultFields.scoreReport !== undefined ? JSON.stringify(resultFields.scoreReport) : job.scoreReportJson,
      styleUpdateJson: resultFields.styleUpdate !== undefined ? JSON.stringify(resultFields.styleUpdate) : job.styleUpdateJson,
      error: null,
      leaseExpiresAt: null,
      autoPost: false,
      updatedAt: now,
    }).where(eq(homelabJobs.id, jobId));
    if (resultFields.styleUpdate !== undefined) await saveStyleProfile(db, job.creatorId, resultFields.styleUpdate);
    const completed = (await db.select().from(homelabJobs).where(eq(homelabJobs.id, jobId)))[0]!;
    await maybeOpenReview(db, completed);
  } else if (mappedStatus === "canceled") {
    await db.update(homelabJobs).set({
      status: "canceled",
      message: body.status === "rejected" ? (message || "Worker rejected the job.") : message,
      error: typeof resultFields.error === "string" ? resultFields.error : job.error,
      leaseExpiresAt: null,
      autoPost: false,
      updatedAt: now,
    }).where(eq(homelabJobs.id, jobId));
  } else {
    const error = typeof resultFields.error === "string"
      ? resultFields.error
      : body.status === "timed_out"
        ? "Worker timed out."
        : "Worker reported a failure.";
    const retry = job.attempt < job.maxAttempts;
    await db.update(homelabJobs).set({
      status: retry ? "queued" : "failed",
      claimedBy: retry ? null : job.claimedBy,
      claimedAt: retry ? null : job.claimedAt,
      leaseExpiresAt: null,
      progressPct,
      message: retry ? `Retry queued after ${body.status === "timed_out" ? "timeout" : "failure"}: ${error}` : message,
      error,
      autoPost: false,
      updatedAt: now,
    }).where(eq(homelabJobs.id, job.id));
  }
  const updated = (await db.select().from(homelabJobs).where(eq(homelabJobs.id, jobId)))[0]!;
  return { status: 200, body: { job: publicJob(updated) } };
}
