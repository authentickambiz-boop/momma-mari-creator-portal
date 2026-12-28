import { appBaseUrl, publicBasePath } from "./format";
import { tiktokChunkPlan } from "./tiktok-sandbox-client";

export {
  allowedTikTokDemoVideo,
  isKashNetworkPath,
  TIKTOK_BROWSER_CHUNK_BYTES,
  TIKTOK_DEMO_MAX_BYTES,
  TIKTOK_MAX_SINGLE_CHUNK_BYTES,
  TIKTOK_MIN_CHUNK_BYTES,
  tiktokChunkPlan,
  tiktokChunkRange,
  type TikTokChunkPlan,
} from "./tiktok-sandbox-client";

/** App Review scopes only. Never add video.publish, video.manage, or Share Kit. */
export const TIKTOK_SANDBOX_SCOPES = ["user.info.basic", "video.list", "video.upload"] as const;
export const TIKTOK_SANDBOX_SCOPE_STRING = TIKTOK_SANDBOX_SCOPES.join(",");

export const TIKTOK_AUTHORIZE_URL = "https://www.tiktok.com/v2/auth/authorize/";
export const TIKTOK_TOKEN_URL = "https://open.tiktokapis.com/v2/oauth/token/";
export const TIKTOK_REVOKE_URL = "https://open.tiktokapis.com/v2/oauth/revoke/";
export const TIKTOK_USER_INFO_URL = "https://open.tiktokapis.com/v2/user/info/";
export const TIKTOK_VIDEO_LIST_URL = "https://open.tiktokapis.com/v2/video/list/";
export const TIKTOK_INBOX_INIT_URL = "https://open.tiktokapis.com/v2/post/publish/inbox/video/init/";
export const TIKTOK_PUBLISH_STATUS_URL = "https://open.tiktokapis.com/v2/post/publish/status/fetch/";

export const TIKTOK_STATE_COOKIE = "kash_tt_state";
export const TIKTOK_SESSION_COOKIE = "kash_tt_session";
export const TIKTOK_UPLOAD_COOKIE = "kash_tt_upload";

export const TIKTOK_CALLBACK_PATH = "/kash-network/api/tiktok/callback";
export const TIKTOK_PAGE_PATH = "/kash-network";

const STATE_TTL_MS = 10 * 60 * 1000;
const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;
const UPLOAD_MAX_AGE_SECONDS = 60 * 60;

export type TikTokSession = {
  accessToken: string;
  refreshToken: string;
  openId: string;
  scope: string;
  expiresAt: number;
  refreshExpiresAt: number;
};

export type TikTokUploadSession = {
  publishId: string;
  uploadUrl: string;
  mimeType: string;
  sizeBytes: number;
  chunkSize: number;
  totalChunkCount: number;
  nextChunkIndex: number;
};

export type TikTokProfile = {
  openId: string;
  unionId: string | null;
  displayName: string | null;
  avatarUrl: string | null;
};

export type TikTokVideo = {
  id: string;
  title: string | null;
  coverImageUrl: string | null;
  shareUrl: string | null;
  embedLink: string | null;
  createTime: number | null;
  duration: number | null;
};

type FetchLike = typeof fetch;

let fetchForTests: FetchLike | null = null;

export function setTikTokFetchForTests(next: FetchLike | null) {
  fetchForTests = next;
}

function tiktokFetch(input: RequestInfo | URL, init?: RequestInit) {
  return (fetchForTests ?? fetch)(input, init);
}

export function tiktokConfigured() {
  return Boolean(process.env.TIKTOK_CLIENT_KEY?.trim() && process.env.TIKTOK_CLIENT_SECRET?.trim());
}

export function tiktokClientKey() {
  return process.env.TIKTOK_CLIENT_KEY?.trim() ?? "";
}

function tiktokClientSecret() {
  return process.env.TIKTOK_CLIENT_SECRET?.trim() ?? "";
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

async function hmac(value: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(sessionSecret()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return bytesToBase64Url(new Uint8Array(signature));
}

async function aesKey() {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sessionSecret()));
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function encryptTikTokPayload(payload: unknown) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(), new TextEncoder().encode(JSON.stringify(payload))),
  );
  const packed = new Uint8Array(iv.length + cipher.length);
  packed.set(iv, 0);
  packed.set(cipher, iv.length);
  return bytesToBase64Url(packed);
}

export async function decryptTikTokPayload<T>(stored: string | undefined | null): Promise<T | null> {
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

export async function createTikTokOAuthState() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const nonce = bytesToBase64Url(bytes);
  const exp = Date.now() + STATE_TTL_MS;
  const payload = `${nonce}.${exp}`;
  return `${payload}.${await hmac(payload)}`;
}

