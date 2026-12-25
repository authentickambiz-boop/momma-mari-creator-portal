import Link from "next/link";
import { saveStartChecklistAction } from "@/app/start-actions";
import { PortalFrame } from "@/components/portal-frame";
import { listStartChecklistProgress, startChecklistFor } from "@/lib/creator-start-checklist";
import { loadPortal } from "@/lib/current-user";

export default async function StartOnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ creator?: string; saved?: string; error?: string }>;
}) {
  const params = await searchParams;
  const portal = await loadPortal(params.creator ?? "all");
  if (portal.viewer.role === "manager") {
    return (
      <PortalFrame viewer={portal.viewer} tab="onboarding" creators={portal.creators} viewedId={portal.viewedId} hello={<h1>Onboarding</h1>}>
        <p className="note">Onboarding checklists stay with each creator and the owner.</p>
      </PortalFrame>
    );
  }
  if (portal.viewer.role === "admin" && (!portal.viewed || portal.viewedId === "all")) {
    const progress = await listStartChecklistProgress(portal.db, portal.viewer);
    return (
      <PortalFrame viewer={portal.viewer} tab="onboarding" creators={portal.creators} viewedId={portal.viewedId} hello={<div className="hello"><div><h1>Onboarding</h1><p>Each creator&apos;s checklist progress. Open a creator to read the saved steps.</p></div></div>}>
        <div className="card">
          <table>
            <thead><tr><th>Creator</th><th>Progress</th><th></th></tr></thead>
            <tbody>
              {progress.map((row) => (
                <tr key={row.creatorId}>
                  <td>{row.name}</td>
                  <td>{row.doneCount} of {row.total}{row.complete ? " · Ready" : ""}</td>
                  <td><Link href={`/start?creator=${row.creatorId}`}>Open</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </PortalFrame>
    );
  }
  const creatorId = portal.viewer.role === "creator" ? portal.viewer.creatorId : portal.viewed?.id;
  if (!creatorId) {
    return (
      <PortalFrame viewer={portal.viewer} tab="onboarding" creators={portal.creators} viewedId={portal.viewedId} hello={<h1>Onboarding</h1>}>
        <p className="note">Pick a creator.</p>
      </PortalFrame>
    );
  }
  const checklist = await startChecklistFor(portal.db, creatorId);
  const own = portal.viewer.role === "creator";
  return (
    <PortalFrame
      viewer={portal.viewer}
      tab="onboarding"
      creators={portal.creators}
      viewedId={portal.viewedId}
      hello={<div className="hello"><div><h1>Onboarding</h1><p>{checklist.doneCount} of {checklist.total} steps done. Each save stays on this sign-in. Nothing is emailed.</p></div></div>}
    >
      {params.saved ? <p className="note">Saved. Nothing was emailed.</p> : null}
      {params.error ? <p className="note alert" role="alert">That checklist was not saved.</p> : null}
      <ol className="stack">
        {checklist.items.map((item) => (
          <li key={item.id} className="card">
            <b>{item.done ? "Done" : "Open"}</b> · <Link href={item.href}>{item.label}</Link>
          </li>
        ))}
      </ol>
      {own ? (
        <form action={saveStartChecklistAction} className="card stack" style={{ marginTop: 14 }}>
          <div className="sec-title">Save your checklist</div>
          <label><input type="checkbox" name="w9Ready" value="1" defaultChecked={checklist.items[0]?.done} /> W-9 / tax info is ready. You can also upload the file on Payouts.</label>
          <label>Payout method<input name="payoutMethod" defaultValue={checklist.payoutMethod ?? ""} placeholder="PayPal, ACH, or another method" /></label>
          <label><input type="checkbox" name="handlesReady" value="1" defaultChecked={checklist.items[2]?.done} /> Social handles and media kit stats are filled in.</label>
          <p className="note">Read <Link href="/how">How Momma Mari works</Link> and <Link href="/our-standard">kids in content</Link> before you acknowledge the guidelines.</p>
          <label><input type="checkbox" name="guidelinesAcked" value="1" defaultChecked={checklist.guidelinesAcked} /> I acknowledge the brand-safety and content guidelines.</label>
          <label><input type="checkbox" name="walkthroughDone" value="1" defaultChecked={checklist.walkthroughDone} /> I finished the portal walkthrough.</label>
          <label><input type="checkbox" name="readyForDeals" value="1" defaultChecked={checklist.readyForDeals} /> I am ready for brand deals.</label>
          <button className="btn" type="submit">Save onboarding</button>
        </form>
      ) : (
        <p className="note">Read-only. This creator&apos;s payout method is {checklist.payoutMethod || "not set yet"}.</p>
      )}
    </PortalFrame>
  );
}
