import { and, asc, eq, gt, inArray } from "drizzle-orm";
import type { PortalDb } from "@/db";
import { contractChecks, contractFiles, contractSignatures, contracts, creatorNotifications, creators, dealStageEvents, deals } from "@/db/schema";
import { createApprovalEmail } from "./approvals";
import {
  APPROVE_FORBIDDEN,
  CONTRACT_CHECKS,
  MAX_CONTRACT_BYTES,
  NEEDS_REVIEW_ERROR,
  PAST_CONTRACT_ERROR,
  STORED_CONTRACT_BYTES,
  acceptedContractFile,
  contractCheckLabel,
  contractStageOpen,
  isContractCheckStatus,
  isPdfBytes,
  isSigningFormat,
  signingFormatFor,
  type ContractCheckStatus,
  type SigningFormat,
} from "./contract-shared";
import { firstEmail } from "./creator-interest";
import { setDealStage } from "./deal-stage";
import { assertStaffAccess, assignedManagersByCreator, staffHistoryRole } from "./managers";
import { contractDriveAbortError, contractDriveKeptCode, contractErrorCode } from "./contract-notes";
import { logContractUpload } from "./contract-upload-log";
import { classifyDriveError, driveConfigured, driveFailureIsTransient, prepareContractsFolder, uploadDriveFile } from "./drive";
import { nowIso } from "./format";

type Result<T> = { ok: true } & T | { ok: false; status: number; error: string };

export const PDF_OVER_1_MB = "That PDF is over 1 MB.";
export const PDF_NOT_REAL = "That file isn't a PDF. Send a real PDF.";
export const PDF_BASE64 = "fileBase64 must be a base64 PDF.";
const OWNER_OK = "owner-ok";

export function decodeContractPdfBase64(value: unknown): Result<{ bytes: Uint8Array }> {
  if (typeof value !== "string") return { ok: false, status: 400, error: PDF_BASE64 };
  let raw = value.trim().replace(/\s+/g, "");
  if (/^data:/i.test(raw)) {
    const comma = raw.indexOf(",");
    raw = comma >= 0 ? raw.slice(comma + 1) : "";
  }
  if (!raw || raw.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) {
    return { ok: false, status: 400, error: PDF_BASE64 };
  }
  const maxEncoded = 4 * Math.ceil(STORED_CONTRACT_BYTES / 3);
  if (raw.length > maxEncoded) return { ok: false, status: 400, error: PDF_OVER_1_MB };
  const bytes = new Uint8Array(Buffer.from(raw, "base64"));
  if (bytes.byteLength === 0) return { ok: false, status: 400, error: PDF_BASE64 };
  if (bytes.byteLength > STORED_CONTRACT_BYTES) return { ok: false, status: 400, error: PDF_OVER_1_MB };
  if (!isPdfBytes(bytes)) return { ok: false, status: 400, error: PDF_NOT_REAL };
  return { ok: true, bytes };
}

export type ContractListRow = {
  id: string;
  dealId: string;
  brand: string;
  creatorId: string;
  creatorName: string;
  manager: { id: string; name: string; email: string } | null;
  version: number;
  filename: string;
  mimeType: string;
  sha256: string | null;
  driveFileId: string | null;
  driveFileUrl: string | null;
  signingFormat: string;
  countersign: boolean;
  status: string;
  uploadedBy: string;
  createdAt: string;
  workflowStage: string | null;
  checklist: Array<{ item: string; status: string; note: string | null }>;
};

function clean(value: string | null | undefined) {
  const trimmed = value?.trim() ?? "";
  return trimmed ? trimmed : null;
}

function basename(filename: string) {
  const base = filename.split(/[/\\]/).pop()?.trim() ?? "";
  return base.slice(0, 180);
}

