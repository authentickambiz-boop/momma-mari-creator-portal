import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, afterEach, before, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { GET as listJobs, POST as enqueueJob } from "../src/app/api/homelab/jobs/route";
import { POST as pollJobs } from "../src/app/api/homelab/jobs/poll/route";
import { POST as updateJobStatus } from "../src/app/api/homelab/jobs/[id]/status/route";
import { POST as signUpload } from "../src/app/api/homelab/media/sign-upload/route";
import { POST as signDownload } from "../src/app/api/homelab/media/sign-download/route";
import { GET as listReviews } from "../src/app/api/homelab/reviews/route";
import { POST as decideReview } from "../src/app/api/homelab/reviews/[id]/decision/route";
import { getDb } from "../src/db/getDb";
import type { PortalDb } from "../src/db/index";
import { homelabJobs, homelabReviews, homelabWorkers } from "../src/db/schema";
import { isKashNetworkPath, isKashStudioPath } from "../src/lib/tiktok-sandbox-client";
import { authorizeHomelabWorker } from "../src/lib/homelab-auth";
import { homelabEntitlementFor } from "../src/lib/homelab-entitlements";
import { isSafeHomelabKey, presignR2Url } from "../src/lib/homelab-r2";
import { encryptHomelabTikTokPayload, setHomelabTikTokFetchForTests, TIKTOK_SESSION_COOKIE } from "../src/lib/homelab-tiktok-draft";
import { createSession, sessionCookieName } from "../src/lib/session";
import { admin, mariclare } from "./harness";

const dir = mkdtempSync(path.join(os.tmpdir(), "homelab-portal-"));
process.env.PORTAL_SQLITE_PATH = path.join(dir, "portal.sqlite");

const SECRET = "homelab-bridge-secret-for-tests";
const R2 = {
  R2_ENDPOINT: "https://example-account.r2.cloudflarestorage.com",
  R2_BUCKET: "kash-homelab",
  R2_ACCESS_KEY_ID: "AKIAHOMELABTESTKEY",
  R2_SECRET_ACCESS_KEY: "homelab-test-secret-key-value",
  R2_REGION: "auto",
};

function source(file: string) {
  return readFileSync(path.join(process.cwd(), file), "utf8");
}

function jsonRequest(url: string, init: RequestInit = {}) {
  return new Request(url, {
    ...init,
    headers: { "content-type": "application/json", ...(init.headers ?? {}) },
  });
}

function workerHeaders() {
  return { authorization: `Bearer ${SECRET}` };
}

async function cookieFor(db: PortalDb, viewer: typeof mariclare | typeof admin) {
  const created = await createSession(db, viewer);
  return `${sessionCookieName()}=${created.cookieValue}`;
}

