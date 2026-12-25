import { NextResponse } from "next/server";
import { getDb } from "@/db/getDb";
import { currentViewer } from "@/lib/current-user";
import { getDealForViewer } from "@/lib/queries";
import { requestClientIp } from "@/lib/request-ip";
import { signContract } from "@/lib/signing";

export async function POST(request: Request, context: { params: Promise<{ id: string; contractId: string }> }) {
  const viewer = await currentViewer();
  if (!viewer) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  if (viewer.role !== "creator" || !viewer.creatorId) {
    return NextResponse.json({ error: "You can only sign your own contract." }, { status: 403 });
  }
  const { id, contractId } = await context.params;
  const db = await getDb();
  const deal = await getDealForViewer(db, viewer, id);
  if (!deal || deal.creatorId !== viewer.creatorId) {
    return NextResponse.json({ error: "That deal isn't on your list." }, { status: 404 });
  }
  if (!deal.contracts.some((row) => row.id === contractId)) {
    return NextResponse.json({ error: "That contract isn't on your list." }, { status: 404 });
  }
  let body: Record<string, unknown> = {};
  try {
    const parsed = await request.json();
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }
  const result = await signContract(db, {
    contractId,
    actorEmail: viewer.email,
    actorRole: "creator",
    creatorId: viewer.creatorId,
    legalName: typeof body.legalName === "string" ? body.legalName : "",
    signatureKind: typeof body.signatureKind === "string" ? body.signatureKind : "typed",
    signaturePng: typeof body.signaturePng === "string" ? body.signaturePng : null,
    consentEsign: body.consentEsign === true,
    consentRead: body.consentRead === true,
    guardianConfirm: body.guardianConfirm === true,
    ip: requestClientIp(request.headers),
    userAgent: request.headers.get("user-agent") || "unknown",
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({
    signatureId: result.signatureId,
    status: result.status,
    workflowStage: result.workflowStage,
    pendingCountersign: result.pendingCountersign,
  });
}
