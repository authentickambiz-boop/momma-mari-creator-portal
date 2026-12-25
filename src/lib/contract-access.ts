import { eq } from "drizzle-orm";
import type { PortalDb } from "@/db";
import { contractFiles, contractSignatures, contracts, signatureFiles } from "@/db/schema";
import { getDealForViewer } from "./queries";
import type { Viewer } from "./types";

export type ContractFilePayload = {
  filename: string;
  mimeType: string;
  bytes: Uint8Array;
  sha256: string | null;
};

function decodeBase64(value: string) {
  return new Uint8Array(Buffer.from(value, "base64"));
}

/** A creator sees only her own deal. Staff see deals they are allowed to open. Missing deals look the same as hidden ones. */
export async function readContractFileForViewer(
  db: PortalDb,
  viewer: Viewer,
  dealId: string,
  contractId: string,
): Promise<{ ok: true; file: ContractFilePayload } | { ok: false; status: number; error: string }> {
  const deal = await getDealForViewer(db, viewer, dealId);
  if (!deal) return { ok: false, status: 404, error: "That deal isn't on your list." };
  const contract = deal.contracts.find((row) => row.id === contractId);
  if (!contract) return { ok: false, status: 404, error: "That contract isn't on your list." };
  const rows = await db.select().from(contractFiles).where(eq(contractFiles.contractId, contractId));
  if (!rows[0]) return { ok: false, status: 404, error: "This file isn't stored on the portal." };
  return {
    ok: true,
    file: {
      filename: contract.filename,
      mimeType: contract.mimeType || "application/pdf",
      bytes: decodeBase64(rows[0].bytesBase64),
      sha256: contract.sha256,
    },
  };
}

export async function readSignedCopyForViewer(
  db: PortalDb,
  viewer: Viewer,
  dealId: string,
  signatureId: string,
): Promise<{ ok: true; filename: string; bytes: Uint8Array } | { ok: false; status: number; error: string }> {
  const deal = await getDealForViewer(db, viewer, dealId);
  if (!deal) return { ok: false, status: 404, error: "That deal isn't on your list." };
  const signature = deal.signatures.find((row) => row.id === signatureId);
  if (!signature || signature.status === "void" || !signature.signedFilename) {
    return { ok: false, status: 404, error: "That signed copy isn't on your list." };
  }
  const rows = await db.select().from(signatureFiles).where(eq(signatureFiles.signatureId, signatureId));
  if (!rows[0]) return { ok: false, status: 404, error: "This signed copy isn't stored on the portal." };
  return { ok: true, filename: signature.signedFilename, bytes: decodeBase64(rows[0].bytesBase64) };
}

export async function loadSignatureRecord(
  db: PortalDb,
  signatureId: string,
) {
  const rows = await db.select().from(contractSignatures).where(eq(contractSignatures.id, signatureId));
  return rows[0] ?? null;
}

export async function loadContractRow(db: PortalDb, contractId: string) {
  const rows = await db.select().from(contracts).where(eq(contracts.id, contractId));
  return rows[0] ?? null;
}