export async function verifyTikTokOAuthState(cookie: string | undefined, returned: string | null) {
  if (!cookie || !returned || cookie !== returned) return false;
  const parts = cookie.split(".");
  if (parts.length !== 3) return false;
  const payload = `${parts[0]}.${parts[1]}`;
  const expected = await hmac(payload);
  if (expected !== parts[2]) return false;
  return Number(parts[1]) > Date.now();
}

export function tiktokCookieOptions(maxAge: number, request?: Request) {
  const https = request ? new URL(request.url).protocol === "https:" : (process.env.APP_BASE_URL ?? "").startsWith("https://");
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: https || (process.env.APP_BASE_URL ?? "").startsWith("https://"),
    path: "/",
    maxAge,
  };
}

export function tiktokStateCookieOptions(request?: Request) {
  return tiktokCookieOptions(600, request);
}

export function tiktokSessionCookieOptions(request?: Request) {
  return tiktokCookieOptions(SESSION_MAX_AGE_SECONDS, request);
}

export function tiktokUploadCookieOptions(request?: Request) {
  return tiktokCookieOptions(UPLOAD_MAX_AGE_SECONDS, request);
}

export function clearTikTokCookieOptions(request?: Request) {
  return tiktokCookieOptions(0, request);
}

/**
 * TikTok requires an exact registered redirect URI.
 * Prefer TIKTOK_REDIRECT_URI. Otherwise use APP_BASE_URL (includes /portal in production)
 * or the incoming request origin plus the Webflow mount path.
 */
export function tiktokRedirectUri(request?: Request) {
  const configured = process.env.TIKTOK_REDIRECT_URI?.trim();
  if (configured) return configured.replace(/\/$/, "");
  const appBase = process.env.APP_BASE_URL?.replace(/\/$/, "");
  // Production keeps the Webflow mount from APP_BASE_URL. Local requests keep the browser host.
  if (appBase?.startsWith("https://")) return `${appBase}${TIKTOK_CALLBACK_PATH}`;
  if (request) {
    const url = new URL(request.url);
    const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || url.host;
    const proto = request.headers.get("x-forwarded-proto") || url.protocol.replace(":", "");
    const mounted = url.pathname.startsWith("/portal/") || url.pathname === "/portal" ? "/portal" : publicBasePath();
    return `${proto}://${host}${mounted}${TIKTOK_CALLBACK_PATH}`;
  }
  if (appBase) return `${appBase}${TIKTOK_CALLBACK_PATH}`;
  return `${appBaseUrl()}${TIKTOK_CALLBACK_PATH}`;
}

export function tiktokPageUrl(request: Request, query?: Record<string, string>) {
  const redirect = new URL(tiktokRedirectUri(request));
  const page = new URL(`${redirect.origin}${redirect.pathname.replace(/\/api\/tiktok\/callback$/, "")}`);
  if (query) {
    for (const [key, value] of Object.entries(query)) page.searchParams.set(key, value);
  }
  return page.toString();
}

export function tiktokAuthorizeUrl(state: string, redirectUri: string) {
  const url = new URL(TIKTOK_AUTHORIZE_URL);
  url.searchParams.set("client_key", tiktokClientKey());
  url.searchParams.set("scope", TIKTOK_SANDBOX_SCOPE_STRING);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("state", state);
  // Force the consent screen so App Review can record the full authorization step.
  url.searchParams.set("disable_auto_auth", "1");
  return url.toString();
}

function formBody(fields: Record<string, string>) {
  return new URLSearchParams(fields).toString();
}

type TokenResponse = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  refresh_expires_in?: number;
  open_id?: string;
  scope?: string;
  token_type?: string;
  error?: string;
  error_description?: string;
};

function sessionFromToken(body: TokenResponse, previous?: TikTokSession | null): TikTokSession | null {
  if (!body.access_token || !body.open_id) return null;
  const now = Date.now();
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token || previous?.refreshToken || "",
    openId: body.open_id,
    scope: body.scope || previous?.scope || "",
    expiresAt: now + Math.max(60, Number(body.expires_in) || 7200) * 1000,
    refreshExpiresAt: now + Math.max(60, Number(body.refresh_expires_in) || 86400) * 1000,
  };
}

