import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import type { PortalDb } from "../src/db/index";
import { GET as getBotErrors } from "../src/app/api/bot/errors/route";
import {
  saveDraftMediaChunk,
  setDraftMediaRuntimeForTests,
  setDraftMediaStoreForTests,
  setDriveMediaOpenerForTests,
  streamDealDraft,
  type DraftObjectStore,
} from "../src/lib/draft-media";
import { receiveDraftChunk, startDraftUpload } from "../src/lib/draft-upload";
import { portalErrorCause } from "../src/lib/portal-error";
import { upsertDeal } from "../src/lib/bot-api";
import { getDraftRow, insertDraft, listPortalErrors } from "../src/lib/queries";
import { mariclare, openTestDb } from "./harness";

function memoryStore(): DraftObjectStore {
  const objects = new Map<string, Uint8Array>();
  return {
    async put(key, bytes) {
      objects.set(key, bytes);
    },
    async get(key) {
      return objects.get(key) ?? null;
    },
    async list(prefix) {
      return [...objects.keys()].filter((key) => key.startsWith(prefix));
    },
  };
}

async function readyDeal(db: PortalDb, id: string) {
  const created = await upsertDeal(db, {
    id,
    brand: "bld.co",
    creatorId: "mariclare",
    status: "active",
    workflowStage: "draft_due",
    visibleToCreator: true,
    uploadEnabled: true,
    contact: "hello@bld.example",
  });
  assert.equal(created.status, 201);
}

const video = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);

