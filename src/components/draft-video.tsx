"use client";

import { useEffect, useRef, useState } from "react";
import { withBasePath } from "@/lib/format";

async function explainVideoError(url: string) {
  try {
    const response = await fetch(url, { headers: { Range: "bytes=0-0" } });
    if (!response.ok) {
      const body = await response.json().catch(() => null) as { error?: string } | null;
      if (body?.error) return body.error;
    }
  } catch {
    // The player already failed. A second network miss uses the same sentence.
  }
  return "This video didn't load. Try again, and tell Kamron if it keeps happening.";
}

export function DraftVideo({
  src,
  fallbackSrc,
  label,
}: {
  src: string | null;
  fallbackSrc?: string | null;
  label: string;
}) {
  const serverSrc = src ? (src.startsWith("blob:") ? src : withBasePath(src)) : null;
  const fallbackRef = useRef<HTMLVideoElement>(null);
  const serverReady = useRef(false);
  const [showServer, setShowServer] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    serverReady.current = false;
    setShowServer(false);
    setError(null);
  }, [serverSrc, fallbackSrc]);

  useEffect(() => {
    if (!fallbackSrc?.startsWith("blob:")) return;
    const url = fallbackSrc;
    return () => URL.revokeObjectURL(url);
  }, [fallbackSrc]);

  function revealServer() {
    const local = fallbackRef.current;
    if (local && !local.paused && !local.ended) return;
    setShowServer(true);
  }

  const showFallback = Boolean(fallbackSrc) && !showServer;
  if (!fallbackSrc && !serverSrc) return null;

  return (
    <div className="draft-video">
      {showFallback && fallbackSrc ? (
        <video
          ref={fallbackRef}
          controls
          playsInline
          preload="metadata"
          src={fallbackSrc}
          aria-label={label}
          onPause={() => {
            if (serverReady.current) revealServer();
          }}
        />
      ) : null}
      {serverSrc ? (
        <video
          className={showFallback ? "standby" : undefined}
          controls={!showFallback}
          playsInline
          preload="metadata"
          src={serverSrc}
          aria-label={label}
          aria-hidden={showFallback ? true : undefined}
          tabIndex={showFallback ? -1 : undefined}
          onCanPlay={() => {
            serverReady.current = true;
            revealServer();
          }}
          onError={() => {
            if (fallbackSrc && !showServer) {
              setError("The saved copy didn't load. You're still seeing the video from this upload. If it keeps happening, tell Kamron.");
              return;
            }
            void explainVideoError(serverSrc).then(setError);
          }}
        />
      ) : null}
      {error ? <p className="note alert" role="alert">{error}</p> : null}
    </div>
  );
}
