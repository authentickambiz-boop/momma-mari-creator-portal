"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { draftStatusLabel } from "@/lib/draft-status";
import { dateTimeLabel, withBasePath } from "@/lib/format";
import { DraftVideo } from "./draft-video";

type StalledUpload = { id: string; filename: string | null; uploadError: string | null };

type Received = {
  fallbackSrc: string;
  serverSrc: string | null;
  filename: string;
  uploadedAt: string;
  version: number;
  status: string;
  note: string;
};

async function readJson(response: Response): Promise<Record<string, unknown> | null> {
  try {
    const body = await response.json();
    return body && typeof body === "object" ? body as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function text(value: unknown) {
  return typeof value === "string" && value.trim() ? value : null;
}

export function UploadBox({
  dealId,
  brand,
  enabled,
  label,
  stalled = [],
}: {
  dealId: string;
  brand: string;
  enabled: boolean;
  label: string;
  stalled?: StalledUpload[];
}) {
  const router = useRouter();
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [caption, setCaption] = useState("");
  const [locationTag, setLocationTag] = useState("");
  const [received, setReceived] = useState<Received | null>(null);

  function fail(message: string) {
    setProgress(null);
    setDone(false);
    setError(message);
    router.refresh();
  }

  async function send(file: File) {
    setError(null);
    setDone(false);
    setReceived(null);
    setProgress(0);
    const objectUrl = URL.createObjectURL(file);
    let keepPreview = false;
    try {
      const start = await fetch(withBasePath(`/api/deals/${dealId}/uploads`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filename: file.name,
          mimeType: file.type || "video/mp4",
          sizeBytes: file.size,
          caption,
          locationTag,
        }),
      });
      const started = await readJson(start);
      if (!start.ok || !started) {
        fail(text(started?.error) || "The upload didn't start. Nothing was sent for review.");
        return;
      }
      const draftId = text(started.draftId);
      const chunkBytes = typeof started.chunkBytes === "number" ? started.chunkBytes : file.size;
      if (!draftId || chunkBytes <= 0) {
        fail("The upload didn't start. Nothing was sent for review.");
        return;
      }
      const held = Boolean(started.held);
      let offset = 0;
      while (offset < file.size) {
        const end = Math.min(offset + chunkBytes, file.size);
        const chunk = file.slice(offset, end);
        const response = await fetch(withBasePath(`/api/deals/${dealId}/uploads/${draftId}`), {
          method: "PUT",
          headers: {
            "Content-Type": "application/octet-stream",
            "Content-Range": `bytes ${offset}-${end - 1}/${file.size}`,
          },
          body: chunk,
        });
        const body = await readJson(response);
        if (!response.ok || !body) {
          fail(text(body?.error) || "The upload didn't finish. Nothing was sent for review. Try the video again.");
          return;
        }
        offset = end;
        setProgress(Math.round((offset / file.size) * 100));
        if (body.status === "complete") {
          const filename = text(body.filename) || file.name;
          const uploadedAt = text(body.uploadedAt) || new Date().toISOString();
          const version = typeof body.version === "number" ? body.version : Number(started.version) || 1;
          const status = text(body.reviewStatus) || "new";
          const mode = text(body.mode);
          keepPreview = true;
          setDone(true);
          setCaption("");
          setLocationTag("");
          setReceived({
            fallbackSrc: objectUrl,
            serverSrc: text(body.previewUrl),
            filename,
            uploadedAt,
            version,
            status,
            note: held || body.held
              ? "This draft is held for Kamron. It will not go to the brand until he clears it."
              : mode === "demo"
                ? "Your manager can review it here."
                : "Saved for your manager to review before it can go to the brand.",
          });
          router.refresh();
          return;
        }
      }
      fail("The upload didn't finish. Nothing was sent for review. Try the video again.");
    } catch {
      fail("The upload didn't finish. Check your connection and try the video again. Nothing was sent for review.");
    } finally {
      if (!keepPreview) URL.revokeObjectURL(objectUrl);
    }
  }

  const stalledNote = stalled.length > 0 ? (
    <div className="note alert" role="alert" data-upload-stalled>
      {stalled.length === 1
        ? `${stalled[0]?.filename ?? "A video"} didn't finish uploading. It is still marked uploading, so it was not sent for review.`
        : `${stalled.length} uploads didn't finish. They are still marked uploading, so they were not sent for review.`}
      {" "}Choose the video again.
      {stalled.length === 1 && stalled[0]?.uploadError ? ` ${stalled[0].uploadError}` : ""}
    </div>
  ) : null;

  if (!enabled) {
    return (
      <div>
        {stalledNote}
        <div className="upload off">
          <b>No draft upload needed right now</b>
          <div className="note">This opens up once the deal is confirmed or the brand needs a draft.</div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`upload ${done ? "done" : "idle"}`}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        const file = event.dataTransfer.files?.[0];
        if (file) void send(file);
      }}
    >
      {stalledNote}
      <div className="big">{done ? "✅" : "🎬"}</div>
      <b>{done ? `Draft received for ${brand}` : `${label} for ${brand}`}</b>
      <div className="note">
        Drag a video here or tap to choose. It&apos;s saved to your private {brand} folder, and your bot replies in the {brand} email thread only.
        A school logo, house number, location tag, or child&apos;s full name holds the draft for Kamron. The matched words are not saved.
      </div>
      <label className="stage-form" style={{ width: "100%" }}>
        Caption or on-screen text
        <textarea
          aria-label="Caption or on-screen text"
          value={caption}
          onChange={(event) => setCaption(event.target.value)}
          placeholder="What the video says"
        />
      </label>
      <label className="stage-form" style={{ width: "100%" }}>
        Location tag
        <input
          type="text"
          aria-label="Location tag"
          value={locationTag}
          onChange={(event) => setLocationTag(event.target.value)}
          placeholder="Leave blank if there is none"
        />
      </label>
      <label className="btn">
        Choose video
        <input
          type="file"
          accept="video/*"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void send(file);
            event.target.value = "";
          }}
        />
      </label>
      {progress !== null ? (
        <div className="progress" aria-hidden="true"><span style={{ width: `${progress}%` }} /></div>
      ) : null}
      {received ? (
        <div className="draft-received" data-upload-received>
          <b>Upload received</b>
          <div className="note">
            v{received.version}
            {" · "}
            {received.filename}
            {" · "}
            {dateTimeLabel(received.uploadedAt)}
            {" · "}
            {draftStatusLabel(received.status)}
          </div>
          <DraftVideo
            src={received.serverSrc}
            fallbackSrc={received.fallbackSrc}
            label={`Play ${received.filename}`}
          />
          <div className="note">{received.note}</div>
        </div>
      ) : null}
      {error ? <div className="note alert" role="alert" data-upload-error>{error}</div> : null}
    </div>
  );
}