async function sha256Hex(bytes: Uint8Array) {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function loadDeal(db: PortalDb, dealId: string) {
  const rows = await db.select().from(deals).where(eq(deals.id, dealId));
  return rows[0] ?? null;
}

async function loadContract(db: PortalDb, contractId: string) {
  const rows = await db.select().from(contracts).where(eq(contracts.id, contractId));
  return rows[0] ?? null;
}

function blocked(stage: string | null) {
  if (contractStageOpen(stage)) return null;
  return { ok: false as const, status: 409, error: PAST_CONTRACT_ERROR };
}

function refuseContract(dealId: string, step: string, status: number, error: string) {
  logContractUpload({ route: "saveContract", dealId, step, code: contractErrorCode(error), error });
  return { ok: false as const, status, error };
}

/** Portal row cap. A larger file exists only in Drive, so a Drive failure must not leave an empty contract. */
const PORTAL_CONTRACT_FILE_BYTES = 1_000_000;

async function copyContractOntoDrive(
  db: PortalDb,
  deal: { id: string; brand: string; driveFolderId: string | null; creatorId: string },
  creatorFolderId: string | null,
  version: number,
  filename: string,
  mimeType: string,
  bytes: Uint8Array,
) {
  let folderId: string | null = null;
  let last = classifyDriveError(new Error("Drive did not store the contract."));
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      if (!folderId) {
        folderId = await prepareContractsFolder(db, {
          id: deal.id,
          brand: deal.brand,
          driveFolderId: deal.driveFolderId,
          creatorFolderId,
        });
      }
      const uploaded = await uploadDriveFile({
        folderId,
        filename: `v${version} ${filename}`,
        mimeType,
        bytes,
      });
      if (attempt > 1) {
        logContractUpload({
          route: "saveContract",
          dealId: deal.id,
          step: "drive-retry",
          code: "recovered",
          error: "Drive copy succeeded after a retry.",
        });
      }
      return { ok: true as const, driveFolderId: folderId, driveFileId: uploaded.fileId, driveFileUrl: uploaded.fileUrl };
    } catch (error) {
      last = classifyDriveError(error);
      logContractUpload({
        route: "saveContract",
        dealId: deal.id,
        step: attempt === 1 ? "drive-copy" : "drive-retry",
        code: last.code,
        google: last.google,
        status: last.status,
        error,
      });
      if (attempt === 1 && driveFailureIsTransient(last.code)) continue;
      return { ok: false as const, failure: last };
    }
  }
  return { ok: false as const, failure: last };
}

async function nextVersion(db: PortalDb, dealId: string) {
  const rows = await db.select({ version: contracts.version }).from(contracts).where(eq(contracts.dealId, dealId));
  return rows.reduce((max, row) => Math.max(max, row.version), 0) + 1;
}

