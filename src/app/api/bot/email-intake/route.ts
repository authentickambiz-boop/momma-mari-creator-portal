import { NextResponse } from "next/server";
import { getDb } from "@/db/getDb";
import { listEmailIntakeSince } from "@/lib/email-intake";
import { parseSince } from "@/lib/gmail-push";
import { botGuard } from "@/lib/http";
import { logPortalError } from "@/lib/portal-error";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const denied = botGuard(request);
  if (denied) return denied;
  const parsed = parseSince(new URL(request.url).searchParams.get("since"));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const db = await getDb();
    const messages = await listEmailIntakeSince(db, parsed.since);
    return NextResponse.json({ messages });
  } catch (error) {
    const ref = logPortalError("bot email intake", error);
    return NextResponse.json({ error: `Intake messages could not be listed. Reference ${ref}.` }, { status: 500 });
  }
}
