import Link from "next/link";
import { archiveOfferReviewAction, editReviewAction, publishReviewAction, rejectReviewAction, saveReplyDraftAction } from "@/app/review-actions";
import { CopyText } from "@/components/copy-text";
import { DealWindowActions } from "@/components/deal-window-actions";
import { PortalFrame } from "@/components/portal-frame";
import { brandReplyDrafts } from "@/db/schema";
import { loadPortal } from "@/lib/current-user";
import { offerReviewStatus, listOwnerDealReviews } from "@/lib/creator-deal-review";
import { listDealReviews } from "@/lib/deal-review";
import { expiryReasonLabel, listWindowReviews, sweepExpiredDeals } from "@/lib/deal-window";
import { stageAdminLabel } from "@/lib/stages";
import { dealNoticeNote } from "@/lib/deal-notice-notes";

export const dynamic = "force-dynamic";

export default async function ReviewPage({ searchParams }: { searchParams: Promise<{ saved?: string; reviewError?: string; deal?: string }> }) {
  const params = await searchParams;
  const portal = await loadPortal(null);
  if (portal.viewer.role === "admin") await sweepExpiredDeals(portal.db);
  if (portal.viewer.role !== "admin") {
    return (
      <PortalFrame viewer={portal.viewer} tab="review" creators={portal.creators} viewedId={portal.viewedId} hello={<h1>Deal review</h1>}>
        <p className="note">Only Kamron reviews new deals.</p>
      </PortalFrame>
    );
  }
  const queue = await listDealReviews(portal.db);
  const windows = await listWindowReviews(portal.db);
  const offerBoard = await listOwnerDealReviews(portal.db, portal.viewer);
  const waitingOffers = offerBoard.ok ? offerBoard.reviews.filter((offer) => offerReviewStatus(offer.decision) === "waiting") : [];
  const drafts = await portal.db.select().from(brandReplyDrafts);
  const draftByDeal = new Map(drafts.map((row) => [row.dealId, row.body]));
  const reviewError = dealNoticeNote(params.reviewError);
  return (
    <PortalFrame
      viewer={portal.viewer}
      tab="review"
      creators={portal.creators}
      viewedId={portal.viewedId}
      hello={<div className="hello"><div><h1>Deal review</h1><p>New deals stay hidden until you publish them. Expired deals wait here for a new date, open posting, or an archive. Nothing here sends email.</p></div></div>}
    >
      {params.saved === "draft" ? <p className="note">Draft saved. Nothing was emailed.</p> : null}
      {params.saved === "published" ? <p className="note">Published. The creator can see it now.</p> : null}
      {params.saved === "rejected" ? <p className="note">Rejected. The creator still cannot see it.</p> : null}
      {params.saved === "reopened" ? <p className="note">Back on her list. She can upload. Nothing was emailed.</p> : null}
      {params.saved === "flexible" ? <p className="note">Open posting is on. She can upload on her own time. Nothing was emailed.</p> : null}
      {params.saved === "archived" ? <p className="note">Archived. The creator cannot see that deal.</p> : null}
      {params.saved === "offers" ? <p className="note">Archived. Those offer cards are off her list. Nothing was emailed.</p> : null}
      {reviewError ? <p className="private-note">{reviewError}</p> : null}
      <div className="stack" style={{ marginBottom: 18 }} data-window-review>
        <h2>Expired and missed deadlines</h2>
        <p className="note">These deals are off the creator's list. Set a new post date, let her post on her own time, or archive the deal.</p>
        {windows.length === 0 ? <p className="note empty">No expired deals are waiting.</p> : null}
        {windows.map((deal) => (
          <article key={deal.id} className="card stack" id={`window-${deal.id}`}>
            <b>{deal.brand}</b>
            <p className="note">{deal.creatorName} · {expiryReasonLabel(deal.expiryReason)} · {stageAdminLabel(deal.workflowStage)}</p>
            <p className="note">Post date on the deal: {deal.postDate || "None"}{deal.proposedPostDate ? ` · Bot asked for ${deal.proposedPostDate}` : ""}{deal.proposedFlexible ? " · Bot asked for open posting" : ""}</p>
            <DealWindowActions dealId={deal.id} creatorId={deal.creatorId} proposedPostDate={deal.proposedPostDate} back="review" showReopen />
            <Link href={`/deals/${deal.id}?creator=${deal.creatorId}`}>Open the deal</Link>
          </article>
        ))}
      </div>
      <div className="stack" style={{ marginBottom: 18 }} data-offer-archive>
        <h2>Waiting offer cards</h2>
        <p className="note">Old cards stuck on Waiting stay on her Offers page until you archive them. Archiving hides the card. It does not email anyone.</p>
        <form action={archiveOfferReviewAction} className="stage-form">
          <input type="hidden" name="back" value="review" />
          <label>Archive waiting cards created before<input name="createdBefore" type="date" defaultValue="2026-12-01" aria-label="Archive waiting cards created before" /></label>
          <button className="btn ghost" type="submit">Archive those waiting cards</button>
        </form>
        {waitingOffers.length === 0 ? <p className="note empty">No offer cards are waiting.</p> : null}
        {waitingOffers.map((offer) => (
          <article key={offer.id} className="card stack">
            <b>{offer.brand}</b>
            <p className="note">{offer.creatorName} · {offer.offerLabel} · {offer.createdAt.slice(0, 10)}</p>
            <form action={archiveOfferReviewAction}>
              <input type="hidden" name="back" value="review" />
              <input type="hidden" name="offerId" value={offer.id} />
              <button className="btn ghost" type="submit">Archive this card</button>
            </form>
          </article>
        ))}
      </div>
      <h2>New deals</h2>
      {queue.length === 0 ? <p className="note empty">Nothing is waiting for review.</p> : null}
      <div className="stack">
        {queue.map((deal) => {
          const draft = draftByDeal.get(deal.id) ?? "";
          return (
            <article key={deal.id} className="card stack" id={`review-${deal.id}`}>
              <b>{deal.brand}</b>
              <p className="note">{deal.creatorName} · {stageAdminLabel(deal.workflowStage)} · Hidden from the creator</p>
              <form action={editReviewAction} className="stack">
                <input type="hidden" name="dealId" value={deal.id} />
                <label>Brand<input name="brand" defaultValue={deal.brand} /></label>
                <label>Subtitle<input name="subtitle" defaultValue={deal.subtitle ?? ""} /></label>
                <label>Brand post date<input name="postDate" defaultValue={deal.postDate ?? ""} placeholder="2026-11-20" /></label>
                <label>Agreed rate, dollars<input name="rate" inputMode="decimal" placeholder="800" /></label>
                <label>Notes only you see<textarea name="kamronNotes" rows={2} /></label>
                <label className="contract-choices"><input type="checkbox" name="productRequired" value="1" defaultChecked={deal.productRequired} /> Product required</label>
                <label className="contract-choices"><input type="checkbox" name="rushRevision" value="1" defaultChecked={deal.rushRevision} /> Rush revision</label>
                <button className="btn ghost" type="submit">Save edits</button>
              </form>
              <form action={saveReplyDraftAction} className="stack">
                <input type="hidden" name="dealId" value={deal.id} />
                <label>Reply draft, only you see this<textarea name="body" rows={4} defaultValue={draft} placeholder="Hi, MariClare is interested..." /></label>
                <button className="btn ghost" type="submit">Save draft</button>
              </form>
              {draft ? <CopyText text={draft} label="Copy reply" /> : null}
              <p className="note">Saving a draft does not email the brand. Copy it, or send it yourself later.</p>
              <form action={publishReviewAction}>
                <input type="hidden" name="dealId" value={deal.id} />
                <button className="btn" type="submit">Publish to {deal.creatorName}</button>
              </form>
              <form action={rejectReviewAction}>
                <input type="hidden" name="dealId" value={deal.id} />
                <button className="btn ghost" type="submit">Reject</button>
              </form>
              <Link href={`/deals/${deal.id}?creator=${deal.creatorId}`}>Open the deal</Link>
            </article>
          );
        })}
      </div>
    </PortalFrame>
  );
}