export async function exchangeTikTokCode(code: string, redirectUri: string) {
  const response = await tiktokFetch(TIKTOK_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: formBody({
      client_key: tiktokClientKey(),
      client_secret: tiktokClientSecret(),
      code,
      grant_type: "authorization_code",
      redirect_uri: redirectUri,
    }),
  });
  const body = await response.json().catch(() => ({})) as TokenResponse;
  const session = sessionFromToken(body);
  if (!session) {
    return { ok: false as const, error: body.error_description || body.error || "TikTok did not return an access token." };
  }
  return { ok: true as const, session };
}

export async function refreshTikTokSession(session: TikTokSession) {
  if (!session.refreshToken) return null;
  const response = await tiktokFetch(TIKTOK_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: formBody({
      client_key: tiktokClientKey(),
      client_secret: tiktokClientSecret(),
      grant_type: "refresh_token",
      refresh_token: session.refreshToken,
    }),
  });
  const body = await response.json().catch(() => ({})) as TokenResponse;
  return sessionFromToken(body, session);
}

export async function revokeTikTokSession(session: TikTokSession) {
  if (!session.accessToken) return;
  await tiktokFetch(TIKTOK_REVOKE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: formBody({
      client_key: tiktokClientKey(),
      client_secret: tiktokClientSecret(),
      token: session.accessToken,
    }),
  }).catch(() => undefined);
}

export async function readTikTokSession(raw: string | undefined | null): Promise<TikTokSession | null> {
  const session = await decryptTikTokPayload<TikTokSession>(raw);
  if (!session?.accessToken || !session.openId) return null;
  if (session.expiresAt > Date.now() + 30_000) return session;
  if (session.refreshExpiresAt <= Date.now()) return null;
  return refreshTikTokSession(session);
}

export function grantedSandboxScopes(scope: string) {
  const granted = new Set(scope.split(/[,\s]+/).map((item) => item.trim()).filter(Boolean));
  return TIKTOK_SANDBOX_SCOPES.filter((item) => granted.has(item));
}

export function missingSandboxScopes(scope: string) {
  const granted = new Set(grantedSandboxScopes(scope));
  return TIKTOK_SANDBOX_SCOPES.filter((item) => !granted.has(item));
}

type TikTokApiError = { code?: string; message?: string; log_id?: string };

async function tiktokJson<T>(url: string, accessToken: string, init?: RequestInit) {
  const response = await tiktokFetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers ?? {}),
    },
  });
  const body = await response.json().catch(() => ({})) as { data?: T; error?: TikTokApiError };
  const code = body.error?.code;
  if (!response.ok || (code && code !== "ok")) {
    return {
      ok: false as const,
      status: response.status,
      error: body.error?.message || code || `TikTok request failed (${response.status}).`,
      code: code || String(response.status),
    };
  }
  return { ok: true as const, data: (body.data ?? {}) as T };
}

export async function fetchTikTokProfile(accessToken: string) {
  const fields = "open_id,union_id,avatar_url,avatar_url_100,avatar_large_url,display_name";
  const result = await tiktokJson<{ user?: Record<string, string> }>(
    `${TIKTOK_USER_INFO_URL}?fields=${encodeURIComponent(fields)}`,
    accessToken,
  );
  if (!result.ok) return result;
  const user = result.data.user ?? {};
  const profile: TikTokProfile = {
    openId: user.open_id || "",
    unionId: user.union_id || null,
    displayName: user.display_name || null,
    avatarUrl: user.avatar_large_url || user.avatar_url || user.avatar_url_100 || null,
  };
  return { ok: true as const, profile };
}

export async function fetchTikTokVideos(accessToken: string) {
  const fields = "id,title,video_description,create_time,cover_image_url,share_url,embed_link,duration";
  const result = await tiktokJson<{ videos?: Array<Record<string, unknown>>; cursor?: number; has_more?: boolean }>(
    `${TIKTOK_VIDEO_LIST_URL}?fields=${encodeURIComponent(fields)}`,
    accessToken,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ max_count: 20 }),
    },
  );
  if (!result.ok) return result;
  const videos: TikTokVideo[] = (result.data.videos ?? []).map((row) => ({
    id: String(row.id ?? ""),
    title: typeof row.title === "string" && row.title ? row.title : (typeof row.video_description === "string" ? row.video_description : null),
    coverImageUrl: typeof row.cover_image_url === "string" ? row.cover_image_url : null,
    shareUrl: typeof row.share_url === "string" ? row.share_url : null,
    embedLink: typeof row.embed_link === "string" ? row.embed_link : null,
    createTime: typeof row.create_time === "number" ? row.create_time : null,
    duration: typeof row.duration === "number" ? row.duration : null,
  })).filter((video) => video.id);
  return { ok: true as const, videos, hasMore: Boolean(result.data.has_more) };
}

