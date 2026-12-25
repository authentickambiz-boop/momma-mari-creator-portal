import { NextResponse } from "next/server";
import { getDb } from "@/db/getDb";
import { readSignedCopyForViewer } from "@/lib/contract-access";
import { currentViewer } from "@/lib/current-user";

export async function GET(_request: Request, context: { params: Promise<{ id: string; signatureId: string }> }) {
  const viewer = await currentViewer();
  if (!viewer) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const { id, signatureId } = await context.params;
  const db = await getDb();
  const loaded = await readSignedCopyForViewer(db, viewer, id, signatureId);
  if (!loaded.ok) return NextResponse.json({ error: loaded.error }, { status: loaded.status });
  const filename = loaded.filename.replace(/["\r\n]/g, "");
  return new NextResponse(Buffer.from(loaded.bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(loaded.bytes.byteLength),
      "Content-Disposition": `inline; filename="${filename}"`,
      "Accept-Ranges": "bytes",
    },
  });
}
