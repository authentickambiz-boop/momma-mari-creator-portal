import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { before, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import type { PortalDb } from "../src/db/index";
import { creatorOfferReviews, deals } from "../src/db/schema";
import { listBotDeals, updateDeal, upsertDeal } from "../src/lib/bot-api";
import { listBotOfferReviews, listCreatorDealReviews, listOwnerDealReviews, upsertOfferReview } from "../src/lib/creator-deal-review";
import { agencyCalendarDay } from "../src/lib/deadlines";
import {
  archiveDeal,
  blockCreatorUpload,
  expiryReasonLabel,
  listWindowReviews,
  postingWindowEnd,
  reopenDealFlexible,
  reopenDealWithDate,
  sweepExpiredDeals,
} from "../src/lib/deal-window";
import { getDealForViewer, listDealsForViewer } from "../src/lib/queries";
import { admin, mariclare, openTestDb } from "./harness";

function source(name: string) {
  return readFileSync(path.join(process.cwd(), name), "utf8");
}

function plusDays(iso: string, days: number) {
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return iso;
  const utc = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}

const NOW = new Date("2026-12-12T16:00:00.000Z");

describe("expired deal review", { concurrency: 1 }, () => {
  let db: PortalDb;
  before(() => { db = openTestDb(); });

  test("a posting window ignores TBD and keeps the latest real day", () => {
    assert.equal(postingWindowEnd("TBD", "2026-10-17"), null);
    assert.equal(postingWindowEnd("TBD (we asked)", "2026-10-17"), null);
    assert.equal(postingWindowEnd("Draft 1 sent Oct 13. Revision deadline TBD", "2026-10-17"), null);
    assert.equal(postingWindowEnd("Sep–Oct 2026 per brand", "2026-10-17"), "2026-10-31");
    assert.equal(postingWindowEnd("Late October or November", "2026-10-17"), "2026-11-30");
    assert.equal(postingWindowEnd("Nov 15 (moved from Oct 15)", "2026-10-17"), "2026-11-15");
    assert.equal(postingWindowEnd("~Nov 15 (tentative)", "2026-10-17"), "2026-11-15");
    assert.equal(postingWindowEnd("Jan 15", "2026-12-02"), "2027-01-15");
    assert.equal(postingWindowEnd("2026-12-20", "2026-10-17"), "2026-12-20");
  });

  test("expired October deals leave MariClare's list and wait for Kamron", async () => {
    const moved = await sweepExpiredDeals(db, NOW);
    assert.equal(moved > 0, true);

    const hers = await listDealsForViewer(db, mariclare, "mariclare");
    assert.equal(hers.some((deal) => deal.id === "waterh"), true);
    assert.equal(hers.some((deal) => deal.id === "vev"), false);
    assert.equal(hers.some((deal) => deal.id === "halara"), false);
    assert.equal(hers.some((deal) => deal.id === "kosbling"), false);
    assert.equal(await getDealForViewer(db, mariclare, "vev"), null);

    const owner = await listDealsForViewer(db, admin, "mariclare");
    assert.equal(owner.some((deal) => deal.id === "vev"), true);
    const queue = await listWindowReviews(db);
    const vev = queue.find((deal) => deal.id === "vev");
    assert.equal(vev?.expiryReason, "missed_deadline");
    assert.equal(expiryReasonLabel(vev?.expiryReason), "Missed the upload deadline");
    assert.equal((await db.select().from(deals).where(eq(deals.id, "vev")))[0]?.uploadEnabled, false);

    const listed = await listBotDeals(db, "mariclare", "expired");
    assert.equal(listed.status, 200);
    const body = listed.body as { deals: { id: string; uploadEnabled: boolean; deadlineReview: string }[] };
    const botVev = body.deals.find((deal) => deal.id === "vev");
    assert.equal(botVev?.deadlineReview, "pending");
    assert.equal(botVev?.uploadEnabled, false);
    assert.equal(JSON.stringify(botVev).includes("uploadEnabled"), true);
  });

  test("a posted WaterH row with video 2 still open cannot take an upload until Kamron reopens it", async () => {
    await db.update(deals).set({
      workflowStage: "scheduled_posted",
      status: "delivered",
      uploadEnabled: false,
      visibleToCreator: true,
      deadlineReview: "clear",
      postingFlexible: false,
    }).where(eq(deals.id, "waterh"));

    await sweepExpiredDeals(db, NOW);
    assert.equal(await getDealForViewer(db, mariclare, "waterh"), null);
    const queued = (await listWindowReviews(db)).find((deal) => deal.id === "waterh");
    assert.equal(queued?.expiryReason, "open_videos");
    const blocked = await blockCreatorUpload(db, "waterh");
    assert.equal(blocked?.status, 403);

    const tooSoon = await reopenDealWithDate(db, {
      dealId: "waterh",
      actorRole: "admin",
      actorEmail: admin.email,
      postDate: agencyCalendarDay(),
    });
    assert.equal(tooSoon.ok, false);

    const flexible = await reopenDealFlexible(db, { dealId: "waterh", actorRole: "admin", actorEmail: admin.email });
    assert.equal(flexible.ok, true);
    const open = await getDealForViewer(db, mariclare, "waterh");
    assert.equal(open?.visibleToCreator, true);
    assert.equal(open?.uploadEnabled, true);
    assert.equal(open?.postingFlexible, true);
    assert.equal(open?.workflowStage, "draft_due");
    assert.equal(await blockCreatorUpload(db, "waterh"), null);
    await sweepExpiredDeals(db, NOW);
    assert.equal((await getDealForViewer(db, mariclare, "waterh"))?.uploadEnabled, true);
  });

  test("the bot can archive a stale deal and must send a reschedule to Kamron", async () => {
    const future = plusDays(agencyCalendarDay(), 14);
    const routed = await updateDeal(db, "halara", { postDate: future, uploadEnabled: true, visibleToCreator: true });
    assert.equal(routed.status, 200);
    const routedBody = routed.body as { routedToAdminReview?: boolean; visibleToCreator?: boolean; uploadEnabled?: boolean; proposedPostDate?: string };
    assert.equal(routedBody.routedToAdminReview, true);
    assert.equal(routedBody.visibleToCreator, false);
    assert.equal(routedBody.uploadEnabled, false);
    assert.equal(routedBody.proposedPostDate, future);
    assert.equal(await getDealForViewer(db, mariclare, "halara"), null);

    const dated = await reopenDealWithDate(db, {
      dealId: "vev",
      actorRole: "admin",
      actorEmail: admin.email,
      postDate: future,
    });
    assert.equal(dated.ok, true);
    const back = await getDealForViewer(db, mariclare, "vev");
    assert.equal(back?.visibleToCreator, true);
    assert.equal(back?.uploadEnabled, true);
    assert.equal(back?.postDate, future);
    assert.equal(back?.deadlineReview, "clear");

    const archived = await archiveDeal(db, { dealId: "persona", actorRole: "bot" });
    assert.equal(archived.ok, true);
    assert.equal(await getDealForViewer(db, mariclare, "persona"), null);
    assert.equal((await listWindowReviews(db)).some((deal) => deal.id === "persona"), false);
    const botArchive = await upsertDeal(db, { id: "sanvive", archive: true });
    assert.equal(botArchive.status, 200);
    assert.equal(await getDealForViewer(db, mariclare, "sanvive"), null);

    const created = await upsertDeal(db, {
      id: "fresh-water",
      brand: "Fresh Water",
      creatorId: "mariclare",
      status: "active",
      workflowStage: "draft_due",
      visibleToCreator: true,
      uploadEnabled: true,
      postDate: future,
    });
    assert.equal(created.status, 201);
    const createdBody = created.body as { routedToAdminReview?: boolean; uploadEnabled?: boolean; visibleToCreator?: boolean };
    assert.equal(createdBody.routedToAdminReview, false);
    assert.equal(createdBody.visibleToCreator, true);
    assert.equal(createdBody.uploadEnabled, true);
    assert.equal((await getDealForViewer(db, mariclare, "fresh-water"))?.uploadEnabled, true);
  });

  test("Kamron and the bot can archive waiting October offer cards", async () => {
    const kept = await upsertOfferReview(db, {
      id: "review-december",
      creatorId: "mariclare",
      brand: "December Co",
      contactEmail: "hello@december.test",
      offerLabel: "One TikTok",
      summary: "Post in December.",
    });
    assert.equal(kept.status, 201);
    await db.update(creatorOfferReviews).set({ createdAt: "2026-12-05T12:00:00.000Z" }).where(eq(creatorOfferReviews.id, "review-december"));

    const one = await upsertOfferReview(db, { id: "review-persona", archive: true });
    assert.equal(one.status, 200);
    assert.equal((await listCreatorDealReviews(db, "mariclare")).some((offer) => offer.id === "review-persona"), false);
    const botCards = await listBotOfferReviews(db, "mariclare");
    const persona = (botCards.body as { reviews: { id: string; archived: boolean }[] }).reviews.find((offer) => offer.id === "review-persona");
    assert.equal(persona?.archived, true);

    const bulk = await upsertOfferReview(db, {
      id: "bulk",
      creatorId: "mariclare",
      archiveWaitingBefore: "2026-12-01",
    });
    assert.equal(bulk.status, 200);
    const bulkBody = bulk.body as { archived: number };
    assert.equal(bulkBody.archived >= 1, true);
    const still = await listCreatorDealReviews(db, "mariclare");
    assert.equal(still.some((offer) => offer.id === "review-december"), true);
    assert.equal(still.some((offer) => offer.id === "review-bld"), false);
    const owner = await listOwnerDealReviews(db, admin);
    assert.equal(owner.ok, true);
    if (owner.ok) assert.equal(owner.reviews.some((offer) => offer.id === "review-persona"), false);

    const migration = source("drizzle/0073_deal_windows.sql");
    assert.equal(migration.toLowerCase().includes("delete "), false);
    assert.match(source("src/app/api/bot/deals/route.ts"), /loggedRouteError/);
    assert.match(source("src/app/api/bot/offer-reviews/route.ts"), /loggedRouteError/);
    assert.match(source("src/app/review/page.tsx"), /Expired and missed deadlines/);
    assert.match(source("src/components/deal-window-actions.tsx"), /Let her post on her own time/);
    assert.match(source("src/lib/bot-api.ts"), /uploadEnabled: row.uploadEnabled/);
  });
});
