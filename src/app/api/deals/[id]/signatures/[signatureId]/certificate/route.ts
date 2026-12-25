import { NextResponse } from "next/server";
import { getDb } from "@/db/getDb";
import { currentViewer } from "@/lib/current-user";
import { certificateHtml, certificatePdf, loadSignatureCertificate } from "@/lib/signature-certificate";

export async function GET(request: Request, context: { params: Promise<{ id: string; signatureId: string }> }) {
  const viewer = await currentViewer();
  if (!viewer) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const { id, signatureId } = await context.params;
  const db = await getDb();
  const loaded = await loadSignatureCertificate(db, viewer, id, signatureId);
  if (!loaded.ok) return NextResponse.json({ error: loaded.error }, { status: loaded.status });
  const format = new URL(request.url).searchParams.get("format");
  const filename = `esign-certificate-${loaded.certificate.brand.replace(/[^A-Za-z0-9._-]+/g, "-")}.pdf`;
  if (format === "pdf") {
    const bytes = await certificatePdf(loaded.certificate);
    return new NextResponse(Buffer.from(bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Length": String(bytes.byteLength),
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  }
  return new NextResponse(certificateHtml(loaded.certificate), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Disposition": "inline",
    },
  });
}
