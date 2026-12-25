import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import type { PortalDb } from "../src/db/index";
import { POST as postUploadWebhookTest } from "../src/app/api/bot/upload-webhook/route";
import { receiveDraftChunk } from "../src/lib/draft-upload";
import { upsertDeal } from "../src/lib/bot-api";
import { getDraftRow, insertDraft } from "../src/lib/queries";
import {
  setUploadWebhookFetchForTests,
  setUploadWebhookTimeoutForTests,
  setUploadWebhookWaitUntilForTests,
} from "../src/lib/upload-webhook";
import { mariclare, openTestDb } from "./harness";

type CapturedCall = {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
};

async function readyDeal(db: PortalDb, id: string, draftDue?: string) {
  const created = await upsertDeal(db, {
    id,
    brand: "bld.co",
    creatorId: "mariclare",
    status: "active",
    workflowStage: "draft_due",
    visibleToCreator: true,
    uploadEnabled: true,
    contact: "hello@bld.example",
    ...(draftDue ? { draftDue } : {}),
  });
  assert.equal(created.status, 201);
}

function headerMap(headers: HeadersInit | undefined) {
  const mapped: Record<string, string> = {};
  new Headers(headers).forEach((value, key) => {
    mapped[key.toLowerCase()] = value;
  });
  return mapped;
}

const video = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);

