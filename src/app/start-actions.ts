"use server";

import { redirect } from "next/navigation";
import { getDb } from "@/db/getDb";
import { currentViewer } from "@/lib/current-user";
import { saveStartChecklist } from "@/lib/creator-start-checklist";
import { mutationCreatorId } from "@/lib/rbac-scope";

export async function saveStartChecklistAction(formData: FormData) {
  const viewer = await currentViewer();
  if (!viewer) redirect("/login");
  const creatorId = mutationCreatorId(viewer, String(formData.get("creatorId") ?? ""));
  if (viewer.role !== "creator" || !creatorId) redirect("/start?error=own");
  const db = await getDb();
  const result = await saveStartChecklist(db, viewer, {
    creatorId,
    payoutMethod: String(formData.get("payoutMethod") ?? ""),
    guidelinesAcked: formData.get("guidelinesAcked") === "1",
    walkthroughDone: formData.get("walkthroughDone") === "1",
    readyForDeals: formData.get("readyForDeals") === "1",
    handlesReady: formData.get("handlesReady") === "1",
    w9Ready: formData.get("w9Ready") === "1",
  });
  if (!result.ok) redirect("/start?error=1");
  redirect("/start?saved=1");
}
