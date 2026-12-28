import { createHash, createHmac } from "node:crypto";

export const HOMELAB_MEDIA_MAX_BYTES_DEFAULT = 512 * 1024 * 1024;
export const HOMELAB_SIGN_EXPIRES_SECONDS = 15 * 60;

export type R2Config = {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
};

export function r2Config(): R2Config | null {
  const endpoint = process.env.R2_ENDPOINT?.trim() ?? "";
  const bucket = process.env.R2_BUCKET?.trim() ?? "";
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim() ?? "";
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim() ?? "";
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return null;
  return {
    endpoint: endpoint.replace(/\/$/, ""),
    bucket,
    accessKeyId,
    secretAccessKey,
    region: process.env.R2_REGION?.trim() || "auto",
  };
}

export function r2Configured() {
  return r2Config() !== null;
}

export function homelabMediaMaxBytes() {
  const raw = Number(process.env.HOMELAB_MEDIA_MAX_BYTES);
  if (Number.isFinite(raw) && raw > 0) return Math.floor(raw);
  return HOMELAB_MEDIA_MAX_BYTES_DEFAULT;
}

export function isSafeHomelabKey(key: string) {
  if (typeof key !== "string") return false;
  const trimmed = key.trim();
  if (!trimmed || trimmed.length > 512) return false;
  if (trimmed.startsWith("/") || trimmed.includes("..") || trimmed.includes("\\") || trimmed.includes("\0")) return false;
  if (!/^[A-Za-z0-9._\-\/]+$/.test(trimmed)) return false;
  return trimmed.startsWith("homelab/") || trimmed.startsWith("creators/");
}

function sha256Hex(value: string) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function hmac(key: Buffer | string, value: string) {
  return createHmac("sha256", key).update(value, "utf8").digest();
}

function awsEncode(value: string) {
  return encodeURIComponent(value).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

function encodeKeyPath(key: string) {
  return key.split("/").map(awsEncode).join("/");
}

function amzDate(now: Date) {
  return now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function signingKey(secret: string, dateStamp: string, region: string) {
  const kDate = hmac(`AWS4${secret}`, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, "s3");
  return hmac(kService, "aws4_request");
}

export function presignR2Url(input: {
  method: "GET" | "PUT";
  key: string;
  expiresSeconds?: number;
  now?: Date;
  config?: R2Config;
}) {
  const config = input.config ?? r2Config();
  if (!config) {
    throw new Error("R2 is not configured.");
  }
  const now = input.now ?? new Date();
  const expiresSeconds = input.expiresSeconds ?? HOMELAB_SIGN_EXPIRES_SECONDS;
  const url = new URL(config.endpoint);
  const host = url.host;
  const dateTime = amzDate(now);
  const dateStamp = dateTime.slice(0, 8);
  const credential = `${config.accessKeyId}/${dateStamp}/${config.region}/s3/aws4_request`;
  const canonicalUri = `/${awsEncode(config.bucket)}/${encodeKeyPath(input.key)}`;
  const query: Record<string, string> = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": credential,
    "X-Amz-Date": dateTime,
    "X-Amz-Expires": String(expiresSeconds),
    "X-Amz-SignedHeaders": "host",
  };
  const canonicalQuery = Object.keys(query)
    .sort()
    .map((name) => `${awsEncode(name)}=${awsEncode(query[name] ?? "")}`)
    .join("&");
  const canonicalHeaders = `host:${host}\n`;
  const canonicalRequest = [
    input.method,
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    "host",
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    dateTime,
    `${dateStamp}/${config.region}/s3/aws4_request`,
    sha256Hex(canonicalRequest),
  ].join("\n");
  const signature = createHmac("sha256", signingKey(config.secretAccessKey, dateStamp, config.region))
    .update(stringToSign, "utf8")
    .digest("hex");
  const signed = `${config.endpoint}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
  const expiresAt = new Date(now.getTime() + expiresSeconds * 1000).toISOString();
  return { url: signed, method: input.method, expiresAt, key: input.key };
}

export function signUpload(input: { key: unknown; contentType: unknown; sizeBytes: unknown }) {
  if (!r2Configured()) {
    return { status: 503 as const, body: { error: "R2 is not configured. Set R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID, and R2_SECRET_ACCESS_KEY." } };
  }
  if (typeof input.key !== "string" || !isSafeHomelabKey(input.key)) {
    return { status: 400 as const, body: { error: "key must be a safe homelab/ or creators/ object key." } };
  }
  if (typeof input.contentType !== "string" || !input.contentType.trim()) {
    return { status: 400 as const, body: { error: "contentType is required." } };
  }
  const sizeBytes = Number(input.sizeBytes);
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return { status: 400 as const, body: { error: "sizeBytes must be a positive number." } };
  }
  if (sizeBytes > homelabMediaMaxBytes()) {
    return { status: 400 as const, body: { error: `sizeBytes exceeds the ${homelabMediaMaxBytes()} byte limit.` } };
  }
  const signed = presignR2Url({ method: "PUT", key: input.key.trim() });
  return { status: 200 as const, body: signed };
}

export function signDownload(input: { key: unknown }) {
  if (!r2Configured()) {
    return { status: 503 as const, body: { error: "R2 is not configured. Set R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID, and R2_SECRET_ACCESS_KEY." } };
  }
  if (typeof input.key !== "string" || !isSafeHomelabKey(input.key)) {
    return { status: 400 as const, body: { error: "key must be a safe homelab/ or creators/ object key." } };
  }
  const signed = presignR2Url({ method: "GET", key: input.key.trim() });
  return { status: 200 as const, body: signed };
}
