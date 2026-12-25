/**
 * Coarse groups for the deal list.
 *
 * workflowStage wins when it is one of the known stages. status is the
 * fallback for older rows that never stored a stage.
 *
 * Archived is the collapsed pile: declined, cancelled, a brand that went
 * quiet, and hidden mail-* rows that never left the inbox. A mail-* id that
 * has been shared or moved past "offer received" stays in the real group.
 */

export const DEAL_GROUP_IDS = ["progress", "ready", "active", "payment", "finished", "archived"] as const;

export type DealGroupId = (typeof DEAL_GROUP_IDS)[number];

export type DealGroupInput = {
  id: string;
  brand: string;
  subtitle: string | null;
  status: string;
  workflowStage: string | null;
  visibleToCreator: boolean;
  deadlineReview?: string | null;
};

export const DEAL_GROUP_COPY: Record<DealGroupId, { id: DealGroupId; label: string; hint: string }> = {
  progress: {
    id: "progress",
    label: "In progress",
    hint: "Negotiating, or still an inquiry.",
  },
  ready: {
    id: "ready",
    label: "Ready to sign",
    hint: "The contract is approved and waiting for a signature.",
  },
  active: {
    id: "active",
    label: "Active",
    hint: "Signed. Filming, drafts, or posting.",
  },
  payment: {
    id: "payment",
    label: "Waiting for payment",
    hint: "The work is in, and the fee is still owed.",
  },
  finished: {
    id: "finished",
    label: "Finished",
    hint: "Paid.",
  },
  archived: {
    id: "archived",
    label: "Archived",
    hint: "Declined, cancelled, gone quiet, or unshared inbox mail.",
  },
};

/** Creators see the signature and the live work before the negotiation pile. */
export const CREATOR_GROUP_ORDER: readonly DealGroupId[] = ["ready", "active", "progress", "payment", "finished", "archived"];

/** Staff walk the pipeline from the newest inquiry forward. */
export const STAFF_GROUP_ORDER: readonly DealGroupId[] = ["progress", "ready", "active", "payment", "finished", "archived"];

const READY = new Set(["approved_by_agency", "awaiting_signature"]);

const ACTIVE = new Set([
  "signed_by_creator",
  "signed_sent",
  "waiting_for_product",
  "product_received",
  "draft_due",
  "draft_submitted",
  "manager_review",
  "sent_to_brand",
  "brand_revisions",
  "brand_approved",
  "scheduled_posted",
]);

const PROGRESS = new Set([
  "offer_received",
  "offer_shared",
  "creator_interested",
  "interest_sent",
  "contract_received",
  "contract_review",
  "revisions_requested",
  "revised_contract",
  "on_hold",
]);

const ARCHIVED_STAGES = new Set(["creator_declined", "brand_quiet", "cancelled"]);

export function orderedDealGroups(creatorFirst: boolean) {
  return creatorFirst ? CREATOR_GROUP_ORDER : STAFF_GROUP_ORDER;
}

/** Hidden auto-created inbox rows. Real work that started from mail stays visible. */
export function isInboxNoise(deal: Pick<DealGroupInput, "id" | "status" | "workflowStage" | "visibleToCreator">) {
  if (deal.visibleToCreator) return false;
  if (!deal.id.startsWith("mail-")) return false;
  const stage = deal.workflowStage;
  if (stage && stage !== "offer_received") return false;
  return deal.status === "pitch" || deal.status === "";
}

export function dealGroupId(deal: Pick<DealGroupInput, "id" | "status" | "workflowStage" | "visibleToCreator" | "deadlineReview">): DealGroupId {
  if (deal.deadlineReview === "archived") return "archived";
  if (isInboxNoise(deal)) return "archived";
  const stage = deal.workflowStage;
  if (stage && READY.has(stage)) return "ready";
  if (stage && ACTIVE.has(stage)) return "active";
  if (stage === "payment_pending") return "payment";
  if (stage === "paid") return "finished";
  if (stage && ARCHIVED_STAGES.has(stage)) return "archived";
  if (stage && PROGRESS.has(stage)) return "progress";
  return groupFromStatus(deal.status);
}

function groupFromStatus(status: string): DealGroupId {
  if (status === "paid") return "finished";
  if (status === "delivered") return "payment";
  if (status === "active") return "active";
  return "progress";
}

export function dealMatchesQuery(deal: Pick<DealGroupInput, "id" | "brand" | "subtitle">, query: string) {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  const title = deal.subtitle ?? "";
  return deal.brand.toLowerCase().includes(needle)
    || title.toLowerCase().includes(needle)
    || deal.id.toLowerCase().includes(needle);
}

export function groupDeals<T extends DealGroupInput>(deals: readonly T[], creatorFirst: boolean) {
  const order = orderedDealGroups(creatorFirst);
  const buckets = new Map<DealGroupId, T[]>(order.map((id) => [id, []]));
  for (const deal of deals) {
    const bucket = buckets.get(dealGroupId(deal));
    if (bucket) bucket.push(deal);
  }
  return order.map((id) => ({
    ...DEAL_GROUP_COPY[id],
    deals: buckets.get(id) ?? [],
  }));
}
