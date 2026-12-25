import Link from "next/link";
import { CreatorDealLogger } from "@/components/creator-deal-logger";
import { PortalFrame } from "@/components/portal-frame";
import { listDealLog } from "@/lib/creator-deal-log";
import { loadPortal } from "@/lib/current-user";

export default async function DealLogPage({
  searchParams,
}: {
  searchParams: Promise<{ creator?: string; saved?: string; error?: string }>;
}) {
  const params = await searchParams;
  const portal = await loadPortal(params.creator ?? null);
  if (portal.viewer.role === "manager") {
    return (
      <PortalFrame viewer={portal.viewer} tab="deal-log" creators={portal.creators} viewedId={portal.viewedId} hello={<h1>My deal log</h1>}>
        <p className="note">Personal deal logs stay with each creator and the owner.</p>
      </PortalFrame>
    );
  }
  const rows = await listDealLog(portal.db, portal.viewer, portal.viewedId === "all" ? null : portal.viewedId);
  const canEdit = portal.viewer.role === "creator";
  return (
    <PortalFrame
      viewer={portal.viewer}
      tab="deal-log"
      creators={portal.creators}
      viewedId={portal.viewedId}
      hello={<div className="hello"><div><h1>My deal log</h1><p>Personal brand deals, separate from agency-managed work. Media kit and analytics stay on their own pages.</p></div></div>}
    >
      {params.saved ? <p className="note">Saved. Nothing was emailed.</p> : null}
      {params.error ? <p className="note alert" role="alert">{params.error}</p> : null}
      <p className="note">
        <Link href="/media-kit">Media kit</Link>
        {" · "}
        <Link href="/analytics">Analytics</Link>
      </p>
      <CreatorDealLogger rows={rows} canEdit={canEdit} />
    </PortalFrame>
  );
}
