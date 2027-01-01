import { and, desc, eq } from "drizzle-orm";
import type { PortalDb } from "@/db";
import { creatorDealLog, creators } from "@/db/schema";
import { nowIso } from "./format";
import { assertRecordAccess, mutationCreatorId } from "./rbac-scope";
import type { Viewer } from "./types";

export const DEAL_LOG_STAGES = [
  "inquiry",
  "negotiating",
  "booked",
  "in_progress",
  "delivered",
  "paid",
  "passed",
  "archived",
] as const;
export type DealLogStage = (typeof DEAL_LOG_STAGES)[number];

export type DealLogInput = {
  brand: string;
  title?: string | null;
  stage?: string | null;
  amountDisplay?: string | null;
  contact?: string | null;
  deliverables?: string | null;
  notes?: string | null;
  dueOn?: string | null;
};

export type DealLogRow = {
  id: string;
  creatorId: string;
  creatorName: string;
  brand: string;
  title: string | null;
  stage: DealLogStage;
  amountDisplay: string | null;
  contact: string | null;
  deliverables: string | null;
  notes: string | null;
  dueOn: string | null;
  createdAt: string;
  updatedAt: string;
};

type Result<T> = { ok: true } & T | { ok: false; status: number; error: string };

function clean(value: string | null | undefined) {
  const trimmed = value?.trim() ?? "";
  return trimmed ? trimmed : null;
}

export function isDealLogStage(value: string): value is DealLogStage {
  return (DEAL_LOG_STAGES as readonly string[]).includes(value);
}

