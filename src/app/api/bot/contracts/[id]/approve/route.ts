import { NextResponse } from "next/server";
import { getDb } from "@/db/getDb";
import { approveContractAsBot } from "@/lib/contracts";
import { botGuard, readBody } from "@/lib/http";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const denied = botGuard(request);
  if (denied) return denied;
  const { id } = await context.params;
  const body = await readBody(request);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }
  const record = body as Record<string, unknown>;
  const db = await getDb();
  const result = await approveContractAsBot(db, {
    contractId: id,
    approvedBy: typeof record.approvedBy === "string" ? record.approvedBy : "",
    note: typeof record.note === "string" ? record.note : "",
    signingFormat: typeof record.signingFormat === "string" && record.signingFormat.trim() ? record.signingFormat.trim() : undefined,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({
    id: result.id,
    status: result.status,
    workflowStage: result.workflowStage,
    signable: result.signable,
  });
}
