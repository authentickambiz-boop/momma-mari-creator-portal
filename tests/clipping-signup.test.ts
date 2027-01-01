import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { before, describe, test } from "node:test";
import type { PortalDb } from "../src/db/index";
import { approvalEmails, clippingSignupRequests, creators } from "../src/db/schema";
import {
  CLIPPING_PROPOSAL_PLANS,
  CLIPPING_SMALL_STREAMER_OPTIONS,
  clippingPlanLabel,
  clippingStatusLabel,
  listClippingSignupRequests,
  submitClippingSignup,
} from "../src/lib/clipping-signup";
import { sitemapPublicPaths } from "../src/lib/public-meta";
import { isPublicMarketingPath } from "../src/lib/public-site";
import { listUnreadNotices } from "../src/lib/onboarding";
import { getDealForViewer } from "../src/lib/queries";
import { admin, mariclare, openTestDb } from "./harness";

function source(file: string) {
  return readFileSync(path.join(process.cwd(), file), "utf8");
}

const base = {
  name: "Riley Stream",
  email: "riley.stream@sampleclip.test",
  role: "streamer",
  links: "twitch.tv/rileystream",
  mainPlatform: "Twitch",
  games: "Extraction shooters",
  plan: "auto",
  streamsPerWeek: "4",
  streamLength: "3 hours",
  creatorNote: "",
  leaveOut: "No face cam chat names",
  rights: true,
  notes: "Keep it cheap.",
};

