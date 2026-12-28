import { NextResponse } from "next/server";
import { authorizeHomelabPortalOrWorker, homelabDenied } from "@/lib/homelab-auth";
import { signDownload } from "@/lib/homelab-r2";
import { readBody } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const auth = await authorizeHomelabPortalOrWorker(request);
  const denied = homelabDenied(auth);
  if (denied) return denied;
  const body = await readBody(request);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }
  const record = body as { key?: unknown };
  const result = signDownload({ key: record.key });
  return NextResponse.json(result.body, { status: result.status });
}
