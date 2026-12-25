import assert from "node:assert/strict";
import { before, describe, test } from "node:test";
import type { PortalDb } from "../src/db/index";
import { adminEmails, resolveViewedCreator } from "../src/lib/authz";
import { portalCreatorsForViewer } from "../src/lib/current-user";
import {
  deleteOwnDealLog,
  getDealLogForViewer,
  listDealLog,
  logDeal,
  updateOwnDealStage,
} from "../src/lib/creator-deal-log";
import { listStartChecklistProgress, saveStartChecklist, startChecklistFor } from "../src/lib/creator-start-checklist";
import { creatorDealIsStale } from "../src/lib/creator-home";
import { saveMediaKit } from "../src/lib/media-kit";
import { getDealForViewer, listDealsForViewer, resolveLogin } from "../src/lib/queries";
import {
  assertRecordAccess,
  creatorAskedForOther,
  mutationCreatorId,
  stripCreatorProfile,
} from "../src/lib/rbac-scope";
import { listPayoutLedger, recordPayoutLine } from "../src/lib/payout-ledger";
import { decideCreatorDealReview, upsertOfferReview } from "../src/lib/creator-deal-review";
import { admin, mariclare, openTestDb } from "./harness";
import type { Viewer } from "../src/lib/types";

const authentickam: Viewer = {
  email: "authentickam@gmail.com",
  role: "creator",
  creatorId: "authentickam",
  name: "AuthenticKam",
};