describe("draft upload webhook", { concurrency: 1 }, () => {
  let db: PortalDb;
  let mediaDir = "";
  let previousMediaDir: string | undefined;
  let previousUrl: string | undefined;
  let previousSecret: string | undefined;
  let previousLegacyUrl: string | undefined;
  let previousLegacySecret: string | undefined;
  let previousBaseUrl: string | undefined;
  let calls: CapturedCall[] = [];

  before(async () => {
    previousMediaDir = process.env.DRAFT_MEDIA_DIR;
    previousUrl = process.env.DRAFT_UPLOAD_WEBHOOK_URL;
    previousSecret = process.env.DRAFT_UPLOAD_WEBHOOK_SECRET;
    previousLegacyUrl = process.env.PORTAL_UPLOAD_WEBHOOK_URL;
    previousLegacySecret = process.env.PORTAL_UPLOAD_WEBHOOK_SECRET;
    previousBaseUrl = process.env.APP_BASE_URL;
    mediaDir = await mkdtemp(path.join(tmpdir(), "draft-webhook-"));
    process.env.DRAFT_MEDIA_DIR = mediaDir;
    process.env.APP_BASE_URL = "https://mommamari.com/portal";
    delete process.env.PORTAL_UPLOAD_WEBHOOK_URL;
    delete process.env.PORTAL_UPLOAD_WEBHOOK_SECRET;
    db = openTestDb();
  });

  after(async () => {
    setUploadWebhookFetchForTests(null);
    setUploadWebhookWaitUntilForTests(undefined);
    setUploadWebhookTimeoutForTests(null);
    if (previousMediaDir === undefined) delete process.env.DRAFT_MEDIA_DIR;
    else process.env.DRAFT_MEDIA_DIR = previousMediaDir;
    if (previousUrl === undefined) delete process.env.DRAFT_UPLOAD_WEBHOOK_URL;
    else process.env.DRAFT_UPLOAD_WEBHOOK_URL = previousUrl;
    if (previousSecret === undefined) delete process.env.DRAFT_UPLOAD_WEBHOOK_SECRET;
    else process.env.DRAFT_UPLOAD_WEBHOOK_SECRET = previousSecret;
    if (previousLegacyUrl === undefined) delete process.env.PORTAL_UPLOAD_WEBHOOK_URL;
    else process.env.PORTAL_UPLOAD_WEBHOOK_URL = previousLegacyUrl;
    if (previousLegacySecret === undefined) delete process.env.PORTAL_UPLOAD_WEBHOOK_SECRET;
    else process.env.PORTAL_UPLOAD_WEBHOOK_SECRET = previousLegacySecret;
    if (previousBaseUrl === undefined) delete process.env.APP_BASE_URL;
    else process.env.APP_BASE_URL = previousBaseUrl;
    if (mediaDir) await rm(mediaDir, { recursive: true, force: true });
  });

  function captureFetch(status = 200) {
    calls = [];
    setUploadWebhookFetchForTests(async (input, init) => {
      const bodyText = typeof init?.body === "string" ? init.body : "";
      calls.push({
        url: String(input),
        method: init?.method ?? "GET",
        headers: headerMap(init?.headers),
        body: bodyText ? JSON.parse(bodyText) as Record<string, unknown> : {},
      });
      return new Response("ok", { status });
    });
  }

  async function waitForCalls(count: number, timeoutMs = 1000) {
    const started = Date.now();
    while (calls.length < count && Date.now() - started < timeoutMs) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  async function startUploading(dealId: string, draftId: string, session = "demo://local", draftDue?: string) {
    await readyDeal(db, dealId, draftDue);
    await insertDraft(db, {
      id: draftId,
      dealId,
      version: 1,
      filename: "v1-bld.mp4",
      mimeType: "video/mp4",
      sizeBytes: video.byteLength,
      uploadSessionUrl: session,
      driveFolderId: null,
      gmailThreadId: null,
      status: "uploading",
    });
  }

  test("a finished upload POSTs draft_uploaded with the Bearer secret", async () => {
    process.env.DRAFT_UPLOAD_WEBHOOK_URL = "https://hooks.example/draft-uploaded";
    process.env.DRAFT_UPLOAD_WEBHOOK_SECRET = "upload-webhook-secret";
    captureFetch(200);
    await startUploading("webhook-ok", "webhook-ok-v1", "demo://local", "2026-12-31");
    const uploaded = await receiveDraftChunk(db, mariclare, {
      dealId: "webhook-ok",
      draftId: "webhook-ok-v1",
      rangeHeader: `bytes 0-${video.byteLength - 1}/${video.byteLength}`,
      bytes: video,
    });
    assert.equal(uploaded.status, 200);
    assert.equal(uploaded.body.status, "complete");
    await waitForCalls(1);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.url, "https://hooks.example/draft-uploaded");
    assert.equal(calls[0]?.method, "POST");
    assert.equal(calls[0]?.headers["content-type"], "application/json");
    assert.equal(calls[0]?.headers.authorization, "Bearer upload-webhook-secret");
    assert.equal(calls[0]?.headers["x-webhook-secret"], "upload-webhook-secret");
    const row = await getDraftRow(db, "webhook-ok-v1");
    assert.equal(row?.status, "new");
    assert.deepEqual(calls[0]?.body, {
      event: "draft_uploaded",
      uploadedAt: row?.uploadedAt,
      creatorId: "mariclare",
      creatorName: "MariClare",
      dealId: "webhook-ok",
      brandName: "bld.co",
      dueDate: "2026-12-31",
      draftId: "webhook-ok-v1",
      version: 1,
      fileName: "v1-bld.mp4",
      portalUrl: "https://mommamari.com/portal/deals/webhook-ok",
    });
  });

  test("an unset webhook URL skips the POST and still completes the upload", async () => {
    delete process.env.DRAFT_UPLOAD_WEBHOOK_URL;
    process.env.DRAFT_UPLOAD_WEBHOOK_SECRET = "upload-webhook-secret";
    captureFetch(200);
    await startUploading("webhook-skip", "webhook-skip-v1");
    const uploaded = await receiveDraftChunk(db, mariclare, {
      dealId: "webhook-skip",
      draftId: "webhook-skip-v1",
      rangeHeader: `bytes 0-${video.byteLength - 1}/${video.byteLength}`,
      bytes: video,
    });
    assert.equal(uploaded.status, 200);
    assert.equal(uploaded.body.status, "complete");
    await waitForCalls(1, 50);
    assert.equal(calls.length, 0);
    const row = await getDraftRow(db, "webhook-skip-v1");
    assert.equal(row?.status, "new");
  });

  test("a webhook 500 still returns the successful upload", async () => {
    process.env.DRAFT_UPLOAD_WEBHOOK_URL = "https://hooks.example/draft-uploaded";
    process.env.DRAFT_UPLOAD_WEBHOOK_SECRET = "upload-webhook-secret";
    captureFetch(500);
    await startUploading("webhook-500", "webhook-500-v1");
    const uploaded = await receiveDraftChunk(db, mariclare, {
      dealId: "webhook-500",
      draftId: "webhook-500-v1",
      rangeHeader: `bytes 0-${video.byteLength - 1}/${video.byteLength}`,
      bytes: video,
    });
    assert.equal(uploaded.status, 200);
    assert.equal(uploaded.body.status, "complete");
    await waitForCalls(1);
    assert.equal(calls.length, 1);
    const row = await getDraftRow(db, "webhook-500-v1");
    assert.equal(row?.status, "new");
    assert.equal(row?.driveFileId, "demo-not-uploaded");
  });

  test("a webhook timeout still returns the successful upload", async () => {
    process.env.DRAFT_UPLOAD_WEBHOOK_URL = "https://hooks.example/draft-uploaded";
    process.env.DRAFT_UPLOAD_WEBHOOK_SECRET = "upload-webhook-secret";
    setUploadWebhookTimeoutForTests(40);
    calls = [];
    setUploadWebhookFetchForTests(async (input, init) => {
      calls.push({
        url: String(input),
        method: init?.method ?? "POST",
        headers: headerMap(init?.headers),
        body: {},
      });
      await new Promise<void>((_resolve, reject) => {
        const signal = init?.signal;
        if (!signal) {
          reject(new Error("missing abort signal"));
          return;
        }
        if (signal.aborted) {
          reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
          return;
        }
        signal.addEventListener("abort", () => {
          reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
        });
      });
      return new Response("late", { status: 200 });
    });
    try {
      await startUploading("webhook-timeout", "webhook-timeout-v1");
      const uploaded = await receiveDraftChunk(db, mariclare, {
        dealId: "webhook-timeout",
        draftId: "webhook-timeout-v1",
        rangeHeader: `bytes 0-${video.byteLength - 1}/${video.byteLength}`,
        bytes: video,
      });
      assert.equal(uploaded.status, 200);
      assert.equal(uploaded.body.status, "complete");
      await waitForCalls(1);
      assert.equal(calls.length, 1);
      await new Promise((resolve) => setTimeout(resolve, 80));
      const row = await getDraftRow(db, "webhook-timeout-v1");
      assert.equal(row?.status, "new");
      assert.equal(row?.driveFileId, "demo-not-uploaded");
    } finally {
      setUploadWebhookTimeoutForTests(null);
    }
  });

  test("a rejected webhook POST still returns the successful upload", async () => {
    process.env.DRAFT_UPLOAD_WEBHOOK_URL = "https://hooks.example/draft-uploaded";
    delete process.env.DRAFT_UPLOAD_WEBHOOK_SECRET;
    calls = [];
    setUploadWebhookFetchForTests(async () => {
      calls.push({
        url: "https://hooks.example/draft-uploaded",
        method: "POST",
        headers: {},
        body: {},
      });
      throw new Error("webhook network down");
    });
    await startUploading("webhook-reject", "webhook-reject-v1");
    const uploaded = await receiveDraftChunk(db, mariclare, {
      dealId: "webhook-reject",
      draftId: "webhook-reject-v1",
      rangeHeader: `bytes 0-${video.byteLength - 1}/${video.byteLength}`,
      bytes: video,
    });
    assert.equal(uploaded.status, 200);
    assert.equal(uploaded.body.status, "complete");
    await waitForCalls(1);
    assert.equal(calls.length, 1);
    const row = await getDraftRow(db, "webhook-reject-v1");
    assert.equal(row?.status, "new");
  });

  test("an incomplete chunk does not fire the webhook", async () => {
    process.env.DRAFT_UPLOAD_WEBHOOK_URL = "https://hooks.example/draft-uploaded";
    captureFetch(200);
    const firstChunk = new Uint8Array(256 * 1024);
    const total = firstChunk.byteLength + video.byteLength;
    await readyDeal(db, "webhook-partial");
    await insertDraft(db, {
      id: "webhook-partial-v1",
      dealId: "webhook-partial",
      version: 1,
      filename: "v1-bld.mp4",
      mimeType: "video/mp4",
      sizeBytes: total,
      uploadSessionUrl: "demo://local",
      driveFolderId: null,
      gmailThreadId: null,
      status: "uploading",
    });
    const uploaded = await receiveDraftChunk(db, mariclare, {
      dealId: "webhook-partial",
      draftId: "webhook-partial-v1",
      rangeHeader: `bytes 0-${firstChunk.byteLength - 1}/${total}`,
      bytes: firstChunk,
    });
    assert.equal(uploaded.status, 200);
    assert.equal(uploaded.body.status, "incomplete");
    await waitForCalls(1, 50);
    assert.equal(calls.length, 0);
  });

  test("a finished Drive upload still notifies after the Drive ids are saved", async () => {
    process.env.DRAFT_UPLOAD_WEBHOOK_URL = "https://hooks.example/draft-uploaded";
    process.env.DRAFT_UPLOAD_WEBHOOK_SECRET = "upload-webhook-secret";
    captureFetch(200);
    await startUploading("webhook-drive", "webhook-drive-v1", "https://drive.example/session");
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === "https://drive.example/session") {
        return new Response(JSON.stringify({ id: "drive-file-bld" }), { status: 200 });
      }
      return originalFetch(input, init);
    }) as typeof fetch;
    try {
      const uploaded = await receiveDraftChunk(db, mariclare, {
        dealId: "webhook-drive",
        draftId: "webhook-drive-v1",
        rangeHeader: `bytes 0-${video.byteLength - 1}/${video.byteLength}`,
        bytes: video,
      });
      assert.equal(uploaded.status, 200);
      assert.equal(uploaded.body.status, "complete");
      await waitForCalls(1);
      assert.equal(calls.length, 1);
      assert.equal(calls[0]?.body.event, "draft_uploaded");
      assert.equal(calls[0]?.body.draftId, "webhook-drive-v1");
      assert.equal(calls[0]?.body.fileName, "v1-bld.mp4");
      const row = await getDraftRow(db, "webhook-drive-v1");
      assert.equal(row?.status, "new");
      assert.equal(row?.driveFileId, "drive-file-bld");
      assert.equal(row?.driveFileUrl, "https://drive.google.com/file/d/drive-file-bld/view");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("waitUntil lets the upload finish before the webhook POST", async () => {
    process.env.DRAFT_UPLOAD_WEBHOOK_URL = "https://hooks.example/draft-uploaded";
    process.env.DRAFT_UPLOAD_WEBHOOK_SECRET = "upload-webhook-secret";
    let release: (() => void) | undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    calls = [];
    setUploadWebhookFetchForTests(async (input, init) => {
      await held;
      const bodyText = typeof init?.body === "string" ? init.body : "";
      calls.push({
        url: String(input),
        method: init?.method ?? "GET",
        headers: headerMap(init?.headers),
        body: bodyText ? JSON.parse(bodyText) as Record<string, unknown> : {},
      });
      return new Response("ok", { status: 200 });
    });
    let pending: Promise<unknown> | null = null;
    setUploadWebhookWaitUntilForTests((task) => {
      pending = task;
    });
    try {
      await startUploading("webhook-wait", "webhook-wait-v1");
      const uploaded = await receiveDraftChunk(db, mariclare, {
        dealId: "webhook-wait",
        draftId: "webhook-wait-v1",
        rangeHeader: `bytes 0-${video.byteLength - 1}/${video.byteLength}`,
        bytes: video,
      });
      assert.equal(uploaded.status, 200);
      assert.equal(uploaded.body.status, "complete");
      assert.equal(calls.length, 0);
      release?.();
      await pending;
      assert.equal(calls.length, 1);
      assert.equal(calls[0]?.body.event, "draft_uploaded");
    } finally {
      setUploadWebhookWaitUntilForTests(undefined);
    }
  });

  test("POST /api/bot/upload-webhook requires the bot token", async () => {
    const denied = await postUploadWebhookTest(new Request("http://portal.test/api/bot/upload-webhook", { method: "POST" }));
    assert.equal(denied.status, 401);
  });

  test("POST /api/bot/upload-webhook sends a test event when the URL is set", async () => {
    process.env.DRAFT_UPLOAD_WEBHOOK_URL = "https://hooks.example/draft-uploaded";
    process.env.DRAFT_UPLOAD_WEBHOOK_SECRET = "upload-webhook-secret";
    captureFetch(200);
    const response = await postUploadWebhookTest(new Request("http://portal.test/api/bot/upload-webhook", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.BOT_API_TOKEN}` },
    }));
    assert.equal(response.status, 200);
    const body = await response.json() as { ok: boolean; skipped: boolean };
    assert.equal(body.ok, true);
    assert.equal(body.skipped, false);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.body.event, "draft_uploaded");
    assert.equal(calls[0]?.headers.authorization, "Bearer upload-webhook-secret");
  });
});