export function tiktokUploadMime(filename: string, mimeType: string) {
  const type = mimeType.trim().toLowerCase();
  if (type === "video/mp4" || type === "video/quicktime") return type;
  if (filename.toLowerCase().endsWith(".mov")) return "video/quicktime";
  return "video/mp4";
}

export async function initTikTokInboxUpload(accessToken: string, sizeBytes: number) {
  const plan = tiktokChunkPlan(sizeBytes);
  const result = await tiktokJson<{ publish_id?: string; upload_url?: string }>(
    TIKTOK_INBOX_INIT_URL,
    accessToken,
    {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=UTF-8" },
      body: JSON.stringify({
        source_info: {
          source: "FILE_UPLOAD",
          video_size: sizeBytes,
          chunk_size: plan.chunkSize,
          total_chunk_count: plan.totalChunkCount,
        },
      }),
    },
  );
  if (!result.ok) return result;
  if (!result.data.publish_id || !result.data.upload_url) {
    return { ok: false as const, status: 502, error: "TikTok did not return an upload URL.", code: "missing_upload_url" };
  }
  return {
    ok: true as const,
    publishId: result.data.publish_id,
    uploadUrl: result.data.upload_url,
    plan,
  };
}

export async function putTikTokUploadChunk(input: {
  uploadUrl: string;
  mimeType: string;
  bytes: Uint8Array;
  start: number;
  end: number;
  total: number;
}) {
  const response = await tiktokFetch(input.uploadUrl, {
    method: "PUT",
    headers: {
      "Content-Type": input.mimeType,
      "Content-Length": String(input.bytes.byteLength),
      "Content-Range": `bytes ${input.start}-${input.end}/${input.total}`,
    },
    body: input.bytes.buffer.slice(input.bytes.byteOffset, input.bytes.byteOffset + input.bytes.byteLength) as ArrayBuffer,
  });
  if (response.status === 201 || response.status === 206) {
    return { ok: true as const, status: response.status, complete: response.status === 201 };
  }
  const text = await response.text().catch(() => "");
  return {
    ok: false as const,
    status: response.status,
    error: text.slice(0, 300) || `TikTok rejected the video chunk (${response.status}).`,
  };
}

export async function fetchTikTokPublishStatus(accessToken: string, publishId: string) {
  const result = await tiktokJson<{
    status?: string;
    fail_reason?: string;
    uploaded_bytes?: number;
    publicaly_available_post_id?: number[];
  }>(TIKTOK_PUBLISH_STATUS_URL, accessToken, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=UTF-8" },
    body: JSON.stringify({ publish_id: publishId }),
  });
  if (!result.ok) return result;
  return {
    ok: true as const,
    status: result.data.status || "PROCESSING_UPLOAD",
    failReason: result.data.fail_reason || null,
    uploadedBytes: typeof result.data.uploaded_bytes === "number" ? result.data.uploaded_bytes : null,
  };
}

export async function loadKashTikTokView(rawCookie: string | undefined | null) {
  if (!tiktokConfigured()) {
    return {
      configured: false as const,
      connected: false as const,
      scopes: [...TIKTOK_SANDBOX_SCOPES],
      error: "TikTok Sandbox credentials are not set on this server.",
      session: null as TikTokSession | null,
    };
  }
  const session = await readTikTokSession(rawCookie);
  if (!session) {
    return {
      configured: true as const,
      connected: false as const,
      scopes: [...TIKTOK_SANDBOX_SCOPES],
      session: null as TikTokSession | null,
    };
  }
  const profileResult = await fetchTikTokProfile(session.accessToken);
  const videosResult = grantedSandboxScopes(session.scope).includes("video.list")
    ? await fetchTikTokVideos(session.accessToken)
    : { ok: false as const, error: "video.list was not granted.", videos: [] as TikTokVideo[] };
  return {
    configured: true as const,
    connected: true as const,
    scopes: [...TIKTOK_SANDBOX_SCOPES],
    grantedScopes: grantedSandboxScopes(session.scope),
    missingScopes: missingSandboxScopes(session.scope),
    openId: session.openId,
    profile: profileResult.ok ? profileResult.profile : null,
    profileError: profileResult.ok ? null : profileResult.error,
    videos: videosResult.ok ? videosResult.videos : [],
    videosError: videosResult.ok ? null : videosResult.error,
    emptyVideos: videosResult.ok ? videosResult.videos.length === 0 : false,
    session,
  };
}

export function readCookie(header: string | null, name: string) {
  if (!header) return undefined;
  const parts = header.split(";");
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(`${name}=`)) return decodeURIComponent(trimmed.slice(name.length + 1));
  }
  return undefined;
}
