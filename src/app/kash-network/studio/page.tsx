import { PortalFrame } from "@/components/portal-frame";
import { KashStudio } from "@/components/kash-studio";
import { loadPortal } from "@/lib/current-user";
import { homelabEntitlementFor } from "@/lib/homelab-entitlements";
import { listHomelabJobs } from "@/lib/homelab-jobs";
import { listHomelabReviews } from "@/lib/homelab-reviews";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "KA$H Network studio",
  description: "Review home-lab renders, scores, and TikTok inbox drafts.",
  robots: { index: false, follow: false },
};

export default async function KashNetworkStudioPage({
  searchParams,
}: {
  searchParams: Promise<{ creator?: string }>;
}) {
  const params = await searchParams;
  const portal = await loadPortal(params.creator ?? null, { allowIncompleteProfile: true });
  const creatorId = portal.viewer.role === "creator" ? portal.viewer.creatorId : (params.creator || portal.viewedId === "all" ? null : portal.viewedId);
  const jobs = await listHomelabJobs(portal.db, { creatorId, limit: "50" });
  const reviews = await listHomelabReviews(portal.db, creatorId);
  const entitlement = await homelabEntitlementFor(portal.db, portal.viewer, creatorId);
  const jobRows = jobs.status === 200 ? (jobs.body as { jobs: Array<Record<string, unknown>> }).jobs : [];
  const reviewRows = reviews.status === 200 ? (reviews.body as { reviews: Array<Record<string, unknown>> }).reviews : [];
  return (
    <PortalFrame
      viewer={portal.viewer}
      tab="studio"
      creators={portal.creators}
      viewedId={portal.viewedId}
      hello={<div className="hello"><div><h1>KA$H studio</h1><p>Review rendered clips, keep autoPost off, and send approved videos to TikTok inbox drafts.</p></div></div>}
    >
      {portal.viewer.role === "manager" ? <p className="note">Managers do not review home-lab clips.</p> : (
        <KashStudio
          creatorId={creatorId}
          entitlement={entitlement}
          initialJobs={jobRows as never}
          initialReviews={reviewRows as never}
        />
      )}
    </PortalFrame>
  );
}
