import { NextResponse } from "next/server";
import { getDb } from "@/db/getDb";
import { readContractFileForViewer } from "@/lib/contract-access";
import { currentViewer } from "@/lib/current-user";

export async function GET(request: Request, context: { params: Promise<{ id: string; contractId: string }> }) {
  const viewer = await currentViewer();
  if (!viewer) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const { id, contractId } = await context.params;
  const db = await getDb();
  const loaded = await readContractFileForViewer(db, viewer, id, contractId);
  if (!loaded.ok) return NextResponse.json({ error: loaded.error }, { status: loaded.status });
  const filename = loaded.file.filename.replace(/["\r\n]/g, "");
  const download = new URL(request.url).searchParams.get("download") === "1";
  return new NextResponse(Buffer.from(loaded.file.bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(loaded.file.bytes.byteLength),
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${filename}"`,
      "Accept-Ranges": "bytes",
    },
  });
}
