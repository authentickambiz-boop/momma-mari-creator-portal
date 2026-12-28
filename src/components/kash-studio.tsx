"use client";

import { useMemo, useState } from "react";
import { withBasePath } from "@/lib/format";

type Job = {
  id: string;
  type: string;
  status: string;
  creatorId: string;
  sourceKey: string;
  autoPost: boolean;
  attempt: number;
  maxAttempts: number;
  progressPct: number | null;
  message: string | null;
  error: string | null;
};

type ScoreReport = {
  overall?: number;
  hook?: number;
  pacing?: number;
  captions?: number;
  brandFit?: number;
  notes?: string;
  [key: string]: unknown;
};

type Review = {
  id: string;
  creatorId: string;
  outputKey: string;
  sourceKey: string;
  scoreReport: ScoreReport | null;
  autoPost: boolean;
};

type Entitlement = {
  allowed: boolean;
  enforced: boolean;
  plan: string | null;
  accountTier: string | null;
  subscriptionStatus: string | null;
  reason: string;
};

function scoreEntries(report: ScoreReport | null) {
  if (!report) return [];
  return Object.entries(report).filter(([key, value]) => key !== "notes" && (typeof value === "number" || typeof value === "string"));
}

export function KashStudio({
  initialJobs,
  initialReviews,
  entitlement,
  creatorId,
}: {
  initialJobs: Job[];
  initialReviews: Review[];
  entitlement: Entitlement;
  creatorId: string | null;
}) {
  const [jobs, setJobs] = useState(initialJobs);
  const [reviews, setReviews] = useState(initialReviews);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const queued = useMemo(() => jobs.filter((job) => job.status === "queued" || job.status === "claimed" || job.status === "running"), [jobs]);

  async function refresh() {
    const [jobRes, reviewRes] = await Promise.all([
      fetch(withBasePath("/api/homelab/jobs?limit=50"), { credentials: "include", cache: "no-store" }),
      fetch(withBasePath("/api/homelab/reviews"), { credentials: "include", cache: "no-store" }),
    ]);
    if (jobRes.ok) {
      const body = await jobRes.json() as { jobs?: Job[] };
      setJobs(body.jobs ?? []);
    }
    if (reviewRes.ok) {
      const body = await reviewRes.json() as { reviews?: Review[] };
      setReviews(body.reviews ?? []);
    }
  }

  async function decide(reviewId: string, decision: "approve" | "request_changes" | "send_to_tiktok_drafts") {
    setBusyId(reviewId);
    setMessage(null);
    const response = await fetch(withBasePath(`/api/homelab/reviews/${reviewId}/decision`), {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, notes: notes[reviewId] || undefined, autoPost: false }),
    });
    const body = await response.json() as { error?: string };
    setBusyId(null);
    if (!response.ok) {
      setMessage(body.error || "That review decision did not save.");
      return;
    }
    setMessage(
      decision === "send_to_tiktok_drafts"
        ? "Sent to TikTok inbox drafts. Nothing was posted live."
        : decision === "approve"
          ? "Clip approved. Style learning was queued."
          : "Changes requested. Style learning was queued.",
    );
    await refresh();
  }

  return (
    <div className="stack">
      <section className="card stack" aria-labelledby="studio-plan-heading">
        <h2 id="studio-plan-heading">Plan and entitlements</h2>
        <p className="note">{entitlement.reason}</p>
        <p>Plan: {entitlement.plan || "none"} · Tier: {entitlement.accountTier || "n/a"} · Stripe: {entitlement.subscriptionStatus || "not connected"}</p>
        <p className="note">Home-lab jobs always keep autoPost false. TikTok handoff uses inbox drafts only.</p>
        {creatorId ? <p className="note">Creator: {creatorId}</p> : <p className="note">Admin view of every creator queue.</p>}
      </section>

      <section className="card stack" aria-labelledby="studio-jobs-heading">
        <h2 id="studio-jobs-heading">Job queue</h2>
        {jobs.length === 0 ? <p className="note empty">No home-lab jobs yet.</p> : null}
        {queued.length > 0 ? <p className="note">{queued.length} job{queued.length === 1 ? "" : "s"} still in flight.</p> : null}
        <div className="stack">
          {jobs.map((job) => (
            <article key={job.id} className="card">
              <b>{job.type}</b>
              <p className="note">{job.status} · attempt {job.attempt}/{job.maxAttempts} · autoPost {String(job.autoPost)}</p>
              <p className="note">{job.sourceKey}</p>
              {job.progressPct != null ? <p>Progress: {job.progressPct}%</p> : null}
              {job.message ? <p>{job.message}</p> : null}
              {job.error ? <p className="private-note">{job.error}</p> : null}
            </article>
          ))}
        </div>
        <button className="btn ghost" type="button" onClick={() => refresh().catch(() => setMessage("Could not refresh the queue."))}>Refresh queue</button>
      </section>

      <section className="stack" aria-labelledby="studio-reviews-heading">
        <h2 id="studio-reviews-heading">Rendered clips ready for review</h2>
        {message ? <p className="note">{message}</p> : null}
        {reviews.length === 0 ? <p className="note empty">No rendered and scored clips are waiting.</p> : null}
        {reviews.map((review) => (
          <article key={review.id} className="card stack">
            <b>{review.outputKey}</b>
            <p className="note">Source {review.sourceKey} · autoPost {String(review.autoPost)}</p>
            {review.scoreReport ? (
              <dl className="stack">
                {scoreEntries(review.scoreReport).map(([key, value]) => (
                  <div key={key}><dt>{key}</dt><dd>{String(value)}</dd></div>
                ))}
                {typeof review.scoreReport.notes === "string" ? <p>{review.scoreReport.notes}</p> : null}
              </dl>
            ) : <p className="note">Score report is not attached yet.</p>}
            <label>Notes<textarea rows={2} value={notes[review.id] ?? ""} onChange={(event) => setNotes((current) => ({ ...current, [review.id]: event.target.value }))} /></label>
            <div className="stack">
              <button className="btn" type="button" disabled={busyId === review.id || !entitlement.allowed} onClick={() => decide(review.id, "approve").catch(() => setMessage("Approve failed."))}>Approve</button>
              <button className="btn ghost" type="button" disabled={busyId === review.id || !entitlement.allowed} onClick={() => decide(review.id, "request_changes").catch(() => setMessage("Request changes failed."))}>Request changes</button>
              <button className="btn ghost" type="button" disabled={busyId === review.id || !entitlement.allowed} onClick={() => decide(review.id, "send_to_tiktok_drafts").catch(() => setMessage("TikTok draft handoff failed."))}>Send to TikTok drafts</button>
            </div>
          </article>
        ))}
      </section>
    </div>
  );
}
