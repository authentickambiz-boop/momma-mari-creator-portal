/** Inbox draft chunks. Kept local so this PR does not edit the public /kash-network demo. */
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
  if (videoSize <= TIKTOK_MAX_SINGLE_CHUNK_BYTES) {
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