function toRow(row: typeof creatorDealLog.$inferSelect, creatorName: string): DealLogRow {
  return {
    id: row.id,
    creatorId: row.creatorId,
    creatorName,
    brand: row.brand,
    title: row.title,
    stage: isDealLogStage(row.stage) ? row.stage : "inquiry",
    amountDisplay: row.amountDisplay,
    contact: row.contact,
    deliverables: row.deliverables,
    notes: row.notes,
    dueOn: row.dueOn,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

async function namesById(db: PortalDb) {
  const people = await db.select({ id: creators.id, name: creators.name }).from(creators);
  return new Map(people.map((person) => [person.id, person.name]));
}

export async function listDealLog(db: PortalDb, viewer: Viewer, requestedCreatorId?: string | null) {
  const names = await namesById(db);
  if (viewer.role === "creator") {
    if (!viewer.creatorId) return [];
    const rows = await db.select().from(creatorDealLog).where(eq(creatorDealLog.creatorId, viewer.creatorId)).orderBy(desc(creatorDealLog.updatedAt));
    return rows.map((row) => toRow(row, names.get(row.creatorId) ?? "Creator"));
  }
  if (viewer.role !== "admin") return [];
  const rows = requestedCreatorId && requestedCreatorId !== "all"
    ? await db.select().from(creatorDealLog).where(eq(creatorDealLog.creatorId, requestedCreatorId)).orderBy(desc(creatorDealLog.updatedAt))
    : await db.select().from(creatorDealLog).orderBy(desc(creatorDealLog.updatedAt));
  return rows.map((row) => toRow(row, names.get(row.creatorId) ?? "Creator"));
}

export async function getDealLogForViewer(db: PortalDb, viewer: Viewer, id: string) {
  const rows = await db.select().from(creatorDealLog).where(eq(creatorDealLog.id, id));
  const row = rows[0];
  if (!row) return null;
  if (!assertRecordAccess(viewer, row.creatorId).ok) return null;
  const names = await namesById(db);
  return toRow(row, names.get(row.creatorId) ?? "Creator");
}

function parseInput(input: DealLogInput): Result<{ values: Omit<DealLogInput, never> & { brand: string; stage: DealLogStage } }> {
  const brand = clean(input.brand);
  if (!brand) return { ok: false, status: 400, error: "Add the brand name." };
  if (brand.length > 120) return { ok: false, status: 400, error: "That brand name is too long." };
  const stageRaw = clean(input.stage) ?? "inquiry";
  if (!isDealLogStage(stageRaw)) return { ok: false, status: 400, error: "Choose a stage." };
  const dueOn = clean(input.dueOn);
  if (dueOn && !/^\d{4}-\d{2}-\d{2}$/.test(dueOn)) return { ok: false, status: 400, error: "Use a date like 2026-11-20." };
  return {
    ok: true,
    values: {
      brand,
      title: clean(input.title),
      stage: stageRaw,
      amountDisplay: clean(input.amountDisplay),
      contact: clean(input.contact),
      deliverables: clean(input.deliverables),
      notes: clean(input.notes),
      dueOn,
    },
  };
}

export async function logDeal(db: PortalDb, viewer: Viewer, input: DealLogInput & { creatorId?: string | null }): Promise<Result<{ id: string }>> {
  if (viewer.role !== "creator" || !viewer.creatorId) {
    return { ok: false, status: 403, error: "Only the creator can log a personal deal." };
  }
  const creatorId = mutationCreatorId(viewer, input.creatorId);
  if (!creatorId || creatorId !== viewer.creatorId) {
    return { ok: false, status: 404, error: "Not found." };
  }
  const parsed = parseInput(input);
  if (!parsed.ok) return parsed;
  const timestamp = nowIso();
  const id = crypto.randomUUID();
  await db.insert(creatorDealLog).values({
    id,
    creatorId,
    brand: parsed.values.brand,
    title: parsed.values.title ?? null,
    stage: parsed.values.stage,
    amountDisplay: parsed.values.amountDisplay ?? null,
    contact: parsed.values.contact ?? null,
    deliverables: parsed.values.deliverables ?? null,
    notes: parsed.values.notes ?? null,
    dueOn: parsed.values.dueOn ?? null,
    createdAt: timestamp,
    updatedAt: timestamp,
  });
  return { ok: true, id };
}

export async function updateOwnDealLog(
  db: PortalDb,
  viewer: Viewer,
  dealId: string,
  input: DealLogInput & { creatorId?: string | null },
): Promise<Result<{ id: string }>> {
  if (viewer.role !== "creator" || !viewer.creatorId) {
    return { ok: false, status: 403, error: "Only the creator can update a personal deal." };
  }
  const rows = await db.select().from(creatorDealLog).where(and(eq(creatorDealLog.id, dealId), eq(creatorDealLog.creatorId, viewer.creatorId)));
  if (!rows[0]) return { ok: false, status: 404, error: "Not found." };
  const parsed = parseInput({ ...input, brand: input.brand || rows[0].brand, stage: input.stage || rows[0].stage });
  if (!parsed.ok) return parsed;
  await db.update(creatorDealLog).set({
    brand: parsed.values.brand,
    title: parsed.values.title ?? null,
    stage: parsed.values.stage,
    amountDisplay: parsed.values.amountDisplay ?? null,
    contact: parsed.values.contact ?? null,
    deliverables: parsed.values.deliverables ?? null,
    notes: parsed.values.notes ?? null,
    dueOn: parsed.values.dueOn ?? null,
    updatedAt: nowIso(),
  }).where(and(eq(creatorDealLog.id, dealId), eq(creatorDealLog.creatorId, viewer.creatorId)));
  return { ok: true, id: dealId };
}

export async function updateOwnDealStage(
  db: PortalDb,
  viewer: Viewer,
  dealId: string,
  stage: string,
): Promise<Result<{ id: string; stage: DealLogStage }>> {
  if (viewer.role !== "creator" || !viewer.creatorId) {
    return { ok: false, status: 403, error: "Only the creator can update a personal deal." };
  }
  if (!isDealLogStage(stage)) return { ok: false, status: 400, error: "Choose a stage." };
  const rows = await db.select().from(creatorDealLog).where(and(eq(creatorDealLog.id, dealId), eq(creatorDealLog.creatorId, viewer.creatorId)));
  if (!rows[0]) return { ok: false, status: 404, error: "Not found." };
  await db.update(creatorDealLog).set({ stage, updatedAt: nowIso() }).where(and(
    eq(creatorDealLog.id, dealId),
    eq(creatorDealLog.creatorId, viewer.creatorId),
  ));
  return { ok: true, id: dealId, stage };
}

export async function deleteOwnDealLog(db: PortalDb, viewer: Viewer, dealId: string): Promise<Result<{ id: string }>> {
  if (viewer.role !== "creator" || !viewer.creatorId) {
    return { ok: false, status: 403, error: "Only the creator can remove a personal deal." };
  }
  const rows = await db.select().from(creatorDealLog).where(and(eq(creatorDealLog.id, dealId), eq(creatorDealLog.creatorId, viewer.creatorId)));
  if (!rows[0]) return { ok: false, status: 404, error: "Not found." };
  await db.delete(creatorDealLog).where(and(eq(creatorDealLog.id, dealId), eq(creatorDealLog.creatorId, viewer.creatorId)));
  return { ok: true, id: dealId };
}
