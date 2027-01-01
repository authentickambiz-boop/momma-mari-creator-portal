import { archiveDealAction, reopenDealDateAction, reopenDealFlexibleAction } from "@/app/review-actions";

export function DealWindowActions({
  dealId,
  creatorId,
  proposedPostDate,
  back,
  showReopen,
}: {
  dealId: string;
  creatorId?: string | null;
  proposedPostDate?: string | null;
  back: "review" | "deal";
  showReopen: boolean;
}) {
  return (
    <div className="stack" data-deal-window={dealId}>
      {showReopen ? (
        <>
          <form action={reopenDealDateAction} className="stack">
            <input type="hidden" name="dealId" value={dealId} />
            <input type="hidden" name="back" value={back} />
            {creatorId ? <input type="hidden" name="creator" value={creatorId} /> : null}
            <label>
              New post date
              <input name="postDate" defaultValue={proposedPostDate ?? ""} placeholder="2026-12-20" aria-label="New post date" />
            </label>
            <button className="btn" type="submit">Approve and set this date</button>
          </form>
          <form action={reopenDealFlexibleAction}>
            <input type="hidden" name="dealId" value={dealId} />
            <input type="hidden" name="back" value={back} />
            {creatorId ? <input type="hidden" name="creator" value={creatorId} /> : null}
            <button className="btn" type="submit">Let her post on her own time</button>
          </form>
          <p className="note">Open posting has no hard deadline. Upload turns on right away. Nothing is emailed.</p>
        </>
      ) : null}
      <form action={archiveDealAction}>
        <input type="hidden" name="dealId" value={dealId} />
        <input type="hidden" name="back" value={back} />
        {creatorId ? <input type="hidden" name="creator" value={creatorId} /> : null}
        <button className="btn ghost" type="submit">Archive and hide from creator</button>
      </form>
    </div>
  );
}