export async function saveContract(
  db: PortalDb,
  input: {
    dealId: string;
    filename: string;
    mimeType: string;
    bytes?: Uint8Array | null;
    sha256?: string | null;
    driveFileId?: string | null;
    driveFileUrl?: string | null;
    docusign?: boolean;
    countersign?: boolean;
    actorEmail: string;
    actorRole: string;
  },
): Promise<Result<{ id: string; version: number; signingFormat: SigningFormat; sha256: string | null; workflowStage: string | null; driveNotice: string | null }>> {
  if (input.actorRole !== "admin" && input.actorRole !== "bot" && input.actorRole !== "manager") {
    return refuseContract(input.dealId, "role", 403, "You can't upload a contract.");
  }
  const deal = await loadDeal(db, input.dealId);
  if (!deal) return refuseContract(input.dealId, "deal", 404, "Deal not found.");
  if (input.actorRole === "manager") {
    const allowed = await assertStaffAccess(db, {
      actorEmail: input.actorEmail,
      actorRole: "manager",
      creatorId: deal.creatorId,
      permission: "contract",
    });
    if (!allowed.ok) return refuseContract(deal.id, "access", allowed.status, allowed.error);
  }
  let closed = blocked(deal.workflowStage);
  if (closed && deal.workflowStage === "signed_by_creator") {
    const waiting = await db
      .select({ id: contractSignatures.id })
      .from(contractSignatures)
      .where(and(eq(contractSignatures.dealId, deal.id), eq(contractSignatures.status, "pending_countersign")));
    if (waiting.length > 0) closed = null;
  }
  if (closed) return refuseContract(deal.id, "closed", closed.status, closed.error);

  const filename = basename(input.filename);
  const mimeType = input.mimeType?.trim() || "application/octet-stream";
  if (!filename || !acceptedContractFile(filename, mimeType)) {
    return { ok: false, status: 400, error: "Upload a PDF or DOCX." };
  }
  const bytes = input.bytes ?? null;
  if (bytes && bytes.byteLength > MAX_CONTRACT_BYTES) {
    return { ok: false, status: 400, error: "That file is over 20 MB." };
  }
  if (input.actorRole === "bot" && bytes && bytes.byteLength > STORED_CONTRACT_BYTES) {
    return { ok: false, status: 400, error: PDF_OVER_1_MB };
  }
  if (input.actorRole === "bot" && bytes && bytes.byteLength > 0 && !isPdfBytes(bytes)) {
    return { ok: false, status: 400, error: PDF_NOT_REAL };
  }
  if (input.actorRole !== "bot" && (!bytes || bytes.byteLength === 0)) {
    return { ok: false, status: 400, error: "Upload a PDF or DOCX." };
  }

  const signingFormat = signingFormatFor({ filename, mimeType, docusign: input.docusign });
  const sha256 = bytes && bytes.byteLength > 0 ? await sha256Hex(bytes) : clean(input.sha256);
  const version = await nextVersion(db, deal.id);
  let driveFileId = clean(input.driveFileId);
  let driveFileUrl = clean(input.driveFileUrl);
  let driveFolderId: string | null = null;
  let driveNotice: string | null = null;
  const portalCopy = Boolean(bytes && bytes.byteLength > 0 && bytes.byteLength <= PORTAL_CONTRACT_FILE_BYTES);
  const shouldCopy = !driveFileId && Boolean(bytes && bytes.byteLength > 0) && driveConfigured();
  const creatorRows = shouldCopy ? await db.select().from(creators).where(eq(creators.id, deal.creatorId)) : [];
  const creatorFolderId = creatorRows[0]?.driveFolderId ?? null;

  // Files over 1 MB are not stored on the portal. Drive has to succeed before the row is written.
  if (shouldCopy && !portalCopy && bytes) {
    const copied = await copyContractOntoDrive(db, deal, creatorFolderId, version, filename, mimeType, bytes);
    if (!copied.ok) {
      logContractUpload({
        route: "saveContract",
        dealId: deal.id,
        step: "drive-abort",
        code: copied.failure.code,
        google: copied.failure.google,
        status: copied.failure.status,
        error: copied.failure.message,
      });
      return { ok: false, status: 502, error: contractDriveAbortError(copied.failure.code) };
    }
    driveFolderId = copied.driveFolderId;
    driveFileId = copied.driveFileId;
    driveFileUrl = copied.driveFileUrl;
  }

  const timestamp = nowIso();
  const id = crypto.randomUUID();
  const source = input.actorRole === "bot" ? "bot" : input.docusign ? "docusign" : "upload";
  await db.insert(contracts).values({
    id,
    dealId: deal.id,
    version,
    filename,
    mimeType,
    sizeBytes: bytes ? bytes.byteLength : null,
    sha256,
    driveFileId,
    driveFileUrl,
    driveFolderId,
    source,
    signingFormat,
    countersign: Boolean(input.countersign),
    status: "received",
    uploadedBy: input.actorEmail,
    approvalId: null,
    createdAt: timestamp,
  });
  await db.insert(contractChecks).values(
    CONTRACT_CHECKS.map((item) => ({
      id: crypto.randomUUID(),
      contractId: id,
      item: item.id,
      status: "unchecked",
      note: null,
      createdAt: timestamp,
    })),
  );
  if (bytes && bytes.byteLength > 0 && bytes.byteLength <= STORED_CONTRACT_BYTES) {
    await db.insert(contractFiles).values({ contractId: id, bytesBase64: Buffer.from(bytes).toString("base64") });
  }
  await db
    .update(contractSignatures)
    .set({ status: "void", voidedAt: timestamp })
    .where(and(eq(contractSignatures.dealId, deal.id), inArray(contractSignatures.status, ["requested", "pending_countersign"])));

  if (shouldCopy && portalCopy && bytes) {
    const copied = await copyContractOntoDrive(db, deal, creatorFolderId, version, filename, mimeType, bytes);
    if (copied.ok) {
      driveFolderId = copied.driveFolderId;
      driveFileId = copied.driveFileId;
      driveFileUrl = copied.driveFileUrl;
      await db.update(contracts).set({ driveFileId, driveFileUrl, driveFolderId }).where(eq(contracts.id, id));
    } else {
      driveNotice = contractDriveKeptCode(copied.failure.code);
      logContractUpload({
        route: "saveContract",
        dealId: deal.id,
        step: "drive-keep",
        code: driveNotice,
        google: copied.failure.google,
        status: copied.failure.status,
        error: copied.failure.message,
      });
    }
  }

  const toStage = version === 1 ? "contract_received" : "revised_contract";
  const moved = await setDealStage(db, {
    dealId: deal.id,
    toStage,
    actorEmail: input.actorEmail,
    actorRole: staffHistoryRole(input.actorRole),
    note: `Contract v${version} uploaded.`,
  });
  if (!moved.ok) {
    logContractUpload({
      route: "saveContract",
      dealId: deal.id,
      step: "stage",
      code: "stage",
      error: moved.error,
    });
    return {
      ok: false,
      status: moved.status,
      error: "The contract file is saved, but the deal stage did not move. Refresh this page before you upload it again.",
    };
  }
  return { ok: true, id, version, signingFormat, sha256, workflowStage: moved.workflowStage, driveNotice };
}

