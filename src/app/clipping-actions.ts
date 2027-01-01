"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/db/getDb";
import { clippingFormCode, CLIPPING_PATH, CLIPPING_THANKS_PATH, submitClippingSignup } from "@/lib/clipping-signup";
import { requestClientIp } from "@/lib/request-ip";

export async function submitClippingSignupAction(formData: FormData) {
  const db = await getDb();
  const headerList = await headers();
  const result = await submitClippingSignup(db, {
    name: String(formData.get("name") ?? ""),
    email: String(formData.get("email") ?? ""),
    role: String(formData.get("role") ?? ""),
    links: String(formData.get("links") ?? ""),
    mainPlatform: String(formData.get("mainPlatform") ?? ""),
    games: String(formData.get("games") ?? ""),
    plan: String(formData.get("plan") ?? ""),
    streamsPerWeek: String(formData.get("streamsPerWeek") ?? ""),
    streamLength: String(formData.get("streamLength") ?? ""),
    creatorNote: String(formData.get("creatorNote") ?? ""),
    leaveOut: String(formData.get("leaveOut") ?? ""),
    rights: formData.get("rights") === "1",
    notes: String(formData.get("notes") ?? ""),
  }, {
    ip: requestClientIp(headerList),
    honeypot: String(formData.get("website") ?? ""),
  });
  if (!result.ok) redirect(`${CLIPPING_PATH}?error=${clippingFormCode(result.error)}`);
  redirect(CLIPPING_THANKS_PATH);
}
