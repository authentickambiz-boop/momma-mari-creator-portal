import { NextResponse } from "next/server";
import { getDb } from "@/db/getDb";
import { authorizeHomelabPortalOrWorker, creatorScope, homelabDenied } from "@/lib/homelab-auth";
import { requireHomelabEntitlement } from "@/lib/homelab-entitlements";
import { enqueueHomelabJob, listHomelabJobs } from "@/lib/homelab-jobs";
import { readBody } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const auth = await authorizeHomelabPortalOrWorker(request);
  const denied = homelabDenied(auth);
  if (denied || !auth.ok) return denied ?? NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const body = await readBody(request);
  if (!body) return NextResponse.json({ error: "Expected JSON." }, { status: 400 });
  const db = await getDb();
  const scoped = auth.kind === "portal" && auth.viewer.role === "creator" ? auth.viewer.creatorId : null;
  const creatorId = typeof (body as { creatorId?: unknown }).creatorId === "string"
    ? (body as { creatorId: string }).creatorId
    : scoped;
  const entitlement = await requireHomelabEntitlement(db, auth.kind === "portal" ? auth.viewer : null, creatorId);
  if (!entitlement.ok) return NextResponse.json(entitlement.body, { status: entitlement.status });
  const record = body as { list?: unknown; type?: unknown; sourceKey?: unknown; status?: unknown; limit?: unknown };
  if (record.list === true || (record.type == null && record.sourceKey == null && (record.status != null || record.limit != null))) {
    const listed = await listHomelabJobs(db, {
      status: typeof record.status === "string" ? record.status : null,
      type: typeof record.type === "string" ? record.type : null,
      creatorId: creatorScope(auth, typeof creatorId === "string" ? creatorId : null),
      limit: typeof record.limit === "number" ? String(record.limit) : typeof record.limit === "string" ? record.limit : null,
    });
    return NextResponse.json(listed.body, { status: listed.status });
  }
  const result = await enqueueHomelabJob(db, body, scoped);
  return NextResponse.json(result.body, { status: result.status });
}

export async function GET(request: Request) {
  const auth = await authorizeHomelabPortalOrWorker(request);
  const denied = homelabDenied(auth);
  if (denied || !auth.ok) return denied ?? NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const url = new URL(request.url);
  const db = await getDb();
  const requested = url.searchParams.get("creatorId");
  const creatorId = creatorScope(auth, requested);
  const result = await listHomelabJobs(db, {
    status: url.searchParams.get("status"),
    type: url.searchParams.get("type"),
    creatorId,
    limit: url.searchParams.get("limit"),
  });
  return NextResponse.json(result.body, { status: result.status });
}
