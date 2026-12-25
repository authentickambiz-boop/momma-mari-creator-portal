import { NextResponse } from "next/server";
import { getDb } from "@/db/getDb";
import { botGuard } from "@/lib/http";
import { logPortalError } from "@/lib/portal-error";
import { listPortalErrors } from "@/lib/queries";

export async function GET(request: Request) {
  const denied = botGuard(request);
  if (denied) return denied;
  const url = new URL(request.url);
  const ref = url.searchParams.get("ref")?.trim().toLowerCase() || null;
  if (ref && !/^[a-z0-9]{6,16}$/.test(ref)) {
    return NextResponse.json({ error: "ref must be the short reference id." }, { status: 400 });
  }
  try {
    const db = await getDb();
    const errors = await listPortalErrors(db, ref);
    return NextResponse.json({ errors });
  } catch (error) {
    const logged = logPortalError("bot errors", error);
    return NextResponse.json({ error: `Errors could not be listed. Reference ${logged}.` }, { status: 500 });
  }
}
