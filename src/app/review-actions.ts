"use server";

import { redirect } from "next/navigation";
import { getDb } from "@/db/getDb";
import { currentViewer } from "@/lib/current-user";
import { dollarsToCents } from "@/lib/deal-rules";
import { dealNoticeCode } from "@/lib/deal-notice-notes";
import { archiveOfferReview } from "@/lib/creator-deal-review";
import { archiveDeal, reopenDealFlexible, reopenDealWithDate } from "@/lib/deal-window";
import { askCreatorToConfirmRate, confirmAgreedRate, dealFlagQuery, editDealReview, publishDealReview, rejectDealReview, saveBrandReplyDraft } from "@/lib/deal-review";

function back(dealId: string, error?: string) {
  const query = new URLSearchParams();
  if (dealId) query.set("deal", dealId);
  if (error) query.set("reviewError", dealNoticeCode(error));
  const suffix = query.toString();
  return suffix ? `/review?${suffix}` : "/review";
}

export async function publishReviewAction(formData: FormData) {
  const viewer = await currentViewer();
  if (!viewer) redirect("/login");
  const dealId = String(formData.get("dealId") ?? "");
  const db = await getDb();
  const result = await publishDealReview(db, { dealId, actorEmail: viewer.email, actorRole: viewer.role });
  if (!result.ok) redirect(back(dealId, result.error));
  redirect("/review?saved=published");
}

export async function rejectReviewAction(formData: FormData) {
  const viewer = await currentViewer();
  if (!viewer) redirect("/login");
  const dealId = String(formData.get("dealId") ?? "");
  const db = await getDb();
  const result = await rejectDealReview(db, { dealId, actorEmail: viewer.email, actorRole: viewer.role });
  if (!result.ok) redirect(back(dealId, result.error));
  redirect("/review?saved=rejected");
}

export async function editReviewAction(formData: FormData) {
  const viewer = await currentViewer();
  if (!viewer) redirect("/login");
  const dealId = String(formData.get("dealId") ?? "");
  const db = await getDb();
  const dollars = String(formData.get("rate") ?? "").trim();
  const rateCents = dollars ? dollarsToCents(dollars) : undefined;
  const result = await editDealReview(db, {
    dealId,
    actorRole: viewer.role,
    brand: String(formData.get("brand") ?? ""),
    subtitle: String(formData.get("subtitle") ?? ""),
    postDate: String(formData.get("postDate") ?? ""),
    kamronNotes: String(formData.get("kamronNotes") ?? ""),
    productRequired: formData.get("productRequired") === "1",
    rushRevision: formData.get("rushRevision") === "1",
    rateCents: rateCents == null ? undefined : rateCents,
  });
  if (!result.ok) redirect(back(dealId, result.error));
  redirect(back(dealId));
}

export async function saveReplyDraftAction(formData: FormData) {
  const viewer = await currentViewer();
  if (!viewer) redirect("/login");
  const dealId = String(formData.get("dealId") ?? "");
  const db = await getDb();
  const result = await saveBrandReplyDraft(db, {
    dealId,
    actorEmail: viewer.email,
    actorRole: viewer.role,
    body: String(formData.get("body") ?? ""),
  });
  const stay = String(formData.get("back") ?? "");
  const creator = String(formData.get("creator") ?? "");
  if (!result.ok) {
    if (stay === "deal") redirect(dealFlagQuery({ dealId, creator, replyError: dealNoticeCode(result.error) }));
    redirect(back(dealId, result.error));
  }
  if (stay === "deal") redirect(dealFlagQuery({ dealId, creator, reply: "saved" }));
  const saved = new URLSearchParams({ saved: "draft" });
  if (dealId) saved.set("deal", dealId);
  redirect(`/review?${saved.toString()}`);
}

export async function askRateAction(formData: FormData) {
  const viewer = await currentViewer();
  if (!viewer) redirect("/login");
  const db = await getDb();
  const result = await askCreatorToConfirmRate(db, { dealId: String(formData.get("dealId") ?? ""), actorRole: viewer.role });
  const dealId = String(formData.get("dealId") ?? "");
  const creator = String(formData.get("creator") ?? "");
  if (!result.ok) redirect(dealFlagQuery({ dealId, creator, rateError: dealNoticeCode(result.error) }));
  redirect(dealFlagQuery({ dealId, creator, rate: "asked" }));
}

