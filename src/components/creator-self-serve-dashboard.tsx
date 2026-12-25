import Link from "next/link";
import type { DealSummary } from "@/lib/types";

export function CreatorSelfServeDashboard({
  uploadQueue,
  activeDeals,
  offersWaiting,
}: {
  uploadQueue: DealSummary[];
  activeDeals: DealSummary[];
  offersWaiting: number;
}) {
  return (
    <div className="stack creator-self-serve" data-creator-self-serve="true">
      <section className="card stack">
        <div className="sec-title">Active deliverables and draft uploads</div>
        {uploadQueue.length === 0 && activeDeals.length === 0 ? (
          <p className="note empty">No active deliverables right now. Stale and archived cards stay off this list.</p>
        ) : null}
        {uploadQueue.length > 0 ? (
          <ul className="timeline">
            {uploadQueue.map((deal) => (
              <li key={`upload-${deal.id}`}>
                <Link href={`/deals/${deal.id}`}><b>{deal.brand}</b></Link>
                <div className="note">Draft upload is open{deal.nextStep ? ` · ${deal.nextStep}` : ""}</div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="note">No drafts waiting to upload.</p>
        )}
        {activeDeals.filter((deal) => !deal.uploadEnabled).length > 0 ? (
          <ul className="timeline">
            {activeDeals.filter((deal) => !deal.uploadEnabled).map((deal) => (
              <li key={deal.id}>
                <Link href={`/deals/${deal.id}`}><b>{deal.brand}</b></Link>
                <div className="note">{deal.nextStep || "This deal is in progress."}</div>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
      <section className="card stack">
        <div className="sec-title">Offers and possible brand deals</div>
        {offersWaiting > 0 ? (
          <p>
            {offersWaiting === 1 ? "1 offer is waiting." : `${offersWaiting} offers are waiting.`}{" "}
            <Link href="/offers">Open offers</Link> to say you are interested, pass, suggest a counter, or ask a question.
          </p>
        ) : (
          <p className="note empty">No offers waiting. Check back later.</p>
        )}
        <p className="note">
          Personal deals you booked yourself stay on <Link href="/deal-log">My deal log</Link>.
          New to the roster? Finish <Link href="/start">Onboarding</Link>.
        </p>
      </section>
    </div>
  );
}
