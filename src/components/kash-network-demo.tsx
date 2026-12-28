"use client";

import { useMemo, useState } from "react";
import { withBasePath } from "@/lib/format";
import { allowedTikTokDemoVideo, tiktokChunkPlan, tiktokChunkRange } from "@/lib/tiktok-sandbox-client";

type Profile = {
  openId: string;
  unionId: string | null;
  displayName: string | null;
  avatarUrl: string | null;
};

type Video = {
  id: string;
  title: string | null;
  coverImageUrl: string | null;
  shareUrl: string | null;
  createTime: number | null;
  duration: number | null;
};

type SessionPayload = {
  configured: boolean;
  connected: boolean;
  scopes: string[];
  grantedScopes?: string[];
  missingScopes?: string[];
  openId?: string;
  profile?: Profile | null;
  profileError?: string | null;
  videos?: Video[];
  videosError?: string | null;
  emptyVideos?: boolean;
  error?: string;
};

type UploadState = {
  publishId: string | null;
  status: string | null;
  failReason: string | null;
  uploadedBytes: number | null;
  message: string | null;
  busy: boolean;
};

const ERRORS: Record<string, string> = {
  not_configured: "TikTok Sandbox credentials are not set on this server yet.",
  oauth: "TikTok sign-in did not finish. Try Connect TikTok again.",
  token: "TikTok did not return an access token. Try Connect TikTok again.",
  denied: "TikTok authorization was cancelled. Connect again to continue the demo.",
};

