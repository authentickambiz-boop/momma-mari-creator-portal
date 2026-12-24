"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { draftStatusLabel } from "@/lib/draft-status";
import { dateTimeLabel, withBasePath } from "@/lib/format";
import { formatUploadSize, uploadPercent, videoChoiceError } from "@/lib/uploads";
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

type UploadScreen = {
  filename: string;
  size: number;
  percent: number;
  phase: "uploading" | "saving";
  index: number;
  total: number;
};

const CHUNK_TIMEOUT_MS = 5 * 60 * 1000;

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

function paintFrame() {
  return new Promise<void>((resolve) => {
    if (typeof requestAnimationFrame !== "function") {
      resolve();
      return;
    }
    requestAnimationFrame(() => resolve());
  });
}

function putChunk(
  url: string,
  chunk: Blob,
  headers: Record<string, string>,
  onProgress: (loaded: number) => void,
): Promise<{ ok: boolean; status: number; body: Record<string, unknown> | null }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.timeout = CHUNK_TIMEOUT_MS;
    for (const [key, value] of Object.entries(headers)) xhr.setRequestHeader(key, value);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded);
    };
    xhr.onload = () => {
      let body: Record<string, unknown> | null = null;
      try {
        const parsed = JSON.parse(xhr.responseText) as unknown;
        body = parsed && typeof parsed === "object" ? parsed as Record<string, unknown> : null;
      } catch {
        body = null;
      }
      resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, body });
    };
    xhr.onerror = () => reject(new Error("network"));
    xhr.ontimeout = () => reject(new Error("timeout"));
    xhr.send(chunk);
  });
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
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const [screen, setScreen] = useState<UploadScreen | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retryFiles, setRetryFiles] = useState<File[] | null>(null);
  const [done, setDone] = useState(false);
  const [caption, setCaption] = useState("");
  const [locationTag, setLocationTag] = useState("");
  const [received, setReceived] = useState<Received[]>([]);

  function stopBusy() {
    busyRef.current = false;
    setBusy(false);
    setScreen(null);
  }

  async function tellServer(draftId: string, reason: string) {
    try {
      const response = await fetch(withBasePath(`/api/deals/${dealId}/uploads/${draftId}`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      const body = await readJson(response);
      return text(body?.error);
    } catch {
      return null;
    }
  }

  async function uploadAll(files: File[]) {
    const notes: string[] = [];
    let failedAt = -1;
    for (let index = 0; index < files.length; index += 1) {
      const file = files[index];
      if (!file) continue;
      const problem = videoChoiceError(file);
      if (problem) {
        failedAt = index;
        notes.push(problem);
        break;
      }
      setScreen({
        filename: file.name,
        size: file.size,
        percent: 0,
        phase: "uploading",
        index: index + 1,
        total: files.length,
      });
      await paintFrame();
      const objectUrl = URL.createObjectURL(file);
      let keepPreview = false;
      let draftId: string | null = null;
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
          throw new Error(text(started?.error) || "The upload didn't start. Nothing was sent for review.");
        }
        draftId = text(started.draftId);
        const chunkBytes = typeof started.chunkBytes === "number" ? started.chunkBytes : file.size;
        if (!draftId || chunkBytes <= 0) {
          throw new Error("The upload didn't start. Nothing was sent for review.");
        }
        const held = Boolean(started.held);
        let offset = 0;
        let finished = false;
        while (offset < file.size) {
          const end = Math.min(offset + chunkBytes, file.size);
          const chunk = file.slice(offset, end);
          const response = await putChunk(
            withBasePath(`/api/deals/${dealId}/uploads/${draftId}`),
            chunk,
            {
              "Content-Type": "application/octet-stream",
              "Content-Range": `bytes ${offset}-${end - 1}/${file.size}`,
            },
            (loaded) => {
              const percent = uploadPercent(offset + loaded, file.size);
              setScreen((current) => current ? {
                ...current,
                percent,
                phase: percent >= 100 ? "saving" : "uploading",
              } : current);
            },
          );
          if (!response.ok || !response.body) {
            throw new Error(text(response.body?.error) || "The upload didn't finish. Nothing was sent for review. Try the video again.");
          }
          offset = end;
          const percent = uploadPercent(offset, file.size);
          setScreen((current) => current ? {
            ...current,
            percent,
            phase: percent >= 100 ? "saving" : "uploading",
          } : current);
          if (response.body.status === "complete") {
            const filename = text(response.body.filename) || file.name;
            const uploadedAt = text(response.body.uploadedAt) || new Date().toISOString();
            const version = typeof response.body.version === "number" ? response.body.version : Number(started.version) || index + 1;
            const status = text(response.body.reviewStatus) || "new";
            const mode = text(response.body.mode);
            keepPreview = true;
            finished = true;
            setReceived((current) => [...current, {
              fallbackSrc: objectUrl,
              serverSrc: text(response.body?.previewUrl),
              filename,
              uploadedAt,
              version,
              status,
              note: held || response.body?.held
                ? "This draft is held for Kamron. It will not go to the brand until he clears it."
                : mode === "demo"
                  ? "Your manager can review it here."
                  : "Saved for your manager to review before it can go to the brand.",
            }]);
            setDone(true);
            break;
          }
        }
        if (!finished) throw new Error("The upload didn't finish. Nothing was sent for review. Try the video again.");
      } catch (error) {
        const reason = error instanceof Error ? error.message : "network";
        const stall = reason === "timeout" || reason === "network";
        const logged = draftId && stall ? await tellServer(draftId, reason) : null;
        const message = logged
          || (stall
            ? "The upload stalled. Nothing was sent for review. Keep this page open and try again."
            : reason);
        notes.push(message);
        failedAt = index;
        if (!keepPreview) URL.revokeObjectURL(objectUrl);
        break;
      }
    }
    stopBusy();
    if (failedAt >= 0) {
      setRetryFiles(files.slice(failedAt));
      setError(notes[0] || "The upload didn't finish. Nothing was sent for review. Try the video again.");
    } else {
      setRetryFiles(null);
      setError(null);
      setCaption("");
      setLocationTag("");
    }
    router.refresh();
  }

  function begin(files: File[]) {
    if (busyRef.current) return;
    if (files.length === 0) {
      setRetryFiles(null);
      setError("No video came through. Choose an MP4 or MOV and try again.");
      return;
    }
    const problem = files.map((file) => videoChoiceError(file)).find((item): item is string => Boolean(item));
    if (problem) {
      setRetryFiles(null);
      setError(problem);
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setRetryFiles(null);
    setScreen({
      filename: files[0]?.name || "Video",
      size: files[0]?.size || 0,
      percent: 0,
      phase: "uploading",
      index: 1,
      total: files.length,
    });
    void uploadAll(files);
  }

  function onPick(event: React.ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const files = Array.from(input.files ?? []);
    window.setTimeout(() => {
      input.value = "";
    }, 0);
    begin(files);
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

  const overlay = screen ? (
    <div className="upload-screen" role="status" aria-live="assertive" data-upload-screen>
      <div className="upload-screen-card">
        <b>{screen.phase === "saving" ? "Saving to portal..." : `Uploading ${screen.percent}%`}</b>
        <div>{screen.filename}</div>
        <div className="note">
          {formatUploadSize(screen.size)}
          {screen.total > 1 ? ` · Video ${screen.index} of ${screen.total}` : ""}
        </div>
        <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={screen.percent}>
          <span style={{ width: `${screen.percent}%` }} />
        </div>
        <p>Uploading your video — keep this page open until it finishes.</p>
        {screen.phase === "saving" ? <div className="upload-spin" aria-hidden="true" /> : null}
      </div>
    </div>
  ) : null;

  const errorBanner = error ? (
    <div className="upload-screen" role="alert" data-upload-error>
      <div className="upload-screen-card">
        <b>That video didn't upload</b>
        <p>{error}</p>
        {retryFiles && retryFiles.length > 0 ? (
          <button className="btn" type="button" onClick={() => begin(retryFiles)}>Try again</button>
        ) : null}
        <button className="btn ghost" type="button" onClick={() => setError(null)}>Close</button>
      </div>
    </div>
  ) : null;

  if (!enabled) {
    return (
      <div>
        {stalledNote}
        {errorBanner}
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
        if (busyRef.current) return;
        begin(Array.from(event.dataTransfer.files ?? []));
      }}
    >
      {overlay}
      {errorBanner}
      {stalledNote}
      <div className="big">{done ? "✅" : "🎬"}</div>
      <b>{done ? `Draft received for ${brand}` : `${label} for ${brand}`}</b>
      <div className="note">
        Drag a video here or tap to choose. You can pick more than one. It&apos;s saved to your private {brand} folder, and your bot replies in the {brand} email thread only.
        A school logo, house number, location tag, or child&apos;s full name holds the draft for Kamron. The matched words are not saved.
      </div>
      <label className="stage-form" style={{ width: "100%" }}>
        Caption or on-screen text
        <textarea
          aria-label="Caption or on-screen text"
          value={caption}
          onChange={(event) => setCaption(event.target.value)}
          placeholder="What the video says"
          disabled={busy}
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
          disabled={busy}
        />
      </label>
      <label className={`btn upload-pick ${busy ? "disabled" : ""}`}>
        {busy ? "Uploading..." : "Choose video"}
        <input
          className="upload-file-input"
          type="file"
          accept="video/*,.mov,.mp4,.m4v,.webm"
          multiple
          disabled={busy}
          onChange={onPick}
        />
      </label>
      {received.length > 0 ? (
        <div className="draft-received" data-upload-received>
          <b>Upload complete</b>
          {received.map((item) => (
            <div key={`${item.filename}-${item.uploadedAt}`}>
              <div className="note">
                v{item.version}
                {" · "}
                {item.filename}
                {" · "}
                {dateTimeLabel(item.uploadedAt)}
                {" · "}
                {draftStatusLabel(item.status)}
              </div>
              <DraftVideo
                src={item.serverSrc}
                fallbackSrc={item.fallbackSrc}
                label={`Play ${item.filename}`}
              />
              <div className="note">{item.note}</div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