describe("workers draft upload", { concurrency: 1 }, () => {
  let db: PortalDb;
  let mediaDir = "";
  let previousMediaDir: string | undefined;
  let previousDrive: Record<string, string | undefined> = {};

  before(async () => {
    previousMediaDir = process.env.DRAFT_MEDIA_DIR;
    mediaDir = await mkdtemp(path.join(tmpdir(), "workers-draft-"));
    process.env.DRAFT_MEDIA_DIR = mediaDir;
    previousDrive = {
      GOOGLE_DRIVE_REFRESH_TOKEN: process.env.GOOGLE_DRIVE_REFRESH_TOKEN,
      GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
      GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
      GOOGLE_SERVICE_ACCOUNT_JSON: process.env.GOOGLE_SERVICE_ACCOUNT_JSON,
    };
    db = openTestDb();
  });

  after(async () => {
    setDraftMediaRuntimeForTests(null);
    setDraftMediaStoreForTests(undefined);
    setDriveMediaOpenerForTests(null);
    if (previousMediaDir === undefined) delete process.env.DRAFT_MEDIA_DIR;
    else process.env.DRAFT_MEDIA_DIR = previousMediaDir;
    for (const [key, value] of Object.entries(previousDrive)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    if (mediaDir) await rm(mediaDir, { recursive: true, force: true });
  });

  test("classifies Drive, database, and storage failures", () => {
    assert.equal(portalErrorCause(new Error("invalid_grant")), "Google Drive isn't authorized or the saved token expired.");
    assert.equal(
      portalErrorCause(new Error("This creator has no Drive folder yet. Set creators.drive_folder_id or GOOGLE_DRIVE_ROOT_FOLDER_ID.")),
      "This creator's Google Drive folder isn't set up.",
    );
    assert.equal(portalErrorCause(new Error("Drive did not start the upload.")), "Google Drive rejected the upload.");
    assert.equal(portalErrorCause(new Error("D1_ERROR: no such column: media_stored")), "The portal database couldn't save this upload.");
    assert.equal(portalErrorCause(new Error("EROFS: read-only file system")), "The portal couldn't store the video file.");
  });

  test("a Drive token failure inserts the draft, names the cause, and stores the reference", async () => {
    await readyDeal(db, "bld-co-1500");
    process.env.GOOGLE_DRIVE_REFRESH_TOKEN = "expired-refresh";
    process.env.GOOGLE_CLIENT_ID = "client";
    process.env.GOOGLE_CLIENT_SECRET = "secret";
    delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("oauth2.googleapis.com/token")) {
        return new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 });
      }
      return originalFetch(input);
    }) as typeof fetch;
    try {
      const started = await startDraftUpload(db, mariclare, "bld-co-1500", {
        filename: "IMG_2201.MOV",
        mimeType: "video/quicktime",
        sizeBytes: 1200,
      });
      assert.equal(started.status, 502);
      assert.match(String(started.body.error), /Google Drive isn't authorized or the saved token expired/);
      assert.match(String(started.body.error), /Reference [0-9a-f]{8}/);
      assert.equal(String(started.body.error).includes("invalid_grant"), false);
      const ref = String(started.body.ref);
      const errors = await listPortalErrors(db, ref);
      assert.equal(errors.length, 1);
      assert.equal(errors[0]?.route, "POST /api/deals/bld-co-1500/uploads");
      assert.match(errors[0]?.message ?? "", /invalid_grant/);
      const drafts = await db.query.drafts.findMany();
      const row = drafts.find((item) => item.dealId === "bld-co-1500");
      assert.equal(row?.status, "uploading");
      assert.match(row?.uploadError ?? "", /Google Drive isn't authorized/);
    } finally {
      globalThis.fetch = originalFetch;
      delete process.env.GOOGLE_DRIVE_REFRESH_TOKEN;
      delete process.env.GOOGLE_CLIENT_ID;
      delete process.env.GOOGLE_CLIENT_SECRET;
    }
  });

  test("Workers skip a missing local disk and keep an R2 copy playable", async () => {
    setDraftMediaRuntimeForTests("workers");
    setDraftMediaStoreForTests(null);
    const skipped = await saveDraftMediaChunk("workers-skip", 0, video);
    assert.equal(skipped, false);

    const store = memoryStore();
    setDraftMediaStoreForTests(store);
    await readyDeal(db, "workers-r2");
    await insertDraft(db, {
      id: "workers-r2-v1",
      dealId: "workers-r2",
      version: 1,
      filename: "v1-r2.mp4",
      mimeType: "video/mp4",
      sizeBytes: video.byteLength,
      uploadSessionUrl: "demo://local",
      driveFolderId: null,
      gmailThreadId: null,
      status: "uploading",
    });
    const uploaded = await receiveDraftChunk(db, mariclare, {
      dealId: "workers-r2",
      draftId: "workers-r2-v1",
      rangeHeader: `bytes 0-${video.byteLength - 1}/${video.byteLength}`,
      bytes: video,
    });
    assert.equal(uploaded.status, 200);
    const partial = await streamDealDraft(db, mariclare, {
      dealId: "workers-r2",
      draftId: "workers-r2-v1",
      range: "bytes=0-3",
    });
    assert.equal(partial.ok, true);
    if (!partial.ok) return;
    assert.equal(partial.status, 206);
    assert.deepEqual(Array.from(new Uint8Array(await new Response(partial.body).arrayBuffer())), [1, 2, 3, 4]);
  });

  test("a finished Drive draft streams with Range when local bytes are missing", async () => {
    setDraftMediaRuntimeForTests("workers");
    setDraftMediaStoreForTests(null);
    await readyDeal(db, "workers-drive");
    await insertDraft(db, {
      id: "workers-drive-v1",
      dealId: "workers-drive",
      version: 1,
      filename: "v1-drive.mp4",
      mimeType: "video/mp4",
      sizeBytes: video.byteLength,
      uploadSessionUrl: "https://drive.example/session",
      driveFolderId: "folder",
      gmailThreadId: null,
      status: "uploading",
    });
    const { markDraftProgress } = await import("../src/lib/queries");
    await markDraftProgress(db, "workers-drive-v1", {
      bytesReceived: video.byteLength,
      status: "new",
      driveFileId: "drive-file-1",
      driveFileUrl: "https://drive.google.com/file/d/drive-file-1/view",
      mediaStored: true,
    });
    setDriveMediaOpenerForTests(async (_fileId, rangeHeader) => {
      const slice = rangeHeader === "bytes=0-3" ? video.subarray(0, 4) : video;
      const bytes = new Uint8Array(slice.byteLength);
      bytes.set(slice);
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(bytes);
          controller.close();
        },
      });
      return {
        ok: true as const,
        status: (rangeHeader ? 206 : 200) as 200 | 206,
        size: video.byteLength,
        body,
        contentRange: rangeHeader ? "bytes 0-3/8" : null,
        contentType: "video/mp4",
      };
    });
    const partial = await streamDealDraft(db, mariclare, {
      dealId: "workers-drive",
      draftId: "workers-drive-v1",
      range: "bytes=0-3",
    });
    assert.equal(partial.ok, true);
    if (!partial.ok) return;
    assert.equal(partial.status, 206);
    assert.equal(partial.headers["Content-Range"], "bytes 0-3/8");
    assert.deepEqual(Array.from(new Uint8Array(await new Response(partial.body).arrayBuffer())), [1, 2, 3, 4]);
    const row = await getDraftRow(db, "workers-drive-v1");
    assert.equal(row?.driveFileId, "drive-file-1");
  });

  test("GET /api/bot/errors requires the bot token", async () => {
    const denied = await getBotErrors(new Request("http://portal.test/api/bot/errors"));
    assert.equal(denied.status, 401);
  });
});