export async function saveChecklist(
  db: PortalDb,
  input: {
    contractId: string;
    checks: Array<{ item: string; status: string; note?: string | null }>;
    countersign?: boolean;
    actorEmail: string;
    actorRole: string;
    moveStage?: boolean;
  },
): Promise<Result<{ workflowStage: string | null }>> {
  if (input.actorRole !== "admin" && input.actorRole !== "manager") {
    return { ok: false, status: 403, error: "Only an admin can review a contract." };
  }
  const contract = await loadContract(db, input.contractId);
  if (!contract) return { ok: false, status: 404, error: "Contract not found." };
  const deal = await loadDeal(db, contract.dealId);
  if (!deal) return { ok: false, status: 404, error: "Deal not found." };
  if (input.actorRole === "manager") {
    const allowed = await assertStaffAccess(db, {
      actorEmail: input.actorEmail,
      actorRole: "manager",
      creatorId: deal.creatorId,
      permission: "contract",
    });
    if (!allowed.ok) return allowed;
  }
  const closed = blocked(deal.workflowStage);
  if (closed) return closed;
  for (const check of input.checks) {
    if (!isContractCheckStatus(check.status)) {
      return { ok: false, status: 400, error: "Each checklist item is ok, an issue, or not checked." };
    }
  }

  for (const check of input.checks) {
    const note = clean(check.note);
    await db
      .update(contractChecks)
      .set({ status: check.status, note })
      .where(and(eq(contractChecks.contractId, contract.id), eq(contractChecks.item, check.item)));
  }
  const patch: Partial<typeof contracts.$inferInsert> = {};
  if (typeof input.countersign === "boolean") patch.countersign = input.countersign;
  if (contract.status === "received") patch.status = "in_review";
  if (Object.keys(patch).length > 0) {
    await db.update(contracts).set(patch).where(eq(contracts.id, contract.id));
  }

  const moveStage = input.moveStage !== false;
  if (moveStage && (deal.workflowStage === "contract_received" || deal.workflowStage === "revised_contract")) {
    const moved = await setDealStage(db, {
      dealId: deal.id,
      toStage: "contract_review",
      actorEmail: input.actorEmail,
      actorRole: staffHistoryRole(input.actorRole),
      note: "Checklist updated.",
    });
    if (!moved.ok) return { ok: false, status: moved.status, error: moved.error };
    return { ok: true, workflowStage: moved.workflowStage };
  }
  return { ok: true, workflowStage: deal.workflowStage };
}

function revisionBody(input: {
  creatorName: string;
  brand: string;
  issues: Array<{ label: string; note: string | null }>;
  changes: string | null;
}) {
  const lines = input.issues.map((issue) => (issue.note ? `- ${issue.label}: ${issue.note}` : `- ${issue.label}`));
  if (input.changes) lines.push(`- ${input.changes}`);
  return [
    "Hi,",
    "",
    `We reviewed the contract for ${input.creatorName} and ${input.brand}. Please update these points:`,
    "",
    ...lines,
    "",
    "Thanks,",
    "Kamron",
    "Momma Mari",
  ].join("\n");
}