function formatWhen(unixSeconds: number | null) {
  if (!unixSeconds) return "Date unavailable";
  return new Date(unixSeconds * 1000).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function statusLabel(status: string | null) {
  if (!status) return "Waiting";
  if (status === "PROCESSING_UPLOAD") return "TikTok is receiving the file";
  if (status === "SEND_TO_USER_INBOX") return "Draft is in the TikTok inbox";
  if (status === "PUBLISH_COMPLETE") return "The creator finished the draft in TikTok";
  if (status === "FAILED") return "TikTok could not finish the draft upload";
  return status;
}

export function KashNetworkDemo({
  notice,
  initial,
}: {
  notice: { error?: string; connected?: string; disconnected?: string; missing?: string };
  initial: SessionPayload;
}) {
  const session = initial;
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [upload, setUpload] = useState<UploadState>({
    publishId: null,
    status: null,
    failReason: null,
    uploadedBytes: null,
    message: null,
    busy: false,
  });

  const banner = useMemo(() => {
    if (notice.error === "not_configured" && !initial.configured) return null;
    if (notice.error) return ERRORS[notice.error] || "TikTok sign-in did not finish. Try again.";
    if (notice.disconnected) return "TikTok is disconnected. Connect again to run the Sandbox demo.";
    if (notice.missing) return `Connected, but TikTok did not grant: ${notice.missing}. Reconnect and accept every requested permission.`;
    if (notice.connected) return "TikTok Sandbox account connected.";
    return null;
  }, [notice, initial.configured]);

  async function pollStatus(publishId: string) {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const response = await fetch(withBasePath(`/kash-network/api/tiktok/upload/status?publish_id=${encodeURIComponent(publishId)}`), {
        cache: "no-store",
        credentials: "include",
      });
      const body = await response.json() as { status?: string; failReason?: string | null; uploadedBytes?: number | null; error?: string };
      if (!response.ok) {
        setUpload((current) => ({ ...current, busy: false, message: body.error || "Could not read upload status." }));
        return;
      }
      setUpload((current) => ({
        ...current,
        publishId,
        status: body.status ?? current.status,
        failReason: body.failReason ?? null,
        uploadedBytes: body.uploadedBytes ?? current.uploadedBytes,
        message: statusLabel(body.status ?? null),
        busy: body.status === "PROCESSING_UPLOAD",
      }));
      if (body.status === "SEND_TO_USER_INBOX" || body.status === "PUBLISH_COMPLETE" || body.status === "FAILED") {
        setUpload((current) => ({ ...current, busy: false }));
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    setUpload((current) => ({ ...current, busy: false, message: "TikTok is still processing the draft. Check the TikTok inbox." }));
  }

  async function uploadDraft() {
    if (!file) {
      setFileError("Choose an MP4 or MOV clip first.");
      return;
    }
    const choiceError = allowedTikTokDemoVideo({ name: file.name, type: file.type, size: file.size });
    if (choiceError) {
      setFileError(choiceError);
      return;
    }
    setFileError(null);
    setUpload({ publishId: null, status: null, failReason: null, uploadedBytes: 0, message: "Starting TikTok inbox upload…", busy: true });
    const started = await fetch(withBasePath("/kash-network/api/tiktok/upload/init"), {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filename: file.name, mimeType: file.type, sizeBytes: file.size }),
    });
    const initBody = await started.json() as { publishId?: string; error?: string; chunkSize?: number; totalChunkCount?: number };
    if (!started.ok || !initBody.publishId) {
      setUpload({ publishId: null, status: null, failReason: null, uploadedBytes: null, message: initBody.error || "Could not start the TikTok draft upload.", busy: false });
      return;
    }
    const plan = tiktokChunkPlan(file.size);
    setUpload((current) => ({ ...current, publishId: initBody.publishId ?? null, message: `Uploading to TikTok · publish_id ${initBody.publishId}` }));
    for (let index = 0; index < plan.totalChunkCount; index += 1) {
      const range = tiktokChunkRange(plan, file.size, index);
      const chunk = file.slice(range.start, range.end + 1);
      const sent = await fetch(withBasePath("/kash-network/api/tiktok/upload/chunk"), {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Range": `bytes ${range.start}-${range.end}/${file.size}` },
        body: chunk,
      });
      const chunkBody = await sent.json() as { error?: string; receivedBytes?: number };
      if (!sent.ok) {
        setUpload((current) => ({ ...current, busy: false, message: chunkBody.error || "TikTok rejected a video chunk." }));
        return;
      }
      setUpload((current) => ({
        ...current,
        uploadedBytes: chunkBody.receivedBytes ?? range.end + 1,
        message: `Sent ${index + 1} of ${plan.totalChunkCount} chunks to TikTok`,
      }));
    }
    await pollStatus(initBody.publishId);
  }

  const connected = Boolean(session?.connected);
  const videos = session?.videos ?? [];

  return (
    <div className="kash-demo">
      <header className="kash-demo-head">
        <div>
          <p className="kash-demo-kicker">Momma Mari LLC</p>
          <h1>KA$H Network</h1>
          <p>TikTok Sandbox demo for Login Kit, Display API, and draft upload.</p>
        </div>
        <div className="kash-demo-actions">
          {connected ? (
            <a className="kash-btn kash-btn-ghost" href={withBasePath("/kash-network/api/tiktok/disconnect")}>Disconnect</a>
          ) : (
            <a className="kash-btn" href={withBasePath("/kash-network/api/tiktok/connect")}>Connect TikTok</a>
          )}
        </div>
      </header>

      {banner ? <p className="kash-banner">{banner}</p> : null}
      {!session.configured ? <p className="kash-banner kash-banner-error">{session.error}</p> : null}

      <div className="kash-demo-grid">
        <section className="kash-card" aria-labelledby="kash-profile-heading">
          <h2 id="kash-profile-heading">Connected TikTok profile</h2>
          {!connected ? (
            <p className="kash-empty">Connect a TikTok Sandbox test account to load the real profile.</p>
          ) : session.profileError ? (
            <p className="kash-empty">{session.profileError}</p>
          ) : (
            <div className="kash-profile">
              {session.profile?.avatarUrl ? (
                // TikTok avatar hosts vary; a plain img avoids Next image domain config.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={session.profile.avatarUrl} alt="" width={72} height={72} />
              ) : (
                <div className="kash-avatar-fallback" aria-hidden="true">TT</div>
              )}
              <div>
                <p className="kash-profile-name">{session.profile?.displayName || "TikTok user"}</p>
                <p>open_id: {session.profile?.openId || session.openId}</p>
                {session.profile?.unionId ? <p>union_id: {session.profile.unionId}</p> : null}
                <p>Scopes: {(session.grantedScopes ?? []).join(", ") || "none"}</p>
              </div>
            </div>
          )}
        </section>

        <section className="kash-card" aria-labelledby="kash-videos-heading">
          <h2 id="kash-videos-heading">Public videos</h2>
          {!connected ? (
            <p className="kash-empty">Public videos appear here after TikTok authorization.</p>
          ) : session.videosError ? (
            <p className="kash-empty">{session.videosError}</p>
          ) : videos.length === 0 ? (
            <p className="kash-empty">This Sandbox test account has no public videos yet.</p>
          ) : (
            <ul className="kash-videos">
              {videos.map((video) => (
                <li key={video.id}>
                  {video.coverImageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={video.coverImageUrl} alt="" width={72} height={96} />
                  ) : <div className="kash-cover-fallback" />}
                  <div>
                    <p className="kash-video-title">{video.title || "Untitled video"}</p>
                    <p>{formatWhen(video.createTime)}{video.duration ? ` · ${video.duration}s` : ""}</p>
                    {video.shareUrl ? <a href={video.shareUrl} target="_blank" rel="noopener noreferrer">Open on TikTok</a> : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="kash-card" aria-labelledby="kash-upload-heading">
          <h2 id="kash-upload-heading">Draft video upload</h2>
          <p className="kash-help">Uploads an MP4 or MOV to the TikTok inbox as a draft. Nothing is posted live. Use a clip under 50 MB.</p>
          <label className="kash-file">
            <span>Choose MP4 or MOV</span>
            <input
              type="file"
              accept="video/mp4,video/quicktime,.mp4,.mov"
              disabled={!connected || upload.busy}
              onChange={(event) => {
                const next = event.target.files?.[0] ?? null;
                setFile(next);
                setFileError(next ? allowedTikTokDemoVideo({ name: next.name, type: next.type, size: next.size }) : null);
              }}
            />
          </label>
          {file ? <p className="kash-file-name">{file.name} · {(file.size / (1024 * 1024)).toFixed(1)} MB</p> : null}
          {fileError ? <p className="kash-banner kash-banner-error">{fileError}</p> : null}
          <button className="kash-btn" type="button" disabled={!connected || !file || Boolean(fileError) || upload.busy} onClick={() => uploadDraft().catch(() => setUpload((current) => ({ ...current, busy: false, message: "Upload failed. Try again." })))}>
            Upload Draft to TikTok Inbox
          </button>
          <dl className="kash-status">
            <div><dt>publish_id</dt><dd>{upload.publishId || "—"}</dd></div>
            <div><dt>Status</dt><dd>{statusLabel(upload.status)}</dd></div>
            <div><dt>Bytes received</dt><dd>{upload.uploadedBytes ?? "—"}</dd></div>
            {upload.failReason ? <div><dt>Fail reason</dt><dd>{upload.failReason}</dd></div> : null}
          </dl>
          {upload.message ? <p className="kash-help">{upload.message}</p> : null}
          {upload.status === "SEND_TO_USER_INBOX" ? (
            <p className="kash-help">Open the TikTok app inbox on the Sandbox test account to finish or discard the draft. This demo never publishes live.</p>
          ) : null}
        </section>
      </div>
    </div>
  );
}
