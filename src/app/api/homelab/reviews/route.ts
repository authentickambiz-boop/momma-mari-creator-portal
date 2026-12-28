import { NextResponse } from "next/server";
import { getDb } from "@/db/getDb";
import { authorizeHomelabReviewer, creatorScope, homelabDenied } from "@/lib/homelab-auth";
import { homelabEntitlementFor } from "@/lib/homelab-entitlements";
import { listHomelabReviews } from "@/lib/homelab-reviews";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await authorizeHomelabReviewer(request);
  const denied = homelabDenied(auth);
  if (denied || !auth.ok) return denied ?? NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const url = new URL(request.url);
  const db = await getDb();
  const creatorId = creatorScope(auth, url.searchParams.get("creatorId"));
  const result = await listHomelabReviews(db, creatorId);
  const entitlement = await homelabEntitlementFor(
    db,
    auth.kind === "portal" ? auth.viewer : null,
    creatorId,
  );
  return NextResponse.json({ ...result.body, entitlement }, { status: result.status });
}
