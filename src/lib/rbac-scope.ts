import type { CreatorProfile, PaymentView, Viewer } from "./types";

export type TenantScope =
  | { kind: "all" }
  | { kind: "assigned"; creatorIds: string[] }
  | { kind: "own"; creatorId: string };

/** Creator tenant is always the session creatorId. Staff may request a roster id. */
export function resolveScope(viewer: Viewer, requested: string | null): TenantScope {
  if (viewer.role === "creator") {
    return { kind: "own", creatorId: viewer.creatorId ?? "" };
  }
  if (viewer.role === "manager") {
    return { kind: "assigned", creatorIds: viewer.assignedCreatorIds ?? [] };
  }
  if (!requested || requested === "all") return { kind: "all" };
  return { kind: "assigned", creatorIds: [requested] };
}

export function creatorAskedForOther(viewer: Viewer, requested: string | null) {
  if (viewer.role !== "creator") return false;
  if (!requested || requested === "all") return false;
  return requested !== viewer.creatorId;
}

export function mutationCreatorId(viewer: Viewer, requested?: string | null) {
  if (viewer.role === "creator") return viewer.creatorId;
  const value = requested?.trim() ?? "";
  if (viewer.role === "admin") return value || null;
  if (viewer.role === "manager" && value && (viewer.assignedCreatorIds ?? []).includes(value)) return value;
  return null;
}

export function canAccessCreatorRecord(viewer: Viewer, creatorId: string) {
  if (viewer.role === "admin") return true;
  if (viewer.role === "manager") return (viewer.assignedCreatorIds ?? []).includes(creatorId);
  return viewer.role === "creator" && viewer.creatorId === creatorId;
}

/** Cross-tenant misses look like missing rows so other creators are not confirmed. */
export function assertRecordAccess(viewer: Viewer, creatorId: string) {
  if (canAccessCreatorRecord(viewer, creatorId)) return { ok: true as const };
  return { ok: false as const, status: 404 as const, error: "Not found." };
}

export function scopeIds(scope: TenantScope, rosterIds: string[]) {
  if (scope.kind === "all") return rosterIds;
  if (scope.kind === "own") return scope.creatorId ? [scope.creatorId] : [];
  return rosterIds.filter((id) => scope.creatorIds.includes(id));
}

export function filterByScope<T extends { creatorId: string }>(rows: T[], viewer: Viewer) {
  return rows.filter((row) => canAccessCreatorRecord(viewer, row.creatorId));
}

const CREATOR_HIDDEN_PROFILE_KEYS = [
  "splitPercent",
  "driveFolderId",
  "primaryManagerId",
  "backupManagerId",
  "listNote",
] as const;

/** Creator payloads never include agency split, drive ids, manager assignment, or roster notes. */
export function stripCreatorProfile(profile: CreatorProfile, viewer: Viewer): CreatorProfile {
  if (viewer.role !== "creator") return profile;
  return {
    ...profile,
    splitPercent: null,
    driveFolderId: null,
    primaryManagerId: null,
    backupManagerId: null,
    listNote: null,
  };
}

export function stripPaymentForCreator(payment: PaymentView, viewer: Viewer): PaymentView {
  if (viewer.role !== "creator") return payment;
  return {
    ...payment,
    agencySplitPercent: null,
  };
}

export function stripForCreator<T extends Record<string, unknown>>(payload: T, viewer: Viewer): T {
  if (viewer.role !== "creator") return payload;
  const next = { ...payload };
  for (const key of [
    "kamronNotes",
    "minRates",
    "splitPercent",
    "agencySplitPercent",
    "agencyCents",
    "gmailRefreshToken",
    "driveRefreshToken",
    "refreshToken",
  ]) {
    if (key in next) (next as Record<string, unknown>)[key] = null;
  }
  return next;
}

export function creatorProfileLeakKeys() {
  return CREATOR_HIDDEN_PROFILE_KEYS;
}