export async function confirmRateAction(formData: FormData) {
  const viewer = await currentViewer();
  if (!viewer) redirect("/login");
  const db = await getDb();
  const result = await confirmAgreedRate(db, {
    dealId: String(formData.get("dealId") ?? ""),
    actorRole: viewer.role,
    creatorId: viewer.creatorId,
  });
  const dealId = String(formData.get("dealId") ?? "");
  const creator = String(formData.get("creator") ?? "");
  if (!result.ok) redirect(dealFlagQuery({ dealId, creator, rateError: dealNoticeCode(result.error) }));
  redirect(dealFlagQuery({ dealId, creator, rate: "confirmed" }));
}

function windowBack(formData: FormData, dealId: string, saved: string | null, error?: string) {
  const stay = String(formData.get("back") ?? "");
  if (stay === "dashboard") {
    return error ? `/dashboard?offers=1` : "/dashboard?offers=archived";
  }
  if (stay === "deal") {
    const creator = String(formData.get("creator") ?? "");
    if (error) return dealFlagQuery({ dealId, creator, datesError: dealNoticeCode(error) });
    return dealFlagQuery({ dealId, creator, dates: saved });
  }
  if (error) return back(dealId, error);
  const query = new URLSearchParams();
  if (saved) query.set("saved", saved);
  if (dealId) query.set("deal", dealId);
  const suffix = query.toString();
  return suffix ? `/review?${suffix}` : "/review";
}

export async function reopenDealDateAction(formData: FormData) {
  const viewer = await currentViewer();
  if (!viewer) redirect("/login");
  const dealId = String(formData.get("dealId") ?? "");
  const db = await getDb();
  const result = await reopenDealWithDate(db, {
    dealId,
    actorEmail: viewer.email,
    actorRole: viewer.role,
    postDate: String(formData.get("postDate") ?? ""),
  });
  if (!result.ok) redirect(windowBack(formData, dealId, null, result.error));
  redirect(windowBack(formData, dealId, "reopened"));
}

export async function reopenDealFlexibleAction(formData: FormData) {
  const viewer = await currentViewer();
  if (!viewer) redirect("/login");
  const dealId = String(formData.get("dealId") ?? "");
  const db = await getDb();
  const result = await reopenDealFlexible(db, { dealId, actorEmail: viewer.email, actorRole: viewer.role });
  if (!result.ok) redirect(windowBack(formData, dealId, null, result.error));
  redirect(windowBack(formData, dealId, "flexible"));
}

export async function archiveDealAction(formData: FormData) {
  const viewer = await currentViewer();
  if (!viewer) redirect("/login");
  const dealId = String(formData.get("dealId") ?? "");
  const db = await getDb();
  const result = await archiveDeal(db, { dealId, actorRole: viewer.role });
  if (!result.ok) redirect(windowBack(formData, dealId, null, result.error));
  redirect(windowBack(formData, dealId, "archived"));
}

export async function archiveOfferReviewAction(formData: FormData) {
  const viewer = await currentViewer();
  if (!viewer) redirect("/login");
  const db = await getDb();
  const before = String(formData.get("createdBefore") ?? "").trim();
  const result = await archiveOfferReview(db, {
    id: String(formData.get("offerId") ?? ""),
    actorRole: viewer.role,
    creatorId: String(formData.get("creatorId") ?? "").trim() || null,
    createdBefore: before || null,
  });
  const dealId = String(formData.get("dealId") ?? "");
  if (result.status >= 400) {
    const error = "error" in result.body ? result.body.error : "That offer card is not on the list.";
    redirect(windowBack(formData, dealId, null, error));
  }
  redirect(windowBack(formData, dealId, "offers"));
}

export async function ownerDealFlagsAction(formData: FormData) {
  const viewer = await currentViewer();
  if (!viewer) redirect("/login");
  const db = await getDb();
  const dollars = String(formData.get("rate") ?? "").trim();
  const dealId = String(formData.get("dealId") ?? "");
  const creator = String(formData.get("creator") ?? "");
  if (dollars && dollarsToCents(dollars) == null) {
    redirect(dealFlagQuery({ dealId, creator, datesError: dealNoticeCode("Enter the rate in dollars.") }));
  }
  const result = await editDealReview(db, {
    dealId,
    actorRole: viewer.role,
    postDate: String(formData.get("postDate") ?? ""),
    productRequired: formData.get("productRequired") === "1",
    rushRevision: formData.get("rushRevision") === "1",
    rateCents: dollars ? dollarsToCents(dollars) ?? undefined : undefined,
  });
  if (!result.ok) redirect(dealFlagQuery({ dealId, creator, datesError: dealNoticeCode(result.error) }));
  redirect(dealFlagQuery({ dealId, creator, dates: "saved" }));
}
