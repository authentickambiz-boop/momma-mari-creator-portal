import { NextResponse } from "next/server";
import { getDb } from "@/db/getDb";
import { authorizeHomelabReviewer, homelabDenied } from "@/lib/homelab-auth";
import { requireHomelabEntitlement } from "@/lib/homelab-entitlements";
import { decideHomelabReview } from "@/lib/homelab-reviews";
import { readBody } from "@/lib/http";
import { homelabReviews } from "@/db/schema";
import { eq } from "drizzle-orm";

export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await authorizeHomelabReviewer(request);
  const denied = homelabDenied(auth);
  if (denied || !auth.ok) return denied ?? NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  if (auth.kind !== "portal") {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  }
  const { id } = await context.params;
  const body = await readBody(request);
  if (!body) return NextResponse.json({ error: "Expected JSON." }, { status: 400 });
  const db = await getDb();
  const review = (await db.select().from(homelabReviews).where(eq(homelabReviews.id, id)))[0];
  const entitlement = await requireHomelabEntitlement(db, auth.viewer, review?.creatorId ?? auth.viewer.creatorId);
  if (!entitlement.ok) return NextResponse.json(entitlement.body, { status: entitlement.status });
  const result = await decideHomelabReview(db, id, body, auth.viewer, request);
  return NextResponse.json(result.body, { status: result.status });
}
