import { NextResponse } from "next/server";
import { botGuard } from "@/lib/http";
import { logPortalError } from "@/lib/portal-error";
import { sendDraftUploadWebhookTest } from "@/lib/upload-webhook";

export async function POST(request: Request) {
  const denied = botGuard(request);
  if (denied) return denied;
  try {
    const result = await sendDraftUploadWebhookTest();
    return NextResponse.json(result);
  } catch (error) {
    const ref = logPortalError("bot upload webhook test", error);
    return NextResponse.json({ error: `The webhook test did not finish. Reference ${ref}.` }, { status: 500 });
  }
}