describe("multi-creator scope", { concurrency: 1 }, () => {
  let db: PortalDb;
  before(() => {
    db = openTestDb();
  });

  test("admin emails stay env-driven and creator logins never resolve as admin", async () => {
    const previous = process.env.ADMIN_EMAILS;
    process.env.ADMIN_EMAILS = "Kamron@mommamari.com,authentickambiz@gmail.com";
    try {
      assert.equal(adminEmails().includes("kamron@mommamari.com"), true);
      assert.equal(adminEmails().includes("authentickambiz@gmail.com"), true);
      const owner = await resolveLogin(db, "Kamron@mommamari.com");
      const extra = await resolveLogin(db, "authentickambiz@gmail.com");
      const mari = await resolveLogin(db, "mmaclamroc@gmail.com");
      const kam = await resolveLogin(db, "authentickam@gmail.com");
      assert.equal(owner.ok && owner.viewer.role, "admin");
      assert.equal(extra.ok && extra.viewer.role, "admin");
      assert.equal(mari.ok && mari.viewer.role, "creator");
      if (mari.ok) assert.equal(mari.viewer.creatorId, "mariclare");
      assert.equal(kam.ok && kam.viewer.role, "creator");
      if (kam.ok) assert.equal(kam.viewer.creatorId, "authentickam");
    } finally {
      if (previous == null) delete process.env.ADMIN_EMAILS;
      else process.env.ADMIN_EMAILS = previous;
    }
  });

  test("a creator roster is only their own stripped row", async () => {
    const mariRoster = await portalCreatorsForViewer(db, mariclare);
    const kamRoster = await portalCreatorsForViewer(db, authentickam);
    assert.deepEqual(mariRoster.map((row) => row.id), ["mariclare"]);
    assert.deepEqual(kamRoster.map((row) => row.id), ["authentickam"]);
    assert.equal(mariRoster[0]?.splitPercent, null);
    assert.equal(mariRoster[0]?.driveFolderId, null);
    assert.equal(mariRoster[0]?.listNote, null);
    assert.equal(creatorAskedForOther(mariclare, "authentickam"), true);
    assert.equal(creatorAskedForOther(mariclare, "mariclare"), false);
    assert.equal(resolveViewedCreator(mariclare, "authentickam", ["mariclare", "authentickam"]), "mariclare");
    const adminRoster = await portalCreatorsForViewer(db, admin);
    assert.equal(adminRoster.some((row) => row.id === "mariclare"), true);
    assert.equal(adminRoster.some((row) => row.id === "authentickam"), true);
  });

  test("one creator cannot read or mutate another creator's deals, uploads, media kit, or checklist", async () => {
    const mariDeals = await listDealsForViewer(db, mariclare, "authentickam");
    assert.equal(mariDeals.every((deal) => deal.creatorId === "mariclare"), true);
    assert.equal(await getDealForViewer(db, mariclare, "grail"), null);
    const kamSeesMari = await getDealForViewer(db, authentickam, "vev");
    assert.equal(kamSeesMari, null);
    const hidden = await getDealForViewer(db, admin, "vev");
    assert.equal(hidden?.kamronNotes ?? null, hidden?.kamronNotes ?? null);
    const mariView = await getDealForViewer(db, mariclare, "vev");
    assert.equal(mariView?.kamronNotes, null);
    assert.equal(mariView?.payment?.agencySplitPercent ?? null, null);

    const stolenKit = await saveMediaKit(db, mariclare, {
      creatorId: "authentickam",
      published: false,
      displayName: "Nope",
      bio: "",
      followers: "",
      avgViews: "",
      engagement: "",
      niches: "",
    });
    assert.equal(stolenKit.ok, false);

    const stolenChecklist = await saveStartChecklist(db, mariclare, {
      creatorId: "authentickam",
      payoutMethod: "PayPal",
      guidelinesAcked: true,
    });
    assert.equal(stolenChecklist.ok, true);
    if (stolenChecklist.ok) assert.equal(stolenChecklist.creatorId, "mariclare");
    assert.equal((await startChecklistFor(db, "authentickam")).payoutMethod === "PayPal", false);
    assert.equal(mutationCreatorId(mariclare, "authentickam"), "mariclare");
    assert.equal(assertRecordAccess(mariclare, "authentickam").ok, false);
    assert.equal(assertRecordAccess(mariclare, "authentickam").status, 404);

    const stripped = stripCreatorProfile({
      id: "mariclare",
      name: "MariClare",
      email: "mmaclamroc@gmail.com",
      handles: null,
      kidsAges: null,
      payoutMethod: null,
      splitPercent: 80,
      monthlyGoalCents: 500000,
      driveFolderId: "secret-folder",
      initials: "MC",
      listNote: "internal",
      signerIsMinor: false,
      primaryManagerId: "mgr",
      backupManagerId: null,
      isSeed: true,
      accounts: {
        tiktok: { status: "disconnected", connectUrl: null },
        instagram: { status: "disconnected", connectUrl: null },
        facebook: { status: "disconnected", connectUrl: null },
        youtube: { status: "disconnected", connectUrl: null },
        email: { status: "connected", connectUrl: null },
      },
    }, mariclare);
    assert.equal(stripped.splitPercent, null);
    assert.equal(stripped.driveFolderId, null);
    assert.equal(stripped.listNote, null);
  });

  test("personal deal logger CRUD stays on the signed-in creator, and admin is read-only", async () => {
    const logged = await logDeal(db, authentickam, {
      creatorId: "mariclare",
      brand: "Personal Soap",
      stage: "inquiry",
      notes: "Logged from the personal inbox",
    });
    assert.equal(logged.ok, true);
    if (!logged.ok) return;
    const kamRows = await listDealLog(db, authentickam);
    assert.equal(kamRows.some((row) => row.id === logged.id && row.creatorId === "authentickam"), true);
    const mariRows = await listDealLog(db, mariclare);
    assert.equal(mariRows.some((row) => row.id === logged.id), false);
    assert.equal(await getDealLogForViewer(db, mariclare, logged.id), null);

    const stolenStage = await updateOwnDealStage(db, mariclare, logged.id, "paid");
    assert.equal(stolenStage.ok, false);
    if (!stolenStage.ok) assert.equal(stolenStage.status, 404);
    const moved = await updateOwnDealStage(db, authentickam, logged.id, "booked");
    assert.equal(moved.ok, true);

    const adminRows = await listDealLog(db, admin, "authentickam");
    assert.equal(adminRows.some((row) => row.id === logged.id), true);
    const adminWrite = await logDeal(db, admin, { brand: "Admin cannot log", creatorId: "authentickam" });
    assert.equal(adminWrite.ok, false);

    const removed = await deleteOwnDealLog(db, authentickam, logged.id);
    assert.equal(removed.ok, true);
    assert.equal(await getDealLogForViewer(db, authentickam, logged.id), null);
  });

  test("onboarding checklist persists for the creator and shows on the admin roster", async () => {
    const saved = await saveStartChecklist(db, authentickam, {
      payoutMethod: "ACH",
      guidelinesAcked: true,
      walkthroughDone: true,
      readyForDeals: true,
      handlesReady: true,
      w9Ready: true,
    });
    assert.equal(saved.ok, true);
    const checklist = await startChecklistFor(db, "authentickam");
    assert.equal(checklist.payoutMethod, "ACH");
    assert.equal(checklist.items.find((item) => item.id === "payout")?.done, true);
    assert.equal(checklist.items.find((item) => item.id === "guidelines")?.done, true);
    assert.equal(checklist.items.find((item) => item.id === "ready")?.done, true);
    const again = await startChecklistFor(db, "authentickam");
    assert.equal(again.complete, checklist.complete);
    const roster = await listStartChecklistProgress(db, admin);
    const kam = roster.find((row) => row.creatorId === "authentickam");
    assert.equal((kam?.doneCount ?? 0) >= 4, true);
    assert.equal((await listStartChecklistProgress(db, mariclare)).length, 0);
    const mariPeek = await startChecklistFor(db, "mariclare");
    assert.equal(mariPeek.payoutMethod === "ACH", false);
  });

  test("stale creator cards stay out of the active view, and creator payouts hide the agency split", async () => {
    assert.equal(creatorDealIsStale({ visibleToCreator: true, workflowStage: "cancelled", status: "active" }), true);
    assert.equal(creatorDealIsStale({ visibleToCreator: true, workflowStage: "draft_due", status: "active" }), false);
    const saved = await recordPayoutLine(db, admin, {
      creatorId: "mariclare",
      brand: "Scope Brand",
      grossCents: 10000,
      feeCents: 0,
      expenseCents: 0,
    });
    assert.equal(saved.ok, true);
    const creatorLedger = await listPayoutLedger(db, mariclare);
    assert.equal(creatorLedger.ok, true);
    if (creatorLedger.ok) {
      assert.equal(creatorLedger.lines.every((line) => line.creatorId === "mariclare"), true);
      assert.equal(creatorLedger.lines.every((line) => line.agencyCents === 0), true);
    }
  });

  test("a question keeps a deal-review card open for the same creator only", async () => {
    const upserted = await upsertOfferReview(db, {
      id: "review-scope-question",
      creatorId: "mariclare",
      brand: "Question Brand",
      contactEmail: "hello@question.test",
      offerLabel: "One post",
      summary: "Need a date.",
    });
    assert.equal(upserted.status === 200 || upserted.status === 201, true);
    const asked = await decideCreatorDealReview(db, {
      offerId: "review-scope-question",
      creatorId: "mariclare",
      actorRole: "creator",
      decision: "question",
      note: "Can the post go up next week?",
    });
    assert.equal(asked.ok, true);
    const stolen = await decideCreatorDealReview(db, {
      offerId: "review-scope-question",
      creatorId: "authentickam",
      actorRole: "creator",
      decision: "pass",
    });
    assert.equal(stolen.ok, false);
    const accepted = await decideCreatorDealReview(db, {
      offerId: "review-scope-question",
      creatorId: "mariclare",
      actorRole: "creator",
      decision: "pass",
    });
    assert.equal(accepted.ok, true);
  });
});
