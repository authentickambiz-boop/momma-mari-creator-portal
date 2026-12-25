import { eq } from "drizzle-orm";
import type { PortalDb } from "@/db";
import { creatorPlatformHandles, creatorStartChecklists, creatorW9s, creators, mediaKits } from "@/db/schema";
import { nowIso } from "./format";
import { mutationCreatorId } from "./rbac-scope";
import type { Viewer } from "./types";

export const START_CHECKLIST_ITEMS = [
  { id: "w9", label: "W-9 / tax info", href: "/payouts" },
  { id: "payout", label: "Payout method", href: "/start" },
  { id: "handles", label: "Social handles and media kit stats", href: "/media-kit" },
  { id: "guidelines", label: "Brand-safety and content guidelines", href: "/how" },
  { id: "ready", label: "Portal walkthrough and ready for brand deals", href: "/start" },
] as const;

export type StartChecklistItemId = (typeof START_CHECKLIST_ITEMS)[number]["id"];

type Result<T> = { ok: true } & T | { ok: false; status: number; error: string };

function blank(creatorId: string) {
  return {
    creatorId,
    w9ReadyAt: null as string | null,
    payoutMethod: null as string | null,
    payoutReadyAt: null as string | null,
    handlesReadyAt: null as string | null,
    guidelinesAckedAt: null as string | null,
    walkthroughDoneAt: null as string | null,
    readyForDealsAt: null as string | null,
    updatedAt: nowIso(),
  };
}

async function ensureRow(db: PortalDb, creatorId: string) {
  const rows = await db.select().from(creatorStartChecklists).where(eq(creatorStartChecklists.creatorId, creatorId));
  if (rows[0]) return rows[0];
  const row = blank(creatorId);
  await db.insert(creatorStartChecklists).values(row);
  return row;
}

export async function startChecklistFor(db: PortalDb, creatorId: string) {
  const [row, creatorRows, w9s, handles, kitRows] = await Promise.all([
    ensureRow(db, creatorId),
    db.select().from(creators).where(eq(creators.id, creatorId)),
    db.select({ id: creatorW9s.id }).from(creatorW9s).where(eq(creatorW9s.creatorId, creatorId)),
    db.select({ id: creatorPlatformHandles.id }).from(creatorPlatformHandles).where(eq(creatorPlatformHandles.creatorId, creatorId)),
    db.select().from(mediaKits).where(eq(mediaKits.creatorId, creatorId)),
  ]);
  const creator = creatorRows[0];
  const kit = kitRows[0];
  const w9Done = Boolean(row.w9ReadyAt) || w9s.length > 0;
  const payoutMethod = row.payoutMethod || creator?.payoutMethod || null;
  const payoutDone = Boolean(row.payoutReadyAt) || Boolean(payoutMethod);
  const handlesDone = Boolean(row.handlesReadyAt)
    || Boolean(creator?.handles?.trim())
    || handles.length > 0
    || Boolean(kit?.followers != null || kit?.avgViews != null || (kit?.platformsJson && kit.platformsJson !== "[]"));
  const guidelinesDone = Boolean(row.guidelinesAckedAt);
  const readyDone = Boolean(row.walkthroughDoneAt) && Boolean(row.readyForDealsAt);
  const items = [
    { id: "w9" as const, label: START_CHECKLIST_ITEMS[0].label, href: START_CHECKLIST_ITEMS[0].href, done: w9Done },
    { id: "payout" as const, label: START_CHECKLIST_ITEMS[1].label, href: START_CHECKLIST_ITEMS[1].href, done: payoutDone },
    { id: "handles" as const, label: START_CHECKLIST_ITEMS[2].label, href: START_CHECKLIST_ITEMS[2].href, done: handlesDone },
    { id: "guidelines" as const, label: START_CHECKLIST_ITEMS[3].label, href: START_CHECKLIST_ITEMS[3].href, done: guidelinesDone },
    { id: "ready" as const, label: START_CHECKLIST_ITEMS[4].label, href: START_CHECKLIST_ITEMS[4].href, done: readyDone },
  ];
  const doneCount = items.filter((item) => item.done).length;
  return {
    creatorId,
    items,
    doneCount,
    total: items.length,
    complete: doneCount === items.length,
    payoutMethod,
    guidelinesAcked: guidelinesDone,
    walkthroughDone: Boolean(row.walkthroughDoneAt),
    readyForDeals: Boolean(row.readyForDealsAt),
  };
}

export async function listStartChecklistProgress(db: PortalDb, viewer: Viewer) {
  if (viewer.role !== "admin") return [];
  const people = await db.select({ id: creators.id, name: creators.name }).from(creators);
  const rows = [];
  for (const person of people) {
    const checklist = await startChecklistFor(db, person.id);
    rows.push({
      creatorId: person.id,
      name: person.name,
      doneCount: checklist.doneCount,
      total: checklist.total,
      complete: checklist.complete,
    });
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name));
}

export async function saveStartChecklist(
  db: PortalDb,
  viewer: Viewer,
  input: {
    creatorId?: string | null;
    payoutMethod?: string | null;
    guidelinesAcked?: boolean;
    walkthroughDone?: boolean;
    readyForDeals?: boolean;
    handlesReady?: boolean;
    w9Ready?: boolean;
  },
): Promise<Result<{ creatorId: string }>> {
  if (viewer.role !== "creator" || !viewer.creatorId) {
    return { ok: false, status: 403, error: "Only the creator can update this checklist." };
  }
  const creatorId = mutationCreatorId(viewer, input.creatorId);
  if (!creatorId || creatorId !== viewer.creatorId) return { ok: false, status: 404, error: "Not found." };
  const current = await ensureRow(db, creatorId);
  const timestamp = nowIso();
  const payoutMethod = input.payoutMethod === undefined ? current.payoutMethod : (input.payoutMethod?.trim() || null);
  if (payoutMethod && payoutMethod.length > 80) return { ok: false, status: 400, error: "That payout method is too long." };
  const next = {
    w9ReadyAt: input.w9Ready ? (current.w9ReadyAt ?? timestamp) : current.w9ReadyAt,
    payoutMethod,
    payoutReadyAt: payoutMethod ? (current.payoutReadyAt ?? timestamp) : current.payoutReadyAt,
    handlesReadyAt: input.handlesReady ? (current.handlesReadyAt ?? timestamp) : current.handlesReadyAt,
    guidelinesAckedAt: input.guidelinesAcked ? (current.guidelinesAckedAt ?? timestamp) : current.guidelinesAckedAt,
    walkthroughDoneAt: input.walkthroughDone ? (current.walkthroughDoneAt ?? timestamp) : current.walkthroughDoneAt,
    readyForDealsAt: input.readyForDeals ? (current.readyForDealsAt ?? timestamp) : current.readyForDealsAt,
    updatedAt: timestamp,
  };
  await db.update(creatorStartChecklists).set(next).where(eq(creatorStartChecklists.creatorId, creatorId));
  if (payoutMethod) {
    await db.update(creators).set({ payoutMethod }).where(eq(creators.id, creatorId));
  }
  return { ok: true, creatorId };
}