export async function requestContractRevisions(
  db: PortalDb,
  input: {
    contractId: string;
    changes?: string | null;
    brandEmail?: string | null;
    actorEmail: string;
    actorRole: string;
  },
): Promise<Result<{ approvalId: string; workflowStage: string | null }>> {
  if (input.actorRole !== "admin" && input.actorRole !== "manager") {
    return { ok: false, status: 403, error: "Only an admin can request contract changes." };
  }
  const contract = await loadContract(db, input.contractId);
  if (!contract) return { ok: false, status: 404, error: "Contract not found." };
  const deal = await loadDeal(db, contract.dealId);
  if (!deal) return { ok: false, status: 404, error: "Deal not found." };
  if (input.actorRole === "manager") {
    const allowed = await assertStaffAccess(db, {
      actorEmail: input.actorEmail,
      actorRole: "manager",
      creatorId: deal.creatorId,
      permission: "contract",
    });
    if (!allowed.ok) return allowed;
  }
  const closed = blocked(deal.workflowStage);
  if (closed) return closed;

  const saved = await db.select().from(contractChecks).where(eq(contractChecks.contractId, contract.id));
  const issues = saved
    .filter((row) => row.status === "issue")
    .map((row) => ({ label: contractCheckLabel(row.item), note: clean(row.note) }));
  const changes = clean(input.changes);
  if (issues.length === 0 && !changes) {
    return { ok: false, status: 400, error: "Mark at least one checklist item as an issue, or write the changes to request." };
  }
  const brandEmail = firstEmail(input.brandEmail) ?? firstEmail(deal.contact);
  if (!brandEmail) return { ok: false, status: 400, error: "Add the brand email before asking for changes." };

  const creatorRows = await db.select().from(creators).where(eq(creators.id, deal.creatorId));
  const creatorName = creatorRows[0]?.name ?? "the creator";
  const drafted = await createApprovalEmail(
    db,
    {
      dealId: deal.id,
      gate: "revision",
      to: brandEmail,
      subject: `A few changes on the ${deal.brand} contract`,
      body: revisionBody({ creatorName, brand: deal.brand, issues, changes }),
    },
    { email: input.actorEmail, role: input.actorRole },
  );
  if (!drafted.ok) return { ok: false, status: drafted.status, error: drafted.error };

  await db.update(contracts).set({ status: "revisions_requested", approvalId: drafted.id }).where(eq(contracts.id, contract.id));
  if (!deal.contact) {
    await db.update(deals).set({ contact: brandEmail, updatedAt: nowIso() }).where(eq(deals.id, deal.id));
  }
  const moved = await setDealStage(db, {
    dealId: deal.id,
    toStage: "revisions_requested",
    actorEmail: input.actorEmail,
    actorRole: staffHistoryRole(input.actorRole),
    note: "Asked the brand for contract changes.",
  });
  if (!moved.ok) return { ok: false, status: moved.status, error: moved.error };
  return { ok: true, approvalId: drafted.id, workflowStage: moved.workflowStage };
}

export async function setSigningFormat(
  db: PortalDb,
  input: { contractId: string; signingFormat: string; actorRole: string; actorEmail?: string },
): Promise<Result<{ signingFormat: SigningFormat }>> {
  if (input.actorRole !== "admin" && input.actorRole !== "manager") {
    return { ok: false, status: 403, error: APPROVE_FORBIDDEN };
  }
  if (!isSigningFormat(input.signingFormat)) {
    return { ok: false, status: 400, error: "Signing format must be pdf, docusign, or needs_review." };
  }
  const contract = await loadContract(db, input.contractId);
  if (!contract) return { ok: false, status: 404, error: "Contract not found." };
  const deal = await loadDeal(db, contract.dealId);
  if (!deal) return { ok: false, status: 404, error: "Deal not found." };
  if (input.actorRole === "manager") {
    const allowed = await assertStaffAccess(db, {
      actorEmail: input.actorEmail ?? "",
      actorRole: "manager",
      creatorId: deal.creatorId,
      permission: "contract",
    });
    if (!allowed.ok) return allowed;
  }
  const closed = blocked(deal.workflowStage);
  if (closed) return closed;
  await db.update(contracts).set({ signingFormat: input.signingFormat }).where(eq(contracts.id, contract.id));
  return { ok: true, signingFormat: input.signingFormat };
}

