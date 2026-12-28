-- Home-lab job queue, clip reviews, and creator style profiles.
-- Open PR 245 already uses 0078, and main already has 0077, so this file is 0079.
-- auto_post is stored as 0 and the API always forces autoPost false.

CREATE TABLE homelab_jobs (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  status TEXT NOT NULL,
  creator_id TEXT NOT NULL,
  source_key TEXT NOT NULL,
  source_url TEXT,
  params_json TEXT NOT NULL DEFAULT '{}',
  auto_post INTEGER NOT NULL DEFAULT 0,
  priority INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  attempt INTEGER NOT NULL DEFAULT 0,
  claimed_by TEXT,
  claimed_at TEXT,
  lease_expires_at TEXT,
  progress_pct INTEGER,
  message TEXT,
  output_key TEXT,
  output_sha256 TEXT,
  size_bytes INTEGER,
  score_report_json TEXT,
  style_update_json TEXT,
  error TEXT,
  host_metrics_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX homelab_jobs_status_priority ON homelab_jobs (status, priority, created_at);
CREATE INDEX homelab_jobs_creator ON homelab_jobs (creator_id, created_at);
CREATE INDEX homelab_jobs_type ON homelab_jobs (type, status);
CREATE INDEX homelab_jobs_lease ON homelab_jobs (status, lease_expires_at);

CREATE TABLE homelab_reviews (
  id TEXT PRIMARY KEY,
  creator_id TEXT NOT NULL,
  render_job_id TEXT NOT NULL,
  score_job_id TEXT NOT NULL,
  source_key TEXT NOT NULL,
  output_key TEXT NOT NULL,
  score_report_json TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  decision TEXT,
  notes TEXT,
  rating INTEGER,
  tiktok_publish_id TEXT,
  auto_post INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX homelab_reviews_render_score ON homelab_reviews (render_job_id, score_job_id);
CREATE INDEX homelab_reviews_creator_status ON homelab_reviews (creator_id, status, created_at);

CREATE TABLE homelab_style_profiles (
  creator_id TEXT PRIMARY KEY,
  profile_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
);

CREATE TABLE homelab_workers (
  worker_id TEXT PRIMARY KEY,
  last_seen_at TEXT NOT NULL,
  backpressure INTEGER NOT NULL DEFAULT 0,
  backpressure_reason TEXT,
  accept_types_json TEXT,
  claim INTEGER NOT NULL DEFAULT 1,
  max_jobs INTEGER,
  host_metrics_json TEXT
);