describe("streamer clipping signup", { concurrency: 1 }, () => {
  let db: PortalDb;
  before(() => { db = openTestDb(); });

  test("proposal prices stay unchanged, $5 options stay undecided, and a request is saved without an account or payment", async () => {
    const kosblingBefore = await getDealForViewer(db, admin, "kosbling");
    const creatorsBefore = (await db.select().from(creators)).length;
    const approvalsBefore = (await db.select().from(approvalEmails)).length;

    assert.deepEqual(CLIPPING_PROPOSAL_PLANS.map((plan) => [plan.id, plan.price, plan.humanReview]), [
      ["one_clip", "$30", false],
      ["one_stream", "$99", false],
      ["auto", "$79", false],
      ["starter", "$199", true],
      ["regular", "$349", true],
      ["pro", "$599", true],
    ]);
    assert.equal(CLIPPING_PROPOSAL_PLANS.every((plan) => plan.reviewLabel.includes("AI") || plan.humanReview), true);
    assert.deepEqual(CLIPPING_SMALL_STREAMER_OPTIONS.map((option) => [option.price, option.status]), [
      ["$5/day", "not decided"],
      ["$5/hour", "not decided"],
    ]);
    assert.equal(clippingPlanLabel("small_day").includes("not decided"), true);
    assert.equal(clippingPlanLabel("small_hour").includes("not decided"), true);
    assert.equal(clippingPlanLabel("auto").includes("proposal"), true);
    assert.equal(clippingStatusLabel("awaiting_kamron_review"), "Waiting for Kamron to review");

    const page = source("src/app/clipping/page.tsx");
    const form = source("src/components/clipping-signup-form.tsx");
    const lib = source("src/lib/clipping-signup.ts");
    const dashboard = source("src/app/dashboard/page.tsx");
    const migration = source("drizzle/0078_clipping_signup_requests.sql");
    assert.match(page, /Proposal/);
    assert.match(page, /CLIPPING_PROPOSAL_PLANS/);
    assert.match(lib, /price: "\$30"/);
    assert.match(lib, /price: "\$99"/);
    assert.match(lib, /price: "\$79"/);
    assert.match(lib, /price: "\$199"/);
    assert.match(lib, /price: "\$349"/);
    assert.match(lib, /price: "\$599"/);
    assert.match(page, /AI editing on this tier/);
    assert.match(page, /Human review: a person reviews every clip/);
    assert.match(lib, /price: "\$5\/day"/);
    assert.match(lib, /price: "\$5\/hour"/);
    assert.match(page, /Not decided/);
    assert.match(page, /Neither is the live price/);
    assert.match(page, /not live yet/);
    assert.match(page, /className="note alert" role="alert"/);
    assert.equal(page.indexOf('role="alert"') < page.indexOf("Plans and proposed prices"), true);
    assert.match(form, /value="streamer"/);
    assert.match(form, /value="creator"/);
    assert.match(form, /value="both"/);
    assert.match(form, /does not create an account/);
    assert.equal(lib.includes("STRIPE_ENABLED"), false);
    assert.equal(lib.includes("api.stripe.com"), false);
    assert.equal(lib.includes("createApprovalEmail"), false);
    assert.equal(lib.includes("insert(creators)"), false);
    assert.match(dashboard, /Clipping signup requests/);
    assert.equal(migration.toLowerCase().includes("update deals"), false);
    assert.equal(migration.toLowerCase().includes("delete "), false);
    assert.equal(migration.includes("KOSBLING"), true);

    assert.equal(isPublicMarketingPath("/clipping", ""), true);
    assert.equal(isPublicMarketingPath("/clipping/thanks", ""), true);
    assert.equal(isPublicMarketingPath("/portal/clipping", "/portal"), true);
    assert.equal(sitemapPublicPaths().includes("/clipping"), true);

    const missingRole = await submitClippingSignup(db, { ...base, role: "" });
    assert.equal(missingRole.ok, false);
    const missingRights = await submitClippingSignup(db, { ...base, rights: false });
    assert.equal(missingRights.ok, false);
    assert.equal((await db.select().from(clippingSignupRequests)).length, 0);

    const streamer = await submitClippingSignup(db, base, { ip: "203.0.113.10" });
    assert.equal(streamer.ok, true);
    const creator = await submitClippingSignup(db, {
      ...base,
      name: "Casey Creator",
      email: "casey.creator@sampleclip.test",
      role: "creator",
      plan: "",
      rights: false,
      creatorNote: "I make short cooking videos and want brand intros.",
    }, { ip: "203.0.113.11" });
    assert.equal(creator.ok, true);
    const both = await submitClippingSignup(db, {
      ...base,
      name: "Blair Both",
      email: "blair.both@sampleclip.test",
      role: "both",
      plan: "small_day",
      creatorNote: "I stream and post clips. Looking for a cheap start.",
    }, { ip: "203.0.113.12" });
    assert.equal(both.ok, true);

    const rows = await db.select().from(clippingSignupRequests);
    assert.equal(rows.length, 3);
    assert.equal(rows.every((row) => row.status === "awaiting_kamron_review"), true);
    assert.equal(rows.every((row) => row.accountCreated === false), true);
    assert.equal(rows.every((row) => row.paymentTaken === false), true);
    assert.equal(rows.find((row) => row.email === "riley.stream@sampleclip.test")?.role, "streamer");
    assert.equal(rows.find((row) => row.email === "casey.creator@sampleclip.test")?.role, "creator");
    assert.equal(rows.find((row) => row.email === "casey.creator@sampleclip.test")?.planInterest, null);
    assert.equal(rows.find((row) => row.email === "blair.both@sampleclip.test")?.role, "both");
    assert.equal(rows.find((row) => row.email === "blair.both@sampleclip.test")?.planInterest, "small_day");

    const hidden = await listClippingSignupRequests(db, mariclare);
    assert.equal(hidden.length, 0);
    const ownerList = await listClippingSignupRequests(db, admin);
    assert.equal(ownerList.length, 3);

    const notices = await listUnreadNotices(db);
    assert.equal(notices.some((note) => note.kind === "clipping_signup" && note.message.includes("Nothing was emailed")), true);

    const duplicate = await submitClippingSignup(db, base, { ip: "203.0.113.13" });
    assert.equal(duplicate.ok, false);

    const dropped = await submitClippingSignup(db, {
      ...base,
      email: "bot.clip@sampleclip.test",
    }, { honeypot: "https://spam.test", ip: "203.0.113.14" });
    assert.equal(dropped.ok, true);
    assert.equal("dropped" in dropped && dropped.dropped, true);
    assert.equal((await db.select().from(clippingSignupRequests)).length, 3);

    assert.equal((await db.select().from(creators)).length, creatorsBefore);
    assert.equal((await db.select().from(approvalEmails)).length, approvalsBefore);

    const kosblingAfter = await getDealForViewer(db, admin, "kosbling");
    assert.equal(kosblingAfter?.workflowStage, "draft_due");
    assert.equal(kosblingAfter?.visibleToCreator, true);
    assert.equal(kosblingAfter?.brand, "KOSBLING");
    assert.equal(kosblingAfter?.contact, null);
    assert.equal(kosblingAfter?.drafts.length, kosblingBefore?.drafts.length);
    assert.equal(kosblingAfter?.contracts.length, 0);
  });
});
