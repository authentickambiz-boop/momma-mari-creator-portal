import { tiktokChunkPlan, tiktokChunkRange } from "./homelab-tiktok-chunks";
import { readCookie } from "./homelab-cookie";
import { presignR2Url, r2Configured } from "./homelab-r2";

/** Same cookie PR #246 uses for the public TikTok Sandbox demo. */
export const TIKTOK_SESSION_COOKIE = "kash_tt_session";
export const TIKTOK_INBOX_INIT_URL = "https://open.tiktokapis.com/v2/post/publish/inbox/video/init/";
export const TIKTOK_TOKEN_URL = "https://open.tiktokapis.com/v2/oauth/token/";

export type HomelabTikTokSession = {
  accessToken: string;
  refreshToken: string;
  openId: string;
  scope: string;
  expiresAt: number;
  refreshExpiresAt: number;
};

type FetchLike = typeof fetch;
let fetchForTests: FetchLike | null = null;

export function setHomelabTikTokFetchForTests(next: FetchLike | null) {
  fetchForTests = next;
}

function tiktokFetch(input: RequestInfo | URL, init?: RequestInit) {
  return (fetchForTests ?? fetch)(input, init);
}

function sessionSecret() {
  const dedicated = process.env.TIKTOK_SESSION_SECRET?.trim();
  if (dedicated && dedicated.length >= 16) return dedicated;
  const portal = process.env.SESSION_SECRET?.trim();
  if (portal && portal.length >= 16) return portal;
  if (process.env.NODE_ENV === "production") {
    throw new Error("TIKTOK_SESSION_SECRET or SESSION_SECRET must be set.");
  }
  return "kash-network-dev-tiktok-session-secret";
}

function bytesToBase64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function base64UrlToBytes(value: string) {
  const padded = value.replaceAll("-", "+").replaceAll("_", "/") + "===".slice((value.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function aesKey() {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sessionSecret()));
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function encryptHomelabTikTokPayload(payload: unknown) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(), new TextEncoder().encode(JSON.stringify(payload))),
  );
  const packed = new Uint8Array(iv.length + cipher.length);
  packed.set(iv, 0);
  packed.set(cipher, iv.length);
  return bytesToBase64Url(packed);
}

async function decryptHomelabTikTokPayload<T>(stored: string | undefined | null): Promise<T | null> {
  if (!stored) return null;
  try {
    const packed = base64UrlToBytes(stored);
    if (packed.length < 13) return null;
    const iv = packed.slice(0, 12);
    const cipher = packed.slice(12);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await aesKey(), cipher);
    return JSON.parse(new TextDecoder().decode(plain)) as T;
  } catch {
    return null;
  }
}

export async function readHomelabTikTokSession(request: Request): Promise<HomelabTikTokSession | null> {
  const session = await decryptHomelabTikTokPayload<HomelabTikTokSession>(
    readCookie(request.headers.get("cookie"), TIKTOK_SESSION_COOKIE),
  );
  if (!session?.accessToken || !session.openId) return null;
  if (session.expiresAt > Date.now() + 30_000) return session;
  if (!session.refreshToken || session.refreshExpiresAt <= Date.now()) return null;
  const clientKey = process.env.TIKTOK_CLIENT_KEY?.trim() ?? "";
  const clientSecret = process.env.TIKTOK_CLIENT_SECRET?.trim() ?? "";
  if (!clientKey || !clientSecret) return null;
  const response = await tiktokFetch(TIKTOK_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_key: clientKey,
      client_secret: clientSecret,
      grant_type: "refresh_token",
      refresh_token: session.refreshToken,
    }).toString(),
  });
  const body = await response.json().catch(() => ({})) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    refresh_expires_in?: number;
    open_id?: string;
    scope?: string;
  };
  if (!body.access_token || !body.open_id) return null;
  const now = Date.now();
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token || session.refreshToken,
    openId: body.open_id,
    scope: body.scope || session.scope,
    expiresAt: now + Math.max(60, Number(body.expires_in) || 7200) * 1000,
    refreshExpiresAt: now + Math.max(60, Number(body.refresh_expires_in) || 86400) * 1000,
  };
}

function grantedUpload(scope: string) {
  return scope.split(/[,\s]+/).map((item) => item.trim()).includes("video.upload");
}

async function downloadOutput(outputKey: string) {
  if (!r2Configured()) {
    return { ok: false as const, status: 503, error: "R2 is not configured. Set R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID, and R2_SECRET_ACCESS_KEY." };
  }
  const signed = presignR2Url({ method: "GET", key: outputKey });
  const response = await tiktokFetch(signed.url);
  if (!response.ok) {
    return { ok: false as const, status: 502, error: "Could not download the rendered clip from R2." };
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength <= 0) {
    return { ok: false as const, status: 502, error: "The rendered clip was empty." };
  }
  return { ok: true as const, bytes, mimeType: response.headers.get("content-type") || "video/mp4" };
}

export async function handoffClipToTikTokDrafts(input: {
  request: Request;
  outputKey: string;
  autoPost: boolean;
}) {
  if (input.autoPost !== false) {
    return { ok: false as const, status: 400, error: "autoPost must be false. Live posting is not allowed." };
  }
  const session = await readHomelabTikTokSession(input.request);
  if (!session) {
    return { ok: false as const, status: 401, error: "Connect TikTok at /kash-network before sending a draft." };
  }
  if (session.scope && !grantedUpload(session.scope)) {
    return { ok: false as const, status: 403, error: "video.upload was not granted. Reconnect TikTok and accept the upload permission." };
  }
  const downloaded = await downloadOutput(input.outputKey);
  if (!downloaded.ok) return downloaded;
  const plan = tiktokChunkPlan(downloaded.bytes.byteLength);
  const init = await tiktokFetch(TIKTOK_INBOX_INIT_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${session.accessToken}`,
      "Content-Type": "application/json; charset=UTF-8",
    },
    body: JSON.stringify({
      source_info: {
        source: "FILE_UPLOAD",
        video_size: downloaded.bytes.byteLength,
        chunk_size: plan.chunkSize,
        total_chunk_count: plan.totalChunkCount,
      },
    }),
  });
  const initBody = await init.json().catch(() => ({})) as {
    data?: { publish_id?: string; upload_url?: string };
    error?: { code?: string; message?: string };
  };
  if (!init.ok || (initBody.error?.code && initBody.error.code !== "ok") || !initBody.data?.publish_id || !initBody.data.upload_url) {
    return {
      ok: false as const,
      status: init.status >= 400 ? init.status : 502,
      error: initBody.error?.message || "TikTok did not start the inbox draft upload.",
    };
  }
  for (let index = 0; index < plan.totalChunkCount; index += 1) {
    const range = tiktokChunkRange(plan, downloaded.bytes.byteLength, index);
    const chunk = downloaded.bytes.slice(range.start, range.end + 1);
    const put = await tiktokFetch(initBody.data.upload_url, {
      method: "PUT",
      headers: {
        "Content-Type": downloaded.mimeType.includes("quicktime") ? "video/quicktime" : "video/mp4",
        "Content-Length": String(chunk.byteLength),
        "Content-Range": `bytes ${range.start}-${range.end}/${downloaded.bytes.byteLength}`,
      },
      body: chunk,
    });
    if (put.status !== 201 && put.status !== 206) {
      return { ok: false as const, status: 502, error: "TikTok rejected a draft upload chunk." };
    }
  }
  return {
    ok: true as const,
    publishId: initBody.data.publish_id,
    scope: "video.upload",
    autoPost: false as const,
  };
}
