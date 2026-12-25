import { setDealFolder } from "./bot-api";
import type { PortalDb } from "@/db";

type TokenCache = { token: string; expiresAt: number };
let tokenCache: TokenCache | null = null;

export type DriveFailureCode = "token" | "quota" | "timeout" | "permission" | "folder" | "drive";

/** Google's reason code and HTTP status, without the access token. */
export class DriveRequestError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(message: string, code: string, status: number) {
    super(message);
    this.name = "DriveRequestError";
    this.code = code;
    this.status = status;
  }
}

export function clearDriveTokenCache() {
  tokenCache = null;
}

type DriveErrorBody = {
  error?: string | {
    message?: string;
    status?: string;
    errors?: Array<{ reason?: string }>;
  };
};

export function driveRequestError(json: unknown, status: number, fallback: string) {
  const body = json && typeof json === "object" ? json as DriveErrorBody : {};
  const error = body.error;
  if (typeof error === "string") {
    return new DriveRequestError(error || fallback, error || String(status || "drive"), status);
  }
  const reason = error?.errors?.find((item) => item.reason)?.reason || error?.status || "";
  const message = error?.message || fallback;
  return new DriveRequestError(message, reason || String(status || "drive"), status);
}

export function classifyDriveError(error: unknown): {
  code: DriveFailureCode;
  google: string;
  status: number | null;
  message: string;
} {
  const message = error instanceof Error ? error.message : "Drive did not store the contract.";
  const status = error instanceof DriveRequestError ? error.status : null;
  const google = error instanceof DriveRequestError ? error.code : "";
  const blob = `${google} ${message} ${error instanceof Error ? error.name : ""}`.toLowerCase();
  if (google === "no_folder" || blob.includes("no drive folder")) {
    return { code: "folder", google, status, message };
  }
  if (
    status === 401
    || google === "config"
    || /invalid_grant|invalid_client|unauthorized_client|invalid_rapt|service account|private_key/.test(blob)
  ) {
    return { code: "token", google, status, message };
  }
  if (
    status === 429
    || /storagequotaexceeded|quotaexceeded|ratelimitexceeded|userratelimitexceeded|dailylimitexceeded/.test(blob)
  ) {
    return { code: "quota", google, status, message };
  }
  if (
    status === 408
    || status === 500
    || status === 502
    || status === 503
    || status === 504
    || /timeout|timed out|etimedout|econnreset|aborterror|fetch failed|backenderror/.test(blob)
  ) {
    return { code: "timeout", google, status, message };
  }
  if (status === 403 || /forbidden|insufficientpermissions|insufficientfilepermissions|notfound|filenotfound/.test(blob)) {
    return { code: "permission", google, status, message };
  }
  return { code: "drive", google, status, message };
}

export function driveFailureIsTransient(code: DriveFailureCode) {
  return code === "timeout";
}

async function readJson(response: Response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

export function driveConfigured() {
  if (process.env.GOOGLE_DRIVE_REFRESH_TOKEN && process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
    return true;
  }
  return Boolean(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
}

function bytesToBase64Url(bytes: ArrayBuffer | Uint8Array) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  for (const byte of view) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function pemToPkcs8(pem: string) {
  if (!pem.includes("BEGIN PRIVATE KEY")) {
    throw new Error("Service account private_key must be a PKCS8 key (BEGIN PRIVATE KEY).");
  }
  const body = pem.replace(/-----BEGIN PRIVATE KEY-----/, "").replace(/-----END PRIVATE KEY-----/, "").replace(/\s+/g, "");
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes.buffer;
}

async function signServiceAccount(email: string, privateKeyPem: string) {
  const header = bytesToBase64Url(new TextEncoder().encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const now = Math.floor(Date.now() / 1000);
  const payload = bytesToBase64Url(
    new TextEncoder().encode(
      JSON.stringify({
        iss: email,
        scope: "https://www.googleapis.com/auth/drive",
        aud: "https://oauth2.googleapis.com/token",
        iat: now,
        exp: now + 3600,
      }),
    ),
  );
  const signingInput = `${header}.${payload}`;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToPkcs8(privateKeyPem),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(signingInput));
  return `${signingInput}.${bytesToBase64Url(signature)}`;
}

async function fetchAccessToken() {
  if (tokenCache && tokenCache.expiresAt > Date.now() + 60_000) return tokenCache.token;
  let body: URLSearchParams;
  if (process.env.GOOGLE_DRIVE_REFRESH_TOKEN) {
    body = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: process.env.GOOGLE_DRIVE_REFRESH_TOKEN,
      client_id: process.env.GOOGLE_CLIENT_ID ?? "",
      client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
    });
  } else {
    const parsed = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? "{}") as {
      client_email?: string;
      private_key?: string;
    };
    if (!parsed.client_email || !parsed.private_key) {
      throw new DriveRequestError("GOOGLE_SERVICE_ACCOUNT_JSON needs client_email and private_key.", "config", 0);
    }
    const assertion = await signServiceAccount(parsed.client_email, parsed.private_key);
    body = new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    });
  }
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const json = (await readJson(response)) as { access_token?: string; expires_in?: number; error?: string } | null;
  const accessToken = json?.access_token;
  if (!response.ok || !accessToken) {
    if (json && typeof json.error === "string") {
      throw new DriveRequestError(json.error, json.error, response.status);
    }
    throw driveRequestError(json, response.status, "Google refused the Drive credential.");
  }
  tokenCache = { token: accessToken, expiresAt: Date.now() + (json?.expires_in ?? 3600) * 1000 };
  return accessToken;
}

