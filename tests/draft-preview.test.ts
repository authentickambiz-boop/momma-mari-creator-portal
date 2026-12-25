import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import type { PortalDb } from "../src/db/index";
import { buildDraftMediaResponse, resolveByteRange, setDraftMediaWriterForTests, streamDealDraft } from "../src/lib/draft-media";
import { receiveDraftChunk, reportDraftUploadStall } from "../src/lib/draft-upload";
import { upsertDeal } from "../src/lib/bot-api";
import { getDealForViewer, getDraftRow, insertDraft, listDraftsSince, noteDraftUploadError } from "../src/lib/queries";
import { formatUploadSize, uploadPercent, videoChoiceError } from "../src/lib/uploads";
import { admin, abby, mariclare, openTestDb } from "./harness";

function source(file: string) {
  return readFileSync(path.join(process.cwd(), file), "utf8");
}

async function readyDeal(db: PortalDb, id: string) {
  const created = await upsertDeal(db, {
    id,
    brand: "Preview Co",
    creatorId: "mariclare",
    status: "active",
    workflowStage: "draft_due",
    visibleToCreator: true,
    uploadEnabled: true,
    contact: "hello@preview.example",
  });
  assert.equal(created.status, 201);
}

const video = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);

describe("draft video preview", { concurrency: 1 }, () => {
  let db: PortalDb;
  let mediaDir = "";
  let previousMediaDir: string | undefined;

  before(async () => {
    previousMediaDir = process.env.DRAFT_MEDIA_DIR;
    mediaDir = await mkdtemp(path.join(tmpdir(), "draft-media-"));
    process.env.DRAFT_MEDIA_DIR = mediaDir;
    db = openTestDb();
  });

  after(async () => {
    setDraftMediaWriterForTests(null);
    if (previousMediaDir === undefined) delete process.env.DRAFT_MEDIA_DIR;
    else process.env.DRAFT_MEDIA_DIR = previousMediaDir;
    if (mediaDir) await rm(mediaDir, { recursive: true, force: true });
  });

  test("a finished upload returns a playable preview and the deal keeps it", async () => {
    await readyDeal(db, "preview-deal");
    await insertDraft(db, {
      id: "preview-v1",
      dealId: "preview-deal",
      version: 1,
      filename: "v1-waterh.mp4",
      mimeType: "video/mp4",
      sizeBytes: video.byteLength,
      uploadSessionUrl: "demo://local",
      driveFolderId: null,
      gmailThreadId: null,
      status: "uploading",
    });
    const result = await receiveDraftChunk(db, mariclare, {
      dealId: "preview-deal",
      draftId: "preview-v1",
      rangeHeader: `bytes 0-${video.byteLength - 1}/${video.byteLength}`,
      bytes: video,
    });
    assert.equal(result.status, 200);
    assert.equal(result.body.status, "complete");
    assert.equal(result.body.confirmation, "Upload complete");
    assert.equal(result.body.previewUrl, "/api/deals/preview-deal/drafts/preview-v1/media");
    assert.equal(result.body.filename, "v1-waterh.mp4");
    assert.equal(result.body.version, 1);
    assert.equal(result.body.reviewStatus, "new");
    assert.equal(typeof result.body.uploadedAt, "string");

    const detail = await getDealForViewer(db, mariclare, "preview-deal");
    const draft = detail?.drafts.find((row) => row.id === "preview-v1");
    assert.equal(draft?.previewUrl, "/api/deals/preview-deal/drafts/preview-v1/media");
    assert.equal(draft?.status, "new");
    assert.equal(draft?.uploadError, null);

    const listed = await listDraftsSince(db, null, false, false);
    assert.equal(listed.some((row) => row.id === "preview-v1" && row.status === "new"), true);
  });

  test("the creator can stream her draft with a range, and someone else cannot", async () => {
    await readyDeal(db, "preview-stream");
    await insertDraft(db, {
      id: "preview-stream-v1",
      dealId: "preview-stream",
      version: 1,
      filename: "v1-stream.mp4",
      mimeType: "video/mp4",
      sizeBytes: video.byteLength,
      uploadSessionUrl: "demo://local",
      driveFolderId: null,
      gmailThreadId: null,
      status: "uploading",
    });
    const uploaded = await receiveDraftChunk(db, mariclare, {
      dealId: "preview-stream",
      draftId: "preview-stream-v1",
      rangeHeader: `bytes 0-${video.byteLength - 1}/${video.byteLength}`,
      bytes: video,
    });
    assert.equal(uploaded.status, 200);
    const partial = await streamDealDraft(db, mariclare, {
      dealId: "preview-stream",
      draftId: "preview-stream-v1",
      range: "bytes=0-3",
    });
    assert.equal(partial.ok, true);
    if (!partial.ok) return;
    assert.equal(partial.status, 206);
    const response = buildDraftMediaResponse(partial);
    assert.equal(response.status, 206);
    assert.equal(response.headers.get("Content-Range"), "bytes 0-3/8");
    assert.equal(response.headers.get("Accept-Ranges"), "bytes");
    assert.equal(response.headers.get("Content-Type"), "video/mp4");
    assert.deepEqual(Array.from(new Uint8Array(await response.arrayBuffer())), [1, 2, 3, 4]);

    const openEnded = await streamDealDraft(db, admin, {
      dealId: "preview-stream",
      draftId: "preview-stream-v1",
      range: "bytes=6-",
    });
    assert.equal(openEnded.ok, true);
    if (!openEnded.ok) return;
    assert.equal(openEnded.status, 206);
    assert.equal(openEnded.headers["Content-Range"], "bytes 6-7/8");

    const whole = await streamDealDraft(db, mariclare, {
      dealId: "preview-stream",
      draftId: "preview-stream-v1",
      range: null,
    });
    assert.equal(whole.ok, true);
    if (!whole.ok) return;
    assert.equal(whole.status, 200);
    assert.equal(whole.headers["Accept-Ranges"], "bytes");
    assert.equal(whole.headers["Content-Range"], undefined);

    const outside = await streamDealDraft(db, mariclare, {
      dealId: "preview-stream",
      draftId: "preview-stream-v1",
      range: "bytes=40-50",
    });
    assert.equal(outside.ok, false);
    if (outside.ok) return;
    assert.equal(outside.status, 416);

    const stranger = await streamDealDraft(db, abby, {
      dealId: "preview-stream",
      draftId: "preview-stream-v1",
      range: "bytes=0-1",
    });
    assert.equal(stranger.ok, false);
    if (stranger.ok) return;
    assert.equal(stranger.status, 404);

    const signedOut = await streamDealDraft(db, null, {
      dealId: "preview-stream",
      draftId: "preview-stream-v1",
      range: null,
    });
    assert.equal(signedOut.ok, false);
    if (signedOut.ok) return;
    assert.equal(signedOut.status, 401);

    const seed = await streamDealDraft(db, mariclare, {
      dealId: "waterh",
      draftId: "draft-waterh-v1",
      range: null,
    });
    assert.equal(seed.ok, false);
    if (seed.ok) return;
    assert.equal(seed.status, 404);
  });

  test("a save failure is logged with a reference and the row stays uploading", async () => {
    await readyDeal(db, "preview-fail");
    await insertDraft(db, {
      id: "preview-fail-v1",
      dealId: "preview-fail",
      version: 1,
      filename: "v1-stall.mp4",
      mimeType: "video/mp4",
      sizeBytes: video.byteLength,
      uploadSessionUrl: "demo://local",
      driveFolderId: null,
      gmailThreadId: null,
      status: "uploading",
    });
    const lines: string[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => {
      lines.push(args.map((part) => String(part)).join(" "));
    };
    try {
      setDraftMediaWriterForTests(async () => {
        throw new Error("disk full ya29.super-secret-token");
      });
      const result = await receiveDraftChunk(db, mariclare, {
        dealId: "preview-fail",
        draftId: "preview-fail-v1",
        rangeHeader: `bytes 0-${video.byteLength - 1}/${video.byteLength}`,
        bytes: video,
      });
      assert.equal(result.status, 500);
      assert.match(String(result.body.error), /Reference [0-9a-f]{8}/);
      assert.match(String(result.body.error), /couldn't save that video/i);
      assert.equal(String(result.body.error).includes("ya29"), false);
      assert.equal(lines.some((line) => line.includes("draft video save") && line.includes("ref=")), true);
      assert.equal(lines.some((line) => line.includes("ya29")), false);
    } finally {
      console.error = original;
      setDraftMediaWriterForTests(null);
    }
    const row = await getDraftRow(db, "preview-fail-v1");
    assert.equal(row?.status, "uploading");
    assert.match(row?.uploadError ?? "", /Reference [0-9a-f]{8}/);
    const hidden = await listDraftsSince(db, null, false, false);
    assert.equal(hidden.some((item) => item.id === "preview-fail-v1"), false);
    const visible = await listDraftsSince(db, null, false, true);
    const stalled = visible.find((item) => item.id === "preview-fail-v1");
    assert.equal(stalled?.status, "uploading");
    assert.equal(stalled?.bytesReceived, 0);
    assert.match(stalled?.uploadError ?? "", /Reference/);
    assert.equal(typeof stalled?.createdAt, "string");
    const future = await listDraftsSince(db, "2999-01-01T00:00:00.000Z", false, true);
    assert.equal(future.some((item) => item.id === "preview-fail-v1"), false);
    const past = await listDraftsSince(db, "2020-01-01T00:00:00.000Z", false, true);
    assert.equal(past.some((item) => item.id === "preview-fail-v1"), true);
  });

  test("includeUploading is off unless the bot asks, and a noted error is returned", async () => {
    await readyDeal(db, "preview-stall");
    await insertDraft(db, {
      id: "preview-stall-v1",
      dealId: "preview-stall",
      version: 1,
      filename: "v1-waterh-stall.mp4",
      mimeType: "video/mp4",
      sizeBytes: 100,
      uploadSessionUrl: "demo://local",
      driveFolderId: null,
      gmailThreadId: "thread-waterh",
      status: "uploading",
    });
    await noteDraftUploadError(db, "preview-stall-v1", "The upload didn't finish. Reference ab12cd34.");
    const quiet = await listDraftsSince(db, "2020-01-01T00:00:00.000Z", false, false);
    assert.equal(quiet.some((row) => row.status === "uploading"), false);
    const asked = await listDraftsSince(db, "2020-01-01T00:00:00.000Z", false, true);
    const row = asked.find((item) => item.id === "preview-stall-v1");
    assert.equal(row?.status, "uploading");
    assert.equal(row?.filename, "v1-waterh-stall.mp4");
    assert.equal(row?.uploadError, "The upload didn't finish. Reference ab12cd34.");
    assert.equal(row?.bytesReceived, 0);
  });

  test("a phone timeout is logged with a reference and stays retryable", async () => {
    await readyDeal(db, "preview-stall-phone");
    await insertDraft(db, {
      id: "preview-stall-phone-v1",
      dealId: "preview-stall-phone",
      version: 1,
      filename: "IMG_2201.MOV",
      mimeType: "video/quicktime",
      sizeBytes: 500,
      uploadSessionUrl: "demo://local",
      driveFolderId: null,
      gmailThreadId: null,
      status: "uploading",
    });
    const lines: string[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => {
      lines.push(args.map((part) => String(part)).join(" "));
    };
    try {
      const result = await reportDraftUploadStall(db, mariclare, {
        dealId: "preview-stall-phone",
        draftId: "preview-stall-phone-v1",
        reason: "timeout ya29.phone-secret",
      });
      assert.equal(result.status, 500);
      assert.match(String(result.body.error), /Reference [0-9a-f]{8}/);
      assert.match(String(result.body.error), /Try the video again/);
      assert.equal(String(result.body.error).includes("ya29"), false);
      assert.equal(lines.some((line) => line.includes("draft upload stalled") && line.includes("ref=")), true);
      assert.equal(lines.some((line) => line.includes("ya29")), false);
      const again = await reportDraftUploadStall(db, abby, {
        dealId: "preview-stall-phone",
        draftId: "preview-stall-phone-v1",
        reason: "timeout",
      });
      assert.equal(again.status, 404);
    } finally {
      console.error = original;
    }
    const row = await getDraftRow(db, "preview-stall-phone-v1");
    assert.equal(row?.status, "uploading");
    assert.match(row?.uploadError ?? "", /Reference [0-9a-f]{8}/);
  });

  test("byte ranges and the route wiring", () => {
    assert.deepEqual(resolveByteRange(null, 8), { kind: "full" });
    assert.deepEqual(resolveByteRange("bytes=0-1", 8), { kind: "partial", start: 0, end: 1 });
    assert.deepEqual(resolveByteRange("bytes=4-", 8), { kind: "partial", start: 4, end: 7 });
    assert.deepEqual(resolveByteRange("bytes=-2", 8), { kind: "partial", start: 6, end: 7 });
    assert.equal(resolveByteRange("bytes=9-10", 8).kind, "unsatisfiable");

    const bot = source("src/app/api/bot/drafts/route.ts");
    assert.match(bot, /includeUploading/);
    assert.match(bot, /listDraftsSince\(db, since, includeSeed, includeUploading\)/);
    assert.match(bot, /logPortalError\("bot drafts"/);
    const media = source("src/app/api/deals/[id]/drafts/[draftId]/media/route.ts");
    assert.match(media, /streamDealDraft/);
    assert.match(media, /logPortalError\("draft video stream"/);
    const chunk = source("src/app/api/deals/[id]/uploads/[draftId]/route.ts");
    assert.match(chunk, /receiveDraftChunk/);
    assert.match(chunk, /reportDraftUploadStall/);
    assert.match(chunk, /logPortalError\("draft upload chunk"/);
    const start = source("src/app/api/deals/[id]/uploads/route.ts");
    assert.match(start, /startDraftUpload/);
    assert.match(start, /recordPortalError/);
    const errors = source("src/app/api/bot/errors/route.ts");
    assert.match(errors, /botGuard/);
    assert.match(errors, /listPortalErrors/);
    const box = source("src/components/upload-box.tsx");
    assert.match(box, /Upload complete/);
    assert.match(box, /data-upload-error/);
    assert.match(box, /data-upload-screen/);
    assert.match(box, /data-upload-stalled/);
    assert.match(box, /multiple/);
    assert.match(box, /upload\.onprogress/);
    assert.match(box, /Uploading your video — keep this page open until it finishes/);
    assert.match(box, /Saving to portal/);
    assert.equal(box.includes(" hidden"), false);
    assert.equal(videoChoiceError({ name: "IMG_2201.MOV", type: "", size: 1200 }), null);
    assert.equal(videoChoiceError({ name: "clip.mov", type: "video/quicktime", size: 1200 }), null);
    assert.match(videoChoiceError({ name: "photo.HEIC", type: "image/heic", size: 1200 }) ?? "", /isn't a video/);
    assert.match(videoChoiceError({ name: "empty.mp4", type: "video/mp4", size: 0 }) ?? "", /empty/);
    assert.match(videoChoiceError({ name: "huge.mp4", type: "video/mp4", size: 20 }, 10) ?? "", /larger than the portal allows/);
    assert.equal(uploadPercent(0, 100), 0);
    assert.equal(uploadPercent(50, 100), 50);
    assert.equal(uploadPercent(100, 100), 100);
    assert.equal(formatUploadSize(3 * 1024 * 1024), "3 MB");
    const player = source("src/components/draft-video.tsx");
    assert.match(player, /playsInline/);
    assert.match(player, /preload="metadata"/);
    assert.match(player, /controls/);
  });
});
