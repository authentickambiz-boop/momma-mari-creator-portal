import { NextResponse } from "next/server";
import { getDb } from "@/db/getDb";
import { handleEmailIntakeWebhook } from "@/lib/email-intake";
import { logPortalError } from "@/lib/portal-error";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const db = await getDb();
    const result = await handleEmailIntakeWebhook(db, request);
    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    const ref = logPortalError("email intake webhook", error);
    return NextResponse.json({ error: `The intake message could not be stored. Reference ${ref}.` }, { status: 500 });
  }
}