async function driveFetch(url: string, init: RequestInit = {}) {
  const token = await fetchAccessToken();
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  return fetch(url, { ...init, headers });
}

export async function ensureDealFolder(input: { parentId: string; name: string; existingId: string | null }) {
  if (input.existingId) return input.existingId;
  const query = encodeURIComponent(
    `mimeType='application/vnd.google-apps.folder' and name='${input.name.replaceAll("'", "\\'")}' and '${input.parentId}' in parents and trashed=false`,
  );
  const listed = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name)&supportsAllDrives=true&includeItemsFromAllDrives=true`,
  );
  const listJson = await readJson(listed) as { files?: { id: string }[] } | null;
  if (!listed.ok) throw driveRequestError(listJson, listed.status, "Could not look up the Drive folder.");
  const listedId = listJson?.files?.[0]?.id;
  if (listedId) return listedId;
  const created = await driveFetch("https://www.googleapis.com/drive/v3/files?supportsAllDrives=true", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: input.name,
      mimeType: "application/vnd.google-apps.folder",
      parents: [input.parentId],
    }),
  });
  const createdJson = await readJson(created) as { id?: string } | null;
  const createdId = createdJson?.id;
  if (!created.ok || !createdId) throw driveRequestError(createdJson, created.status, "Could not create the Drive folder.");
  return createdId;
}

export async function openResumableSession(input: {
  folderId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
}) {
  const response = await driveFetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": input.mimeType || "application/octet-stream",
        "X-Upload-Content-Length": String(input.sizeBytes),
      },
      body: JSON.stringify({ name: input.filename, parents: [input.folderId] }),
    },
  );
  if (!response.ok) {
    const text = await response.text();
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
    if (parsed) throw driveRequestError(parsed, response.status, text.slice(0, 300) || "Drive did not start the upload.");
    throw new DriveRequestError(text.slice(0, 300) || "Drive did not start the upload.", String(response.status || "drive"), response.status);
  }
  const location = response.headers.get("location");
  if (!location) throw new Error("Drive did not return an upload session.");
  return location;
}

export async function forwardChunk(input: {
  sessionUrl: string;
  bytes: Uint8Array;
  start: number;
  end: number;
  total: number;
}) {
  const response = await fetch(input.sessionUrl, {
    method: "PUT",
    headers: {
      "Content-Range": `bytes ${input.start}-${input.end}/${input.total}`,
      "Content-Type": "application/octet-stream",
    },
    body: new Blob([input.bytes.buffer.slice(input.bytes.byteOffset, input.bytes.byteOffset + input.bytes.byteLength) as ArrayBuffer]),
  });
  if (response.status === 308) return { complete: false as const };
  if (response.ok) {
    const json = (await response.json()) as { id?: string };
    return {
      complete: true as const,
      fileId: json.id ?? null,
      fileUrl: json.id ? `https://drive.google.com/file/d/${json.id}/view` : null,
    };
  }
  const text = await response.text();
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  if (parsed) throw driveRequestError(parsed, response.status, text.slice(0, 300) || `Drive rejected the chunk (${response.status}).`);
  throw new DriveRequestError(text.slice(0, 300) || `Drive rejected the chunk (${response.status}).`, String(response.status || "drive"), response.status);
}