async function storedPdf(db: PortalDb, contractId: string) {
  const rows = await db.select().from(contractFiles).where(eq(contractFiles.contractId, contractId));
  if (!rows[0]) return null;
  return new Uint8Array(Buffer.from(rows[0].bytesBase64, "base64"));
}

async function markContractApproved(
  db: PortalDb,
  input: {
    contract: NonNullable<Awaited<ReturnType<typeof loadContract>>>;
    deal: NonNullable<Awaited<ReturnType<typeof loadDeal>>>;
    actorEmail: string;
    actorRole: string;
    note: string;
    signingFormat: string;
    auditIfUnchanged?: boolean;
  },
): Promise<Result<{ workflowStage: string | null; signable: boolean; changed: boolean }>> {
  await db.update(contracts).set({ status: "approved" }).where(eq(contracts.id, input.contract.id));
  const moved = await setDealStage(db, {
    dealId: input.deal.id,
    toStage: "approved_by_agency",
    actorEmail: input.actorEmail,
    actorRole: staffHistoryRole(input.actorRole),
    note: input.note,
  });
  if (!moved.ok) return { ok: false, status: moved.status, error: moved.error };
  if (!moved.changed && input.auditIfUnchanged) {
    await db.insert(dealStageEvents).values({
      id: crypto.randomUUID(),
      dealId: input.deal.id,
      fromStage: input.deal.workflowStage,
      toStage: "approved_by_agency",
      actorEmail: input.actorEmail,
      actorRole: staffHistoryRole(input.actorRole),
      note: input.note,
      createdAt: nowIso(),
    });
  }
  await db.insert(creatorNotifications).values({
    id: crypto.randomUUID(),
    creatorId: input.deal.creatorId,
    dealId: input.deal.id,
    kind: "contract_approved",
    message: `Your contract for ${input.deal.brand} is approved. It's ready for you to sign.`,
    createdAt: nowIso(),
    readAt: null,
  });
  const signable = input.signingFormat === "pdf" || input.signingFormat === "docusign";
  if (signable) {
    await db.insert(contractSignatures).values({
      id: crypto.randomUUID(),
      contractId: input.contract.id,
      dealId: input.deal.id,
      version: input.contract.version,
      role: "creator",
      status: "requested",
      guardian: false,
      createdAt: nowIso(),
      creatorId: input.deal.creatorId,
      contractFilename: input.contract.filename,
    });
  }
  return { ok: true, workflowStage: moved.workflowStage, signable, changed: moved.changed };
}

export async function approveContract(
  db: PortalDb,
  input: { contractId: string; actorEmail: string; actorRole: string },
): Promise<Result<{ workflowStage: string | null }>> {
  if (input.actorRole !== "admin" && input.actorRole !== "manager") {
    return { ok: false, status: 403, error: APPROVE_FORBIDDEN };
  }
  const contract = await loadContract(db, input.contractId);
  if (!contract) return { ok: false, status: 404, error: "Contract not found." };
  const deal = await loadDeal(db, contract.dealId);
  if (!deal) return { ok: false, status: 404, error: "Deal not found." };
  if (input.actorRole === "manager") {
    const allowed = await assertStaffAccess(db, {
      actorEmail: input.actorEmail,
      actorRole: "manager",
      creatorId: deal.creatorId,
      permission: "contract",
    });
    if (!allowed.ok) return allowed;
  }
  const closed = blocked(deal.workflowStage);
  if (closed) return closed;
  if (contract.signingFormat === "needs_review") {
    return { ok: false, status: 400, error: NEEDS_REVIEW_ERROR };
  }
  if (contract.status === "approved") {
    return { ok: false, status: 409, error: "This version is already approved." };
  }

  const published = await markContractApproved(db, {
    contract,
    deal,
    actorEmail: input.actorEmail,
    actorRole: input.actorRole,
    note: `Contract v${contract.version} approved.`,
    signingFormat: contract.signingFormat,
  });
  if (!published.ok) return published;
  return { ok: true, workflowStage: published.workflowStage };
}

