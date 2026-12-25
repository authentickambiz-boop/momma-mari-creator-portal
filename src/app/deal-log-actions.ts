"use server";

import { redirect } from "next/navigation";
import { getDb } from "@/db/getDb";
import { currentViewer } from "@/lib/current-user";
import { deleteOwnDealLog, logDeal, updateOwnDealLog, updateOwnDealStage } from "@/lib/creator-deal-log";
import { mutationCreatorId } from "@/lib/rbac-scope";

function fail(error: string) {
  redirect(`/deal-log?error=${encodeURIComponent(error)}`);
}

export async function logDealAction(formData: FormData) {
  const viewer = await currentViewer();
  if (!viewer) redirect("/login");
  const creatorId = mutationCreatorId(viewer, String(formData.get("creatorId") ?? ""));
  if (viewer.role !== "creator" || !creatorId) fail("Only the creator can log a personal deal.");
  const db = await getDb();
  const result = await logDeal(db, viewer, {
    creatorId,
    brand: String(formData.get("brand") ?? ""),
    title: String(formData.get("title") ?? ""),
    stage: String(formData.get("stage") ?? "inquiry"),
    amountDisplay: String(formData.get("amountDisplay") ?? ""),
    contact: String(formData.get("contact") ?? ""),
    deliverables: String(formData.get("deliverables") ?? ""),
    notes: String(formData.get("notes") ?? ""),
    dueOn: String(formData.get("dueOn") ?? ""),
  });
  if (!result.ok) fail(result.error);
  redirect("/deal-log?saved=1");
}

export async function updateDealLogAction(formData: FormData) {
  const viewer = await currentViewer();
  if (!viewer) redirect("/login");
  const db = await getDb();
  const result = await updateOwnDealLog(db, viewer, String(formData.get("id") ?? ""), {
    brand: String(formData.get("brand") ?? ""),
    title: String(formData.get("title") ?? ""),
    stage: String(formData.get("stage") ?? ""),
    amountDisplay: String(formData.get("amountDisplay") ?? ""),
    notes: String(formData.get("notes") ?? ""),
  });
  if (!result.ok) fail(result.error);
  redirect("/deal-log?saved=1");
}

export async function updateDealLogStageAction(formData: FormData) {
  const viewer = await currentViewer();
  if (!viewer) redirect("/login");
  const db = await getDb();
  const result = await updateOwnDealStage(db, viewer, String(formData.get("id") ?? ""), String(formData.get("stage") ?? ""));
  if (!result.ok) fail(result.error);
  redirect("/deal-log?saved=1");
}

export async function deleteDealLogAction(formData: FormData) {
  const viewer = await currentViewer();
  if (!viewer) redirect("/login");
  const db = await getDb();
  const result = await deleteOwnDealLog(db, viewer, String(formData.get("id") ?? ""));
  if (!result.ok) fail(result.error);
  redirect("/deal-log?saved=1");
}