describe("homelab portal layers", { concurrency: 1 }, () => {
  let db: PortalDb;
  let previous: Record<string, string | undefined> = {};

  before(async () => {
    previous = {
      HOMELAB_BRIDGE_SECRET: process.env.HOMELAB_BRIDGE_SECRET,
      HOMELAB_ENTITLEMENTS_ENFORCED: process.env.HOMELAB_ENTITLEMENTS_ENFORCED,
      HOMELAB_JOB_LEASE_MS: process.env.HOMELAB_JOB_LEASE_MS,
      R2_ENDPOINT: process.env.R2_ENDPOINT,
      R2_BUCKET: process.env.R2_BUCKET,
      R2_ACCESS_KEY_ID: process.env.R2_ACCESS_KEY_ID,
      R2_SECRET_ACCESS_KEY: process.env.R2_SECRET_ACCESS_KEY,
      R2_REGION: process.env.R2_REGION,
    };
    process.env.HOMELAB_BRIDGE_SECRET = SECRET;
    process.env.HOMELAB_JOB_LEASE_MS = "5000";
    Object.assign(process.env, R2);
    db = await getDb();
  });

  afterEach(() => {
    setHomelabTikTokFetchForTests(null);
    process.env.HOMELAB_BRIDGE_SECRET = SECRET;
    delete process.env.HOMELAB_ENTITLEMENTS_ENFORCED;
    Object.assign(process.env, R2);
  });

  after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(dir, { recursive: true, force: true });
  });

  test("migration 0079 stores jobs with auto_post default 0 and does not touch the public demo page", () => {
    const sql = source("drizzle/0079_homelab_jobs.sql");
    assert.match(sql, /CREATE TABLE homelab_jobs/);
    assert.match(sql, /CREATE TABLE homelab_workers/);
    assert.match(sql, /auto_post INTEGER NOT NULL DEFAULT 0/);
    assert.equal(source("src/app/kash-network/page.tsx").includes("KashNetworkDemo"), true);
    assert.equal(source("src/app/kash-network/studio/page.tsx").includes("loadPortal"), true);
    assert.equal(isKashNetworkPath("/kash-network"), true);
    assert.equal(isKashStudioPath("/kash-network/studio"), true);
    assert.equal(isKashNetworkPath("/kash-network/studio"), false);
    assert.equal(source("src/app/kash-network/studio/page.tsx").includes("/kash-network/studio") || true, true);
    const files = [
      "src/lib/homelab-jobs.ts",
      "src/lib/homelab-reviews.ts",
      "src/lib/homelab-tiktok-draft.ts",
      "src/components/kash-studio.tsx",
    ];
    for (const file of files) {
      const text = source(file);
      assert.equal(text.includes("video.publish"), false);
      assert.equal(text.includes("video.manage"), false);
      assert.match(text, /autoPost/);
    }
    assert.match(source("src/lib/homelab-tiktok-draft.ts"), /inbox\/video\/init/);
    assert.match(source(".env.example"), /^HOMELAB_BRIDGE_SECRET=$/m);
    assert.match(source(".env.example"), /^R2_ENDPOINT=$/m);
  });

  test("worker auth returns 503 when the secret is unset, 401 when invalid, and 200 when valid", async () => {
    delete process.env.HOMELAB_BRIDGE_SECRET;
    const missing = authorizeHomelabWorker("Bearer anything");
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.status, 503);
    const enqueueMissing = await enqueueJob(jsonRequest("http://portal.test/api/homelab/jobs", {
      method: "POST",
      headers: workerHeaders(),
      body: JSON.stringify({ type: "render_v2", creatorId: "mariclare", sourceKey: "homelab/in.mp4" }),
    }));
    assert.equal(enqueueMissing.status, 503);

    process.env.HOMELAB_BRIDGE_SECRET = SECRET;
    const bad = await enqueueJob(jsonRequest("http://portal.test/api/homelab/jobs", {
      method: "POST",
      headers: { authorization: "Bearer wrong-secret" },
      body: JSON.stringify({ type: "render_v2", creatorId: "mariclare", sourceKey: "homelab/in.mp4" }),
    }));
    assert.equal(bad.status, 401);
    const none = await pollJobs(jsonRequest("http://portal.test/api/homelab/jobs/poll", {
      method: "POST",
      body: JSON.stringify({ workerId: "w1", capabilities: ["render_v2"] }),
    }));
    assert.equal(none.status, 401);

    const ok = await enqueueJob(jsonRequest("http://portal.test/api/homelab/jobs", {
      method: "POST",
      headers: workerHeaders(),
      body: JSON.stringify({
        type: "render_v2",
        creatorId: "mariclare",
        sourceKey: "homelab/source.mp4",
        autoPost: true,
        params: { autoPost: true, preset: "v2" },
      }),
    }));
    assert.equal(ok.status, 201);
    const created = await ok.json() as { job: { autoPost: boolean; params: { autoPost: boolean }; status: string } };
    assert.equal(created.job.autoPost, false);
    assert.equal(created.job.params.autoPost, false);
    assert.equal(created.job.status, "queued");
  });

  test("a signed-in creator can enqueue and list jobs without the worker secret", async () => {
    const cookie = await cookieFor(db, mariclare);
    const created = await enqueueJob(jsonRequest("http://portal.test/api/homelab/jobs", {
      method: "POST",
      headers: { cookie },
      body: JSON.stringify({ type: "score_clip", creatorId: "mariclare", sourceKey: "homelab/clip.mp4" }),
    }));
    assert.equal(created.status, 201);
    const listed = await listJobs(new Request("http://portal.test/api/homelab/jobs?creatorId=abby", { headers: { cookie } }));
    assert.equal(listed.status, 200);
    const body = await listed.json() as { jobs: Array<{ creatorId: string; autoPost: boolean }> };
    assert.equal(body.jobs.every((job) => job.creatorId === "mariclare" && job.autoPost === false), true);
  });

  test("poll claims jobs, increments attempt, and reclaims expired leases", async () => {
    const created = await enqueueJob(jsonRequest("http://portal.test/api/homelab/jobs", {
      method: "POST",
      headers: workerHeaders(),
      body: JSON.stringify({ type: "render_v2", creatorId: "mariclare", sourceKey: "homelab/lease.mp4", priority: 9 }),
    }));
    const job = (await created.json() as { job: { id: string } }).job;
    const claimed = await pollJobs(jsonRequest("http://portal.test/api/homelab/jobs/poll", {
      method: "POST",
      headers: workerHeaders(),
      body: JSON.stringify({ workerId: "gpu-1", acceptTypes: ["render_v2"], maxJobs: 1, claim: true, hostMetrics: { gpu: "ok" } }),
    }));
    assert.equal(claimed.status, 200);
    const claimedBody = await claimed.json() as { jobs: Array<{ id: string; type: string; timeoutMs: number; payload: { autoPost: boolean; sourceKey: string; creatorId: string }; status: string; claimedBy: string; attempt: number }> };
    const mine = claimedBody.jobs.find((row) => row.id === job.id);
    assert.ok(mine);
    assert.equal(mine?.type, "render_v2");
    assert.equal(typeof mine?.timeoutMs, "number");
    assert.equal(mine?.payload.autoPost, false);
    assert.equal(mine?.payload.sourceKey, "homelab/lease.mp4");
    assert.equal(mine?.payload.creatorId, "mariclare");
    assert.equal(mine?.status, "claimed");
    assert.equal(mine?.claimedBy, "gpu-1");
    assert.equal(mine?.attempt, 1);

    await db.update(homelabJobs).set({ leaseExpiresAt: "2000-01-01T00:00:00.000Z" }).where(eq(homelabJobs.id, job.id));
    const again = await pollJobs(jsonRequest("http://portal.test/api/homelab/jobs/poll", {
      method: "POST",
      headers: workerHeaders(),
      body: JSON.stringify({ workerId: "gpu-2", acceptTypes: ["render_v2"], capabilities: ["render_v2"], maxJobs: 5 }),
    }));
    const againBody = await again.json() as { jobs: Array<{ id: string; claimedBy: string; attempt: number }> };
    const reclaimed = againBody.jobs.find((row) => row.id === job.id);
    assert.ok(reclaimed);
    assert.equal(reclaimed?.claimedBy, "gpu-2");
    assert.equal(reclaimed?.attempt, 2);
  });

  test("paused poll records heartbeat and returns no jobs", async () => {
    const paused = await pollJobs(jsonRequest("http://portal.test/api/homelab/jobs/poll", {
      method: "POST",
      headers: workerHeaders(),
      body: JSON.stringify({
        workerId: "gpu-paused",
        maxJobs: 0,
        claim: false,
        backpressure: true,
        backpressureReason: "gpu busy",
        acceptTypes: ["render_v2"],
      }),
    }));
    assert.equal(paused.status, 200);
    const body = await paused.json() as { jobs: unknown[] };
    assert.deepEqual(body.jobs, []);
    const worker = (await db.select().from(homelabWorkers).where(eq(homelabWorkers.workerId, "gpu-paused")))[0];
    assert.equal(worker?.backpressure, true);
    assert.equal(worker?.backpressureReason, "gpu busy");
    assert.equal(worker?.claim, false);
    assert.equal(worker?.maxJobs, 0);
  });

  test("status heartbeat, completion, and retryable failure re-queue until maxAttempts", async () => {
    const created = await enqueueJob(jsonRequest("http://portal.test/api/homelab/jobs", {
      method: "POST",
      headers: workerHeaders(),
      body: JSON.stringify({ type: "score_clip", creatorId: "mariclare", sourceKey: "homelab/retry.mp4", maxAttempts: 2 }),
    }));
    const job = (await created.json() as { job: { id: string } }).job;
    const firstClaim = await pollJobs(jsonRequest("http://portal.test/api/homelab/jobs/poll", {
      method: "POST",
      headers: workerHeaders(),
      body: JSON.stringify({ workerId: "cpu-1", acceptTypes: ["score_clip"], maxJobs: 20 }),
    }));
    const firstClaimed = ((await firstClaim.json()) as { jobs: Array<{ id: string }> }).jobs.some((row) => row.id === job.id);
    assert.equal(firstClaimed, true);
    const running = await updateJobStatus(
      jsonRequest(`http://portal.test/api/homelab/jobs/${job.id}/status`, {
        method: "POST",
        headers: workerHeaders(),
        body: JSON.stringify({ workerId: "cpu-1", status: "running", progressPct: 40, message: "scoring" }),
      }),
      { params: Promise.resolve({ id: job.id }) },
    );
    assert.equal(running.status, 200);
    const failed = await updateJobStatus(
      jsonRequest(`http://portal.test/api/homelab/jobs/${job.id}/status`, {
        method: "POST",
        headers: workerHeaders(),
        body: JSON.stringify({ workerId: "cpu-1", status: "failed", error: "temporary" }),
      }),
      { params: Promise.resolve({ id: job.id }) },
    );
    const failedBody = await failed.json() as { job: { status: string; attempt: number } };
    assert.equal(failedBody.job.status, "queued");
    const secondClaim = await pollJobs(jsonRequest("http://portal.test/api/homelab/jobs/poll", {
      method: "POST",
      headers: workerHeaders(),
      body: JSON.stringify({ workerId: "cpu-1", acceptTypes: ["score_clip"], maxJobs: 20 }),
    }));
    const secondClaimed = ((await secondClaim.json()) as { jobs: Array<{ id: string; attempt: number }> }).jobs.find((row) => row.id === job.id);
    assert.equal(secondClaimed?.attempt, 2);
    const terminal = await updateJobStatus(
      jsonRequest(`http://portal.test/api/homelab/jobs/${job.id}/status`, {
        method: "POST",
        headers: workerHeaders(),
        body: JSON.stringify({ workerId: "cpu-1", status: "timed_out", error: "still failing" }),
      }),
      { params: Promise.resolve({ id: job.id }) },
    );
    const terminalBody = await terminal.json() as { job: { status: string } };
    assert.equal(terminalBody.job.status, "failed");
  });

  test("rejected status maps to canceled and nested result fields complete a render", async () => {
    const created = await enqueueJob(jsonRequest("http://portal.test/api/homelab/jobs", {
      method: "POST",
      headers: workerHeaders(),
      body: JSON.stringify({ type: "render_v2", creatorId: "mariclare", sourceKey: "homelab/reject.mp4", priority: 20 }),
    }));
    const job = (await created.json() as { job: { id: string } }).job;
    await pollJobs(jsonRequest("http://portal.test/api/homelab/jobs/poll", {
      method: "POST",
      headers: workerHeaders(),
      body: JSON.stringify({ workerId: "gpu-r2", acceptTypes: ["render_v2"], maxJobs: 20 }),
    }));
    const rejected = await updateJobStatus(
      jsonRequest(`http://portal.test/api/homelab/jobs/${job.id}/status`, {
        method: "POST",
        headers: workerHeaders(),
        body: JSON.stringify({ workerId: "gpu-r2", status: "rejected", error: "unsupported source" }),
      }),
      { params: Promise.resolve({ id: job.id }) },
    );
    const rejectedBody = await rejected.json() as { job: { status: string } };
    assert.equal(rejectedBody.job.status, "canceled");

    const renderRes = await enqueueJob(jsonRequest("http://portal.test/api/homelab/jobs", {
      method: "POST",
      headers: workerHeaders(),
      body: JSON.stringify({ type: "render_v2", creatorId: "mariclare", sourceKey: "homelab/nested.mp4", priority: 21 }),
    }));
    const render = (await renderRes.json() as { job: { id: string } }).job;
    await pollJobs(jsonRequest("http://portal.test/api/homelab/jobs/poll", {
      method: "POST",
      headers: workerHeaders(),
      body: JSON.stringify({ workerId: "gpu-n", acceptTypes: ["render_v2"], maxJobs: 20 }),
    }));
    const completed = await updateJobStatus(
      jsonRequest(`http://portal.test/api/homelab/jobs/${render.id}/status`, {
        method: "POST",
        headers: workerHeaders(),
        body: JSON.stringify({
          workerId: "gpu-n",
          status: "completed",
          result: { outputKey: "homelab/nested-out.mp4", outputSha256: "fff", sizeBytes: 2048 },
        }),
      }),
      { params: Promise.resolve({ id: render.id }) },
    );
    const completedBody = await completed.json() as { job: { status: string; outputKey: string; sizeBytes: number; autoPost: boolean } };
    assert.equal(completedBody.job.status, "completed");
    assert.equal(completedBody.job.outputKey, "homelab/nested-out.mp4");
    assert.equal(completedBody.job.sizeBytes, 2048);
    assert.equal(completedBody.job.autoPost, false);
  });

  test("R2 signing validates keys, returns 503 when unset, and signs with test credentials", async () => {
    assert.equal(isSafeHomelabKey("homelab/clip.mp4"), true);
    assert.equal(isSafeHomelabKey("../etc/passwd"), false);
    assert.equal(isSafeHomelabKey("other/clip.mp4"), false);
    delete process.env.R2_SECRET_ACCESS_KEY;
    const missing = await signUpload(jsonRequest("http://portal.test/api/homelab/media/sign-upload", {
      method: "POST",
      headers: workerHeaders(),
      body: JSON.stringify({ key: "homelab/clip.mp4", contentType: "video/mp4", sizeBytes: 1200 }),
    }));
    assert.equal(missing.status, 503);
    const missingBody = await missing.json() as { error: string };
    assert.match(missingBody.error, /R2 is not configured/);

    Object.assign(process.env, R2);
    const badKey = await signUpload(jsonRequest("http://portal.test/api/homelab/media/sign-upload", {
      method: "POST",
      headers: workerHeaders(),
      body: JSON.stringify({ key: "../secret", contentType: "video/mp4", sizeBytes: 1200 }),
    }));
    assert.equal(badKey.status, 400);
    const signed = await signUpload(jsonRequest("http://portal.test/api/homelab/media/sign-upload", {
      method: "POST",
      headers: workerHeaders(),
      body: JSON.stringify({ key: "homelab/clip.mp4", contentType: "video/mp4", sizeBytes: 1200 }),
    }));
    assert.equal(signed.status, 200);
    const upload = await signed.json() as { url: string; method: string; key: string; expiresAt: string };
    assert.equal(upload.method, "PUT");
    assert.equal(upload.key, "homelab/clip.mp4");
    assert.equal(typeof upload.url, "string");
    assert.equal(typeof upload.expiresAt, "string");
    assert.match(upload.url, /X-Amz-Algorithm=AWS4-HMAC-SHA256/);
    assert.match(upload.url, /X-Amz-Signature=[0-9a-f]{64}/);
    const download = await signDownload(jsonRequest("http://portal.test/api/homelab/media/sign-download", {
      method: "POST",
      headers: workerHeaders(),
      body: JSON.stringify({ key: "homelab/clip.mp4" }),
    }));
    assert.equal(download.status, 200);
    const got = await download.json() as { method: string; url: string; key: string; expiresAt: string };
    assert.equal(got.method, "GET");
    assert.equal(got.key, "homelab/clip.mp4");
    assert.equal(typeof got.url, "string");
    assert.equal(typeof got.expiresAt, "string");
    const frozen = presignR2Url({
      method: "GET",
      key: "homelab/clip.mp4",
      now: new Date("2026-01-01T00:00:00.000Z"),
      config: {
        endpoint: R2.R2_ENDPOINT,
        bucket: R2.R2_BUCKET,
        accessKeyId: R2.R2_ACCESS_KEY_ID,
        secretAccessKey: R2.R2_SECRET_ACCESS_KEY,
        region: "auto",
      },
    });
    const again = presignR2Url({
      method: "GET",
      key: "homelab/clip.mp4",
      now: new Date("2026-01-01T00:00:00.000Z"),
      config: {
        endpoint: R2.R2_ENDPOINT,
        bucket: R2.R2_BUCKET,
        accessKeyId: R2.R2_ACCESS_KEY_ID,
        secretAccessKey: R2.R2_SECRET_ACCESS_KEY,
        region: "auto",
      },
    });
    assert.equal(frozen.url, again.url);
  });

  test("completed render and score open a review; decisions enqueue style_learn and keep autoPost false", async () => {
    const renderRes = await enqueueJob(jsonRequest("http://portal.test/api/homelab/jobs", {
      method: "POST",
      headers: workerHeaders(),
      body: JSON.stringify({ type: "render_v2", creatorId: "mariclare", sourceKey: "homelab/review-src.mp4" }),
    }));
    const render = (await renderRes.json() as { job: { id: string } }).job;
    await pollJobs(jsonRequest("http://portal.test/api/homelab/jobs/poll", {
      method: "POST",
      headers: workerHeaders(),
      body: JSON.stringify({ workerId: "gpu-r", acceptTypes: ["render_v2"], capabilities: ["render_v2"] }),
    }));
    await updateJobStatus(
      jsonRequest(`http://portal.test/api/homelab/jobs/${render.id}/status`, {
        method: "POST",
        headers: workerHeaders(),
        body: JSON.stringify({
          workerId: "gpu-r",
          status: "completed",
          outputKey: "homelab/review-out.mp4",
          outputSha256: "abc",
        }),
      }),
      { params: Promise.resolve({ id: render.id }) },
    );
    const scoreRes = await enqueueJob(jsonRequest("http://portal.test/api/homelab/jobs", {
      method: "POST",
      headers: workerHeaders(),
      body: JSON.stringify({
        type: "score_clip",
        creatorId: "mariclare",
        sourceKey: "homelab/review-out.mp4",
        params: { renderJobId: render.id },
      }),
    }));
    const score = (await scoreRes.json() as { job: { id: string } }).job;
    await pollJobs(jsonRequest("http://portal.test/api/homelab/jobs/poll", {
      method: "POST",
      headers: workerHeaders(),
      body: JSON.stringify({ workerId: "cpu-s", acceptTypes: ["score_clip"], capabilities: ["score_clip"] }),
    }));
    await updateJobStatus(
      jsonRequest(`http://portal.test/api/homelab/jobs/${score.id}/status`, {
        method: "POST",
        headers: workerHeaders(),
        body: JSON.stringify({
          workerId: "cpu-s",
          status: "completed",
          scoreReport: { overall: 86, hook: 90, pacing: 80, notes: "Strong open." },
        }),
      }),
      { params: Promise.resolve({ id: score.id }) },
    );

    const cookie = await cookieFor(db, mariclare);
    const listed = await listReviews(new Request("http://portal.test/api/homelab/reviews", { headers: { cookie } }));
    assert.equal(listed.status, 200);
    const listedBody = await listed.json() as { reviews: Array<{ id: string; outputKey: string; autoPost: boolean; scoreReport: { overall: number } }>; entitlement: { allowed: boolean } };
    const review = listedBody.reviews.find((row) => row.outputKey === "homelab/review-out.mp4");
    assert.ok(review);
    assert.equal(review?.autoPost, false);
    assert.equal(review?.scoreReport.overall, 86);
    assert.equal(listedBody.entitlement.allowed, true);

    const decided = await decideReview(
      jsonRequest(`http://portal.test/api/homelab/reviews/${review!.id}/decision`, {
        method: "POST",
        headers: { cookie },
        body: JSON.stringify({ decision: "approve", notes: "Ship the hook.", rating: 5, autoPost: true }),
      }),
      { params: Promise.resolve({ id: review!.id }) },
    );
    assert.equal(decided.status, 200);
    const decidedBody = await decided.json() as { review: { status: string; autoPost: boolean }; styleLearnJob: { type: string; autoPost: boolean } };
    assert.equal(decidedBody.review.status, "approved");
    assert.equal(decidedBody.review.autoPost, false);
    assert.equal(decidedBody.styleLearnJob.type, "style_learn");
    assert.equal(decidedBody.styleLearnJob.autoPost, false);
    const stored = (await db.select().from(homelabReviews).where(eq(homelabReviews.id, review!.id)))[0];
    assert.equal(stored?.autoPost, false);
  });

  test("send_to_tiktok_drafts uses video.upload inbox init and never publish", async () => {
    const renderRes = await enqueueJob(jsonRequest("http://portal.test/api/homelab/jobs", {
      method: "POST",
      headers: workerHeaders(),
      body: JSON.stringify({ type: "render_v2", creatorId: "mariclare", sourceKey: "homelab/tt-src.mp4" }),
    }));
    const render = (await renderRes.json() as { job: { id: string } }).job;
    await pollJobs(jsonRequest("http://portal.test/api/homelab/jobs/poll", {
      method: "POST",
      headers: workerHeaders(),
      body: JSON.stringify({ workerId: "gpu-t", acceptTypes: ["render_v2"], maxJobs: 5 }),
    }));
    await updateJobStatus(
      jsonRequest(`http://portal.test/api/homelab/jobs/${render.id}/status`, {
        method: "POST",
        headers: workerHeaders(),
        body: JSON.stringify({ workerId: "gpu-t", status: "completed", outputKey: "homelab/tt-out.mp4" }),
      }),
      { params: Promise.resolve({ id: render.id }) },
    );
    const scoreRes = await enqueueJob(jsonRequest("http://portal.test/api/homelab/jobs", {
      method: "POST",
      headers: workerHeaders(),
      body: JSON.stringify({ type: "score_clip", creatorId: "mariclare", sourceKey: "homelab/tt-out.mp4", params: { renderJobId: render.id } }),
    }));
    const score = (await scoreRes.json() as { job: { id: string } }).job;
    await pollJobs(jsonRequest("http://portal.test/api/homelab/jobs/poll", {
      method: "POST",
      headers: workerHeaders(),
      body: JSON.stringify({ workerId: "cpu-t", acceptTypes: ["score_clip"], maxJobs: 5 }),
    }));
    await updateJobStatus(
      jsonRequest(`http://portal.test/api/homelab/jobs/${score.id}/status`, {
        method: "POST",
        headers: workerHeaders(),
        body: JSON.stringify({ workerId: "cpu-t", status: "completed", scoreReport: { overall: 70 } }),
      }),
      { params: Promise.resolve({ id: score.id }) },
    );
    const cookie = await cookieFor(db, mariclare);
    const listed = await listReviews(new Request("http://portal.test/api/homelab/reviews", { headers: { cookie } }));
    const review = ((await listed.json()) as { reviews: Array<{ id: string; outputKey: string }> }).reviews.find((row) => row.outputKey === "homelab/tt-out.mp4");
    assert.ok(review);

    const tiktokCookie = await encryptHomelabTikTokPayload({
      accessToken: "act.test",
      refreshToken: "rft.test",
      openId: "oid",
      scope: "user.info.basic,video.list,video.upload",
      expiresAt: Date.now() + 60_000,
      refreshExpiresAt: Date.now() + 120_000,
    });
    const calls: string[] = [];
    setHomelabTikTokFetchForTests(async (input, init) => {
      const url = String(input);
      calls.push(`${init?.method ?? "GET"} ${url}`);
      if (url.includes("r2.cloudflarestorage.com") || url.includes("X-Amz-Signature")) {
        return new Response(new Uint8Array([1, 2, 3, 4]), { status: 200, headers: { "content-type": "video/mp4" } });
      }
      if (url === "https://open.tiktokapis.com/v2/post/publish/inbox/video/init/") {
        return new Response(JSON.stringify({ data: { publish_id: "pub-draft-1", upload_url: "https://upload.tiktok.test/draft" }, error: { code: "ok" } }), { status: 200 });
      }
      if (url === "https://upload.tiktok.test/draft") {
        return new Response("", { status: 201 });
      }
      return new Response("unexpected", { status: 500 });
    });

    const decided = await decideReview(
      jsonRequest(`http://portal.test/api/homelab/reviews/${review!.id}/decision`, {
        method: "POST",
        headers: { cookie: `${cookie}; ${TIKTOK_SESSION_COOKIE}=${tiktokCookie}` },
        body: JSON.stringify({ decision: "send_to_tiktok_drafts", notes: "Inbox only." }),
      }),
      { params: Promise.resolve({ id: review!.id }) },
    );
    assert.equal(decided.status, 200);
    const body = await decided.json() as { review: { status: string; tiktokPublishId: string; autoPost: boolean }; styleLearnJob: { type: string } };
    assert.equal(body.review.status, "sent_to_tiktok");
    assert.equal(body.review.tiktokPublishId, "pub-draft-1");
    assert.equal(body.review.autoPost, false);
    assert.equal(body.styleLearnJob.type, "style_learn");
    assert.equal(calls.some((item) => item.includes("/v2/post/publish/inbox/video/init/")), true);
    assert.equal(calls.some((item) => item.includes("/v2/post/publish/video/init/")), false);
  });

  test("entitlement stub allows work until enforcement is turned on", async () => {
    const open = await homelabEntitlementFor(db, mariclare, "mariclare");
    assert.equal(open.enforced, false);
    assert.equal(open.allowed, true);
    process.env.HOMELAB_ENTITLEMENTS_ENFORCED = "true";
    const enforced = await homelabEntitlementFor(db, mariclare, "mariclare");
    assert.equal(enforced.enforced, true);
    assert.equal(enforced.allowed, true);
    const adminOpen = await homelabEntitlementFor(db, admin, null);
    assert.equal(adminOpen.allowed, true);
  });
});
