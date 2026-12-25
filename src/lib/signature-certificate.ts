import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import type { PortalDb } from "@/db";
import { getDealForViewer } from "./queries";
import { loadContractRow, loadSignatureRecord } from "./contract-access";
import type { Viewer } from "./types";

export type SignatureCertificate = {
  dealId: string;
  brand: string;
  creatorId: string;
  contractId: string;
  version: number;
  filename: string;
  documentSha256: string;
  signerName: string;
  signerEmail: string;
  signedAt: string;
  ip: string;
  userAgent: string;
  signatureKind: string;
  signaturePng: string | null;
  status: string;
};

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function safePdf(value: string) {
  return value.replace(/[^\x20-\x7E]/g, "").slice(0, 110) || "-";
}

export async function loadSignatureCertificate(
  db: PortalDb,
  viewer: Viewer,
  dealId: string,
  signatureId: string,
): Promise<{ ok: true; certificate: SignatureCertificate } | { ok: false; status: number; error: string }> {
  const deal = await getDealForViewer(db, viewer, dealId);
  if (!deal) return { ok: false, status: 404, error: "That deal isn't on your list." };
  if (viewer.role === "creator" && viewer.creatorId !== deal.creatorId) {
    return { ok: false, status: 403, error: "You can only open your own signed record." };
  }
  const row = await loadSignatureRecord(db, signatureId);
  if (!row || row.dealId !== deal.id || row.status === "void" || row.status === "requested") {
    return { ok: false, status: 404, error: "That signed record isn't on your list." };
  }
  const contract = await loadContractRow(db, row.contractId);
  return {
    ok: true,
    certificate: {
      dealId: deal.id,
      brand: deal.brand,
      creatorId: deal.creatorId,
      contractId: row.contractId,
      version: row.version,
      filename: row.contractFilename ?? contract?.filename ?? "contract.pdf",
      documentSha256: row.documentSha256 ?? contract?.sha256 ?? "",
      signerName: row.signerName ?? "",
      signerEmail: row.signerEmail ?? "",
      signedAt: row.signedAt ?? "",
      ip: row.ip ?? "",
      userAgent: row.userAgent ?? "",
      signatureKind: row.signatureKind ?? "typed",
      signaturePng: row.signaturePng,
      status: row.status,
    },
  };
}

export function certificateHtml(certificate: SignatureCertificate) {
  const signature = certificate.signaturePng
    ? `<img alt="Drawn signature" src="${escapeHtml(certificate.signaturePng)}" style="max-width:280px;height:auto;border:1px solid #ddd;border-radius:8px;background:#fff" />`
    : `<p style="font-family:Georgia,serif;font-style:italic;font-size:28px;margin:8px 0">${escapeHtml(certificate.signerName)}</p>`;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>E-signature certificate · ${escapeHtml(certificate.brand)}</title>
  <style>
    body { font-family: Georgia, serif; color: #1c1917; margin: 24px; line-height: 1.45; }
    h1 { font-size: 28px; margin: 0 0 8px; }
    dl { display: grid; grid-template-columns: 160px 1fr; gap: 8px 16px; }
    dt { font-weight: 700; }
    dd { margin: 0; word-break: break-word; }
    .note { color: #57534e; }
    @media print { body { margin: 0; } }
    @media (max-width: 640px) { dl { grid-template-columns: 1fr; } }
  </style>
</head>
<body>
  <h1>E-signature certificate</h1>
  <p class="note">This record shows who signed the contract on the Momma Mari Creator Portal.</p>
  <dl>
    <dt>Deal</dt><dd>${escapeHtml(certificate.brand)}</dd>
    <dt>Contract</dt><dd>v${certificate.version} · ${escapeHtml(certificate.filename)}</dd>
    <dt>SHA-256</dt><dd>${escapeHtml(certificate.documentSha256)}</dd>
    <dt>Signer</dt><dd>${escapeHtml(certificate.signerName)}</dd>
    <dt>Email</dt><dd>${escapeHtml(certificate.signerEmail)}</dd>
    <dt>Signed at</dt><dd>${escapeHtml(certificate.signedAt)} UTC</dd>
    <dt>IP address</dt><dd>${escapeHtml(certificate.ip)}</dd>
    <dt>Browser</dt><dd>${escapeHtml(certificate.userAgent)}</dd>
    <dt>Signature</dt><dd>${certificate.signatureKind === "drawn" ? "Drawn" : "Typed"}</dd>
    <dt>Status</dt><dd>${escapeHtml(certificate.status)}</dd>
  </dl>
  <h2>Signature</h2>
  ${signature}
</body>
</html>`;
}

export async function certificatePdf(certificate: SignatureCertificate) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const italic = await doc.embedFont(StandardFonts.TimesRomanItalic);
  const lines = [
    "E-signature certificate",
    "",
    `Deal: ${certificate.brand}`,
    `Contract: v${certificate.version} ${certificate.filename}`,
    "SHA-256 of the document that was signed:",
    certificate.documentSha256,
    `Signer: ${certificate.signerName}`,
    `Email: ${certificate.signerEmail}`,
    `Signed at: ${certificate.signedAt} UTC`,
    `IP address: ${certificate.ip}`,
    `Browser: ${certificate.userAgent}`,
    `Signature mode: ${certificate.signatureKind === "drawn" ? "drawn" : "typed"}`,
    `Status: ${certificate.status}`,
  ];
  let y = 740;
  page.drawText("Momma Mari Creator Portal", { x: 48, y, size: 11, font, color: rgb(0.35, 0.28, 0.22) });
  y -= 28;
  for (const line of lines) {
    const size = line === "E-signature certificate" ? 18 : 11;
    page.drawText(safePdf(line), { x: 48, y, size, font: line === "E-signature certificate" ? italic : font, color: rgb(0.1, 0.1, 0.1) });
    y -= line === "E-signature certificate" ? 26 : 16;
  }
  if (certificate.signaturePng?.startsWith("data:image/png;base64,")) {
    try {
      const png = Uint8Array.from(Buffer.from(certificate.signaturePng.slice("data:image/png;base64,".length), "base64"));
      const image = await doc.embedPng(png);
      page.drawImage(image, { x: 48, y: Math.max(48, y - 70), width: 180, height: 60 });
    } catch {
      page.drawText(safePdf(certificate.signerName), { x: 48, y: Math.max(48, y - 24), size: 18, font: italic });
    }
  } else {
    page.drawText(safePdf(certificate.signerName), { x: 48, y: Math.max(48, y - 24), size: 18, font: italic });
  }
  return new Uint8Array(await doc.save());
}
