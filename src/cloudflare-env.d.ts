interface CloudflareEnv {
  DB: import("@cloudflare/workers-types").D1Database;
  SESSIONS: import("@cloudflare/workers-types").KVNamespace;
  COMMUNITY_PHOTOS?: import("@cloudflare/workers-types").R2Bucket;
  DRAFT_MEDIA?: import("@cloudflare/workers-types").R2Bucket;
}
