import { NextResponse } from "next/server";
import { getDb } from "@/db/getDb";
import { botGuard } from "@/lib/http";
import { logPortalError } from "@/lib/portal-error";
import { listDraftsSince } from "@/lib/queries";

export async function GET(request: Request) {
  const denied = botGuard(request);
  if (denied) return denied;
  const url = new URL(request.url);
  const since = url.searchParams.get("since");
  if (since && Number.isNaN(Date.parse(since))) {
    return NextResponse.json({ error: "since must be an ISO timestamp." }, { status: 400 });
  }
  const includeSeed = url.searchParams.get("includeSeed") === "true";
  const includeUploading = url.searchParams.get("includeUploading") === "true";
  try {
    const db = await getDb();
    const drafts = await listDraftsSince(db, since, includeSeed, includeUploading);
    return NextResponse.json({ drafts });
  } catch (error) {
    const ref = logPortalError("bot drafts", error);
    return NextResponse.json({ error: `Drafts could not be listed. Reference ${ref}.` }, { status: 500 });
  }
}