export function driveFileReady(fileId: string | null | undefined) {
  return Boolean(fileId && fileId !== "demo-not-uploaded");
}

/** Stream a stored Drive file. Forwards Range so Safari can play with 206. */
export async function openDriveMedia(fileId: string, rangeHeader: string | null) {
  const headers = new Headers();
  if (rangeHeader) headers.set("Range", rangeHeader);
  const response = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
    { headers },
  );
  if (response.status === 416) {
    return { ok: false as const, status: 416 as const, size: null, body: null, contentRange: response.headers.get("content-range") };
  }
  if (!response.ok && response.status !== 206) {
    const text = await response.text();
    throw new Error(text.slice(0, 300) || `Drive did not return the video (${response.status}).`);
  }
  const contentRange = response.headers.get("content-range");
  const lengthHeader = response.headers.get("content-length");
  const sizeFromRange = contentRange?.match(/\/(\d+)\s*$/)?.[1];
  const size = sizeFromRange ? Number(sizeFromRange) : lengthHeader ? Number(lengthHeader) : null;
  return {
    ok: true as const,
    status: (response.status === 206 ? 206 : 200) as 200 | 206,
    size: Number.isFinite(size) ? size : null,
    body: response.body,
    contentRange,
    contentType: response.headers.get("content-type"),
  };
}

export async function prepareDriveFolder(
  db: PortalDb,
  deal: { id: string; brand: string; driveFolderId: string | null; creatorFolderId: string | null },
) {
  const parentId = deal.creatorFolderId || process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID || "";
  if (!parentId) {
    throw new DriveRequestError(
      "This creator has no Drive folder yet. Set creators.drive_folder_id or GOOGLE_DRIVE_ROOT_FOLDER_ID.",
      "no_folder",
      0,
    );
  }
  const folderId = await ensureDealFolder({ parentId, name: deal.brand, existingId: deal.driveFolderId });
  if (folderId !== deal.driveFolderId) await setDealFolder(db, deal.id, folderId);
  return folderId;
}

/** Brand folder, then an Emails subfolder. The subfolder id is not written onto the deal. */
export async function prepareEmailsFolder(
  db: PortalDb,
  deal: { id: string; brand: string; driveFolderId: string | null; creatorFolderId: string | null },
) {
  const brandFolderId = await prepareDriveFolder(db, deal);
  return ensureDealFolder({ parentId: brandFolderId, name: "04 Emails", existingId: null });
}

/** Brand folder, then a Contracts subfolder. The subfolder id is not written onto the deal. */
export async function prepareContractsFolder(
  db: PortalDb,
  deal: { id: string; brand: string; driveFolderId: string | null; creatorFolderId: string | null },
) {
  const brandFolderId = await prepareDriveFolder(db, deal);
  return ensureDealFolder({ parentId: brandFolderId, name: "02 Contracts", existingId: null });
}

export async function uploadDriveFile(input: {
  folderId: string;
  filename: string;
  mimeType: string;
  bytes: Uint8Array;
}) {
  const boundary = `mm-${crypto.randomUUID()}`;
  const meta = JSON.stringify({ name: input.filename, parents: [input.folderId] });
  const preamble = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${input.mimeType || "application/octet-stream"}\r\n\r\n`;
  const ending = `\r\n--${boundary}--`;
  const head = new TextEncoder().encode(preamble);
  const tail = new TextEncoder().encode(ending);
  const body = new Uint8Array(head.length + input.bytes.length + tail.length);
  body.set(head, 0);
  body.set(input.bytes, head.length);
  body.set(tail, head.length + input.bytes.length);
  const response = await driveFetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id",
    {
      method: "POST",
      headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
      body,
    },
  );
  const json = await readJson(response) as { id?: string } | null;
  const fileId = json?.id;
  if (!response.ok || !fileId) {
    throw driveRequestError(json, response.status, "Drive did not store the contract.");
  }
  return { fileId, fileUrl: `https://drive.google.com/file/d/${fileId}/view` };
}
