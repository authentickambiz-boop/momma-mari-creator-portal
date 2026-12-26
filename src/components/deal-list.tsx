"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { PromoVisual } from "@/components/promo-visual";
import { dealGroupId, dealMatchesQuery, groupDeals, type DealGroupId } from "@/lib/deal-groups";
import { expiryReasonLabel } from "@/lib/deal-window-label";
import { lastUpdatedLabel, shortDate } from "@/lib/format";
import { stageShortLabel } from "@/lib/stages";
import type { DealSummary } from "@/lib/types";
import type { PromoView } from "@/lib/promo-visuals";

export function DealList({
  deals,
  selectedId,
  creatorQuery,
  isOwner,
  creatorFirst,
  listNote,
  emptyCopy,
  visuals,
}: {
  deals: DealSummary[];
  selectedId: string | null;
  creatorQuery: string;
  isOwner: boolean;
  creatorFirst: boolean;
  listNote: string | null;
  emptyCopy: string | null;
  visuals: Record<string, PromoView>;
}) {
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<DealGroupId | "all">("all");
  const [archivedPref, setArchivedPref] = useState<{ query: string; open: boolean } | null>(null);
  const filtered = useMemo(
    () => deals.filter((deal) => dealMatchesQuery(deal, query)),
    [deals, query],
  );
  const sections = useMemo(() => groupDeals(filtered, creatorFirst), [filtered, creatorFirst]);
  const showCreator = creatorQuery.includes("all");
  const selected = deals.find((deal) => deal.id === selectedId) ?? null;
  const searchHitsArchived = query.trim().length > 0 && sections.some((section) => section.id === "archived" && section.deals.length > 0);
  const archivedOpen = archivedPref?.query === query
    ? archivedPref.open
    : searchHitsArchived || (selected ? dealGroupId(selected) === "archived" : false);

  if (deals.length === 0) {
    return (
      <div className="list">
        <div className="sec-title">Your deals</div>
        <div className="card empty-state">
          {emptyCopy ? <p className="note empty">{emptyCopy}</p> : (
            <>
              <b>No deals on your list yet.</b>
              <p className="note">When a brand says yes, Kamron turns the deal on here. Negotiation notes stay off this page until then.</p>
            </>
          )}
        </div>
      </div>
    );
  }

  const visible = tab === "all"
    ? sections.filter((section) => section.deals.length > 0)
    : sections.filter((section) => section.id === tab);

  return (
    <div className="list">
      <div className="sec-title">Your deals</div>
      <label className="deal-search-label" htmlFor="deal-search">Search deals</label>
      <input
        id="deal-search"
        className="deal-search"
        type="search"
        inputMode="search"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        placeholder="Brand, title, or id"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div className="deal-tabs" role="tablist" aria-label="Deal groups">
        <button type="button" role="tab" aria-selected={tab === "all"} onClick={() => setTab("all")}>
          All <span className="deal-count">{filtered.length}</span>
        </button>
        {sections.map((section) => (
          <button
            key={section.id}
            type="button"
            role="tab"
            aria-selected={tab === section.id}
            onClick={() => setTab(section.id)}
          >
            {section.label} <span className="deal-count">{section.deals.length}</span>
          </button>
        ))}
      </div>
      {filtered.length === 0 ? <p className="note empty">No deals match that search.</p> : null}
      <div className="deal-sections">
        {visible.map((section) => {
          const collapsed = section.id === "archived" && tab === "all" && !archivedOpen;
          return (
            <section key={section.id} data-deal-group={section.id} aria-label={section.label}>
              {section.id === "archived" && tab === "all" ? (
                <button
                  type="button"
                  className="deal-archived-toggle"
                  aria-expanded={archivedOpen}
                  onClick={() => setArchivedPref({ query, open: !archivedOpen })}
                >
                  <span>{section.label}</span>
                  <span className="deal-count">{section.deals.length}</span>
                </button>
              ) : (
                <div className="deal-group-head">
                  <h2>{section.label}</h2>
                  <span className="deal-count">{section.deals.length}</span>
                </div>
              )}
              <p className="note">{section.hint}</p>
              {section.deals.length === 0 ? <p className="note empty">Nothing in this group.</p> : null}
              {collapsed ? null : (
                <div className="deal-section-cards">
                  {section.deals.map((deal) => (
                    <Link
                      key={deal.id}
                      href={`/deals/${deal.id}${creatorQuery}`}
                      className={selectedId === deal.id ? "deal on" : "deal"}
                      data-deal-id={deal.id}
                    >
                      <PromoVisual visual={visuals[deal.id]?.choice ?? null} brand={deal.brand} compact showCheck={isOwner} linkSource={false} />
                      <div className="top">
                        <span className="name">{deal.brand}</span>
                        <span className="amt">{deal.amountDisplay}</span>
                      </div>
                      <div className="note">{showCreator ? `${deal.creatorName} · ` : ""}{deal.subtitle}</div>
                      <div className="deal-id">{deal.id}</div>
                      {deal.chips.map((chip) => (
                        <span key={chip.text} className={`chip ${chip.tone}`}>{chip.text}</span>
                      ))}
                      {deal.workflowStage ? <div className="note" data-live-stage>{stageShortLabel(deal.workflowStage)}</div> : null}
                      {deal.uploadDue ? (
                        <div className="next" data-upload-due>
                          Upload due {shortDate(deal.uploadDue)}
                          {deal.deadlineFlag === "overdue" ? " · Overdue" : deal.deadlineFlag === "reminder" ? " · Due soon" : ""}
                        </div>
                      ) : null}
                      {deal.postDate ? <div className="note">Brand post date {shortDate(deal.postDate) || deal.postDate}</div> : null}
                      {deal.deadlineReview === "pending" ? <div className="note">With Kamron · {expiryReasonLabel(deal.expiryReason)}</div> : null}
                      {deal.deadlineReview === "archived" ? <div className="note">Archived</div> : null}
                      {deal.postingFlexible ? <div className="note">Open posting</div> : null}
                      {deal.rushRevision ? <div className="callout">Rush revision</div> : null}
                      <div className="note" data-live-updated>{lastUpdatedLabel(deal.updatedAt)}</div>
                      {deal.nextStep ? <div className="next">→ {deal.nextStep}</div> : null}
                    </Link>
                  ))}
                </div>
              )}
            </section>
          );
        })}
      </div>
      {listNote ? <p className="note">{listNote}</p> : null}
      {deals.some((deal) => deal.isSeed) ? (
        <p className="note">Seed data. These deals were loaded from the Oct 17, 2026 mockup. Deals the bot adds later are not marked seed.</p>
      ) : null}
    </div>
  );
}
