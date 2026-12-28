/** Demo clips stay under typical Worker body limits when sent as TikTok-aligned chunks. */
export const TIKTOK_DEMO_MAX_BYTES = 50 * 1024 * 1024;
export const TIKTOK_MIN_CHUNK_BYTES = 5 * 1024 * 1024;
export const TIKTOK_MAX_SINGLE_CHUNK_BYTES = 64 * 1024 * 1024;
export const TIKTOK_BROWSER_CHUNK_BYTES = 8 * 1024 * 1024;

export type TikTokChunkPlan = {
  chunkSize: number;
  totalChunkCount: number;
};

export function tiktokChunkPlan(videoSize: number): TikTokChunkPlan {
  if (!Number.isFinite(videoSize) || videoSize <= 0) {
    throw new Error("Video size must be a positive number of bytes.");
  }
  if (videoSize < TIKTOK_MIN_CHUNK_BYTES || videoSize <= TIKTOK_BROWSER_CHUNK_BYTES) {
    return { chunkSize: videoSize, totalChunkCount: 1 };
  }
  if (videoSize <= TIKTOK_MAX_SINGLE_CHUNK_BYTES && videoSize <= TIKTOK_DEMO_MAX_BYTES) {
    const chunkSize = TIKTOK_BROWSER_CHUNK_BYTES;
    const totalChunkCount = Math.floor(videoSize / chunkSize);
    if (totalChunkCount <= 1) return { chunkSize: videoSize, totalChunkCount: 1 };
    return { chunkSize, totalChunkCount };
  }
  const chunkSize = TIKTOK_BROWSER_CHUNK_BYTES;
  return { chunkSize, totalChunkCount: Math.max(1, Math.floor(videoSize / chunkSize)) };
}

export function tiktokChunkRange(plan: TikTokChunkPlan, sizeBytes: number, index: number) {
  const start = index * plan.chunkSize;
  const last = index === plan.totalChunkCount - 1;
  const end = last ? sizeBytes - 1 : start + plan.chunkSize - 1;
  return { start, end, length: end - start + 1 };
}

export function allowedTikTokDemoVideo(file: { name: string; type: string; size: number }) {
  const name = file.name.trim() || "That file";
  if (!Number.isFinite(file.size) || file.size <= 0) return `${name} is empty. Choose the video again.`;
  if (file.size > TIKTOK_DEMO_MAX_BYTES) {
    return `${name} is larger than 50 MB. Use a shorter Sandbox demo clip.`;
  }
  const type = file.type.trim().toLowerCase();
  const lower = name.toLowerCase();
  if (type === "video/mp4" || type === "video/quicktime" || lower.endsWith(".mp4") || lower.endsWith(".mov")) return null;
  return `${name} isn't an MP4 or MOV. Choose a demo clip TikTok accepts.`;
}

export function isKashStudioPath(pathname: string) {
  return pathname === "/kash-network/studio"
    || pathname.startsWith("/kash-network/studio/")
    || pathname === "/portal/kash-network/studio"
    || pathname.startsWith("/portal/kash-network/studio/");
}

export function isKashNetworkPath(pathname: string) {
  if (isKashStudioPath(pathname)) return false;
  return pathname === "/kash-network"
    || pathname.startsWith("/kash-network/")
    || pathname === "/portal/kash-network"
    || pathname.startsWith("/portal/kash-network/");
}
