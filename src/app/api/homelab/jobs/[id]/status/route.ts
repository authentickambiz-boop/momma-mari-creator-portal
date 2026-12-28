import { NextResponse } from "next/server";
import { getDb } from "@/db/getDb";
import { authorizeHomelabWorker, homelabDenied } from "@/lib/homelab-auth";
import { updateHomelabJobStatus } from "@/lib/homelab-jobs";
import { readBody } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const denied = homelabDenied(authorizeHomelabWorker(request.headers.get("authorization")));
  if (denied) return denied;
  const { id } = await context.params;
  const body = await readBody(request);
  if (!body) return NextResponse.json({ error: "Expected JSON." }, { status: 400 });
  const db = await getDb();
  const result = await updateHomelabJobStatus(db, id, body);
  return NextResponse.json(result.body, { status: result.status });
}
