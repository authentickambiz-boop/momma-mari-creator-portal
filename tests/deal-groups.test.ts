import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import {
  CREATOR_GROUP_ORDER,
  dealGroupId,
  dealMatchesQuery,
  groupDeals,
  isInboxNoise,
  STAFF_GROUP_ORDER,
  type DealGroupInput,
} from "../src/lib/deal-groups";
import { DEAL_STAGES } from "../src/lib/stages";

function deal(patch: Partial<DealGroupInput> & Pick<DealGroupInput, "id">): DealGroupInput {
  return {
    brand: "Sample",
    subtitle: null,
    status: "pitch",
    workflowStage: null,
    visibleToCreator: true,
    ...patch,
  };
}

const STAGE_GROUP = {
  offer_received: "progress",
  offer_shared: "progress",
  creator_interested: "progress",
  interest_sent: "progress",
  contract_received: "progress",
  contract_review: "progress",
  revisions_requested: "progress",
  revised_contract: "progress",
  on_hold: "progress",
  approved_by_agency: "ready",
  awaiting_signature: "ready",
  signed_by_creator: "active",
  signed_sent: "active",
  waiting_for_product: "active",
  product_received: "active",
  draft_due: "active",
  draft_submitted: "active",
  manager_review: "active",
  sent_to_brand: "active",
  brand_revisions: "active",
  brand_approved: "active",
  scheduled_posted: "active",
  payment_pending: "payment",
  paid: "finished",
  creator_declined: "archived",
  brand_quiet: "archived",
  cancelled: "archived",
} as const;

describe("deal groups", () => {
  test("every workflow stage lands in one group, and the stage wins over status", () => {
    for (const stage of DEAL_STAGES) {
      const expected = STAGE_GROUP[stage.id as keyof typeof STAGE_GROUP];
      assert.ok(expected, stage.id);
      assert.equal(
        dealGroupId(deal({ id: "row", workflowStage: stage.id, status: "pitch", visibleToCreator: true })),
        expected,
        stage.id,
      );
    }
    assert.equal(dealGroupId(deal({ id: "posted", workflowStage: "scheduled_posted", status: "delivered" })), "active");
    assert.equal(dealGroupId(deal({ id: "owed", workflowStage: "payment_pending", status: "delivered" })), "payment");
    assert.equal(dealGroupId(deal({ id: "done", workflowStage: "paid", status: "delivered" })), "finished");
  });

  test("status is the fallback when no stage is stored", () => {
    assert.equal(dealGroupId(deal({ id: "a", status: "pitch" })), "progress");
    assert.equal(dealGroupId(deal({ id: "b", status: "negotiating" })), "progress");
    assert.equal(dealGroupId(deal({ id: "c", status: "active" })), "active");
    assert.equal(dealGroupId(deal({ id: "d", status: "delivered" })), "payment");
    assert.equal(dealGroupId(deal({ id: "e", status: "paid" })), "finished");
  });

  test("hidden mail inbox rows are archived, and mail that moved on is not", () => {
    const noise = deal({
      id: "mail-1a159aab7c9b23ff",
      brand: "Unknown",
      subtitle: "New brand email",
      status: "pitch",
      workflowStage: "offer_received",
      visibleToCreator: false,
    });
    assert.equal(isInboxNoise(noise), true);
    assert.equal(dealGroupId(noise), "archived");
    assert.equal(isInboxNoise({ ...noise, visibleToCreator: true }), false);
    assert.equal(dealGroupId({ ...noise, visibleToCreator: true }), "progress");
    assert.equal(dealGroupId({ ...noise, workflowStage: "draft_due", status: "active" }), "active");
    assert.equal(dealGroupId(deal({ id: "bld-co-1500", workflowStage: "offer_received", visibleToCreator: false })), "progress");
  });

  test("search matches brand, title, and id, and creators see sign and active first", () => {
    const rows = [
      deal({ id: "bld-co-1500", brand: "Bld.co", subtitle: "Winter kit", workflowStage: "awaiting_signature" }),
      deal({ id: "mail-abc", brand: "Newsletter", subtitle: "New brand email", status: "pitch", workflowStage: "offer_received", visibleToCreator: false }),
      deal({ id: "kosbling", brand: "KOSBLING", subtitle: "Draft", status: "active", workflowStage: "draft_due" }),
    ];
    assert.equal(dealMatchesQuery(rows[0], "  BLD "), true);
    assert.equal(dealMatchesQuery(rows[0], "winter"), true);
    assert.equal(dealMatchesQuery(rows[0], "bld-co-1500"), true);
    assert.equal(dealMatchesQuery(rows[0], "missing"), false);
    assert.equal(dealMatchesQuery(rows[0], "   "), true);

    const creator = groupDeals(rows.filter((row) => dealMatchesQuery(row, "bld")), true);
    assert.deepEqual(creator.map((section) => section.id), [...CREATOR_GROUP_ORDER]);
    assert.equal(creator[0].id, "ready");
    assert.equal(creator[0].deals[0]?.id, "bld-co-1500");
    assert.equal(creator.find((section) => section.id === "archived")?.deals.length, 0);

    const staff = groupDeals(rows, false);
    assert.deepEqual(staff.map((section) => section.id), [...STAFF_GROUP_ORDER]);
    assert.equal(staff[0].id, "progress");
    assert.equal(staff.find((section) => section.id === "archived")?.deals[0]?.id, "mail-abc");
    assert.equal(staff.find((section) => section.id === "active")?.deals[0]?.id, "kosbling");
  });

  test("the list has a search box and keeps the deal detail on the board", () => {
    const list = readFileSync(path.join(process.cwd(), "src/components/deal-list.tsx"), "utf8");
    const board = readFileSync(path.join(process.cwd(), "src/components/deal-board.tsx"), "utf8");
    assert.match(list, /id="deal-search"/);
    assert.match(list, /Brand, title, or id/);
    assert.match(list, /data-deal-group/);
    assert.match(list, /data-deal-id/);
    assert.match(list, /Archived/);
    assert.match(board, /<DealList/);
    assert.match(board, /data-deal-detail/);
    assert.match(board, /creatorFirst=\{canSign\}/);
  });
});