export async function approveContractAsBot(
  db: PortalDb,
  input: { contractId: string; approvedBy: string; note: string; signingFormat?: string },
): Promise<Result<{ id: string; status: "approved"; workflowStage: string | null; signable: boolean }>> {
  if (input.approvedBy !== OWNER_OK) {
    return { ok: false, status: 400, error: "approvedBy must be owner-ok." };
  }
  const note = input.note.trim();
  if (!note) {
    return { ok: false, status: 400, error: "Write who approved this contract and where that OK was given." };
  }
  const contract = await loadContract(db, input.contractId);
  if (!contract) return { ok: false, status: 404, error: "Contract not found." };
  const deal = await loadDeal(db, contract.dealId);
  if (!deal) return { ok: false, status: 404, error: "Deal not found." };
  const closed = blocked(deal.workflowStage);
  if (closed) return closed;
  if (contract.status === "approved") {
    return { ok: false, status: 409, error: "This version is already approved." };
  }

  const bytes = await storedPdf(db, contract.id);
  if (!bytes || bytes.byteLength === 0) {
    return { ok: false, status: 400, error: "This contract has no stored PDF, so it can't be published." };
  }
  if (!isPdfBytes(bytes)) {
    return { ok: false, status: 400, error: "This file isn't a PDF we can sign. Upload a PDF, or upload the completed DocuSign copy." };
  }
  const digest = await sha256Hex(bytes);
  if (!contract.sha256 || contract.sha256 !== digest) {
    return { ok: false, status: 400, error: "The stored PDF doesn't match this contract. Nothing was published." };
  }

  let signingFormat = contract.signingFormat;
  if (input.signingFormat !== undefined) {
    if (input.signingFormat !== "pdf" && input.signingFormat !== "docusign") {
      return { ok: false, status: 400, error: "Signing format must be pdf or docusign." };
    }
    signingFormat = input.signingFormat;
    if (signingFormat !== contract.signingFormat) {
      await db.update(contracts).set({ signingFormat }).where(eq(contracts.id, contract.id));
    }
  }
  if (signingFormat === "needs_review") {
    return { ok: false, status: 400, error: NEEDS_REVIEW_ERROR };
  }

  const published = await markContractApproved(db, {
    contract,
    deal,
    actorEmail: "bot",
    actorRole: "bot",
    note: `Contract v${contract.version} approved (owner OK via bot): ${note}`,
    signingFormat,
    auditIfUnchanged: true,
  });
  if (!published.ok) return published;
  return {
    ok: true,
    id: contract.id,
    status: "approved",
    workflowStage: published.workflowStage,
    signable: published.signable,
  };
}

export async function listContracts(db: PortalDb, since: string | null): Promise<ContractListRow[]> {
  const rows = since
    ? await db.select().from(contracts).where(gt(contracts.createdAt, since)).orderBy(asc(contracts.createdAt))
    : await db.select().from(contracts).orderBy(asc(contracts.createdAt));
  if (rows.length === 0) return [];
  const dealRows = await db.select().from(deals);
  const creatorRows = await db.select({ id: creators.id, name: creators.name }).from(creators);
  const checkRows = await db.select().from(contractChecks).orderBy(asc(contractChecks.createdAt));
  const managerByCreator = await assignedManagersByCreator(db);
  const dealById = new Map(dealRows.map((deal) => [deal.id, deal]));
  const creatorById = new Map(creatorRows.map((creator) => [creator.id, creator.name]));
  return rows.map((row) => {
    const deal = dealById.get(row.dealId);
    return {
      id: row.id,
      dealId: row.dealId,
      brand: deal?.brand ?? "",
      creatorId: deal?.creatorId ?? "",
      creatorName: deal ? creatorById.get(deal.creatorId) ?? "Creator" : "Creator",
      manager: deal ? managerByCreator.get(deal.creatorId) ?? null : null,
      version: row.version,
      filename: row.filename,
      mimeType: row.mimeType,
      sha256: row.sha256,
      driveFileId: row.driveFileId,
      driveFileUrl: row.driveFileUrl,
      signingFormat: row.signingFormat,
      countersign: row.countersign,
      status: row.status,
      uploadedBy: row.uploadedBy,
      createdAt: row.createdAt,
      workflowStage: deal?.workflowStage ?? null,
      checklist: checkRows
        .filter((check) => check.contractId === row.id)
        .map((check) => ({ item: check.item, status: check.status as ContractCheckStatus, note: check.note })),
    };
  });
}
