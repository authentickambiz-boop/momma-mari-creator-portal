import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import { getDb } from "../src/db/getDb";
import type { PortalDb } from "../src/db/index";
import { contractSignatures } from "../src/db/schema";
import { upsertDeal } from "../src/lib/bot-api";
import { readContractFileForViewer } from "../src/lib/contract-access";
import { setContractWebhookFetchForTests, setContractWebhookWaitUntilForTests } from "../src/lib/contract-webhook";
import { approveContract, saveContract } from "../src/lib/contracts";
import { getDealForViewer } from "../src/lib/queries";
import { loadSignatureCertificate } from "../src/lib/signature-certificate";
import { signContract } from "../src/lib/signing";
import { abby, admin, mariclare } from "./harness";

const dir = mkdtempSync(path.join(os.tmpdir(), "contract-esign-"));
process.env.PORTAL_SQLITE_PATH = path.join(dir, "portal.sqlite");

const DRAWN_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function source(file: string) {
  return readFileSync(path.join(process.cwd(), file), "utf8");
}

async function onePagePdf(label: string) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([420, 560]);
  page.drawText(label, { x: 50, y: 500, size: 16 });
  return new Uint8Array(await doc.save());
}

function sha256(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex");
}

const signAs = {
  actorRole: "creator" as const,
  creatorId: "mariclare",
  legalName: "Mari Clare Maclamroc",
  signatureKind: "typed",
  consentEsign: true,
  consentRead: true,
  guardianConfirm: true,
  ip: "203.0.113.40",
  userAgent: "PortalTest/esign",
};

async function readyDeal(db: PortalDb, id: string, brand: string, creatorId = "mariclare") {
  const created = await upsertDeal(db, {
    id,
    brand,
    creatorId,
    contact: `hello@${id}.example`,
    visibleToCreator: true,
    workflowStage: "creator_interested",
    amountDisplay: "$800",
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const pdf = await onePagePdf(brand);
  const saved = await saveContract(db, {
    dealId: id,
    filename: `${id}.pdf`,
    mimeType: "application/pdf",
    bytes: pdf,
    actorEmail: admin.email,
    actorRole: "admin",
  });
  if (!saved.ok) throw new Error(saved.error);
  const approved = await approveContract(db, { contractId: saved.id, actorEmail: admin.email, actorRole: "admin" });
  if (!approved.ok) throw new Error(approved.error);
  return { contractId: saved.id, pdf, sha256: sha256(pdf) };
}

describe("creator contract e-sign", { concurrency: 1 }, () => {
  let db: PortalDb;

  before(async () => {
    db = await getDb();
  });

  after(() => {
    setContractWebhookFetchForTests(null);
    setContractWebhookWaitUntilForTests(undefined);
    delete process.env.PORTAL_CONTRACT_WEBHOOK_URL;
    rmSync(dir, { recursive: true, force: true });
  });

  test("a creator can read her own approved contract and not another creator's", async () => {
    const ready = await readyDeal(db, "esign-view", "Esign View");
    const own = await getDealForViewer(db, mariclare, "esign-view");
    assert.equal(own?.contracts[0]?.id, ready.contractId);
    assert.equal(own?.contracts[0]?.portalFile, true);
    const file = await readContractFileForViewer(db, mariclare, "esign-view", ready.contractId);
    assert.equal(file.ok, true);
    if (file.ok) assert.equal(sha256(file.file.bytes), ready.sha256);

    const otherDeal = await getDealForViewer(db, abby, "esign-view");
    assert.equal(otherDeal, null);
    const blocked = await readContractFileForViewer(db, abby, "esign-view", ready.contractId);
    assert.equal(blocked.ok, false);
    if (!blocked.ok) assert.equal(blocked.status, 404);

    assert.match(source("src/app/api/deals/[id]/contracts/[contractId]/file/route.ts"), /currentViewer/);
    assert.match(source("src/app/api/deals/[id]/contracts/[contractId]/file/route.ts"), /readContractFileForViewer/);
  });

  test("e-sign validation, tenant isolation, and double-sign protection", async () => {
    const ready = await readyDeal(db, "esign-sign", "Esign Sign");

    const missingName = await signContract(db, { ...signAs, contractId: ready.contractId, actorEmail: mariclare.email, legalName: "Mari" });
    assert.equal(missingName.ok, false);
    if (!missingName.ok) assert.equal(missingName.error, "Enter your full legal name.");

    const missingConsent = await signContract(db, {
      ...signAs,
      contractId: ready.contractId,
      actorEmail: mariclare.email,
      consentEsign: false,
    });
    assert.equal(missingConsent.ok, false);
    if (!missingConsent.ok) {
      assert.equal(missingConsent.error, "Check both boxes: agree to sign electronically, and confirm you have read and agree.");
    }

    const otherCreator = await signContract(db, {
      ...signAs,
      contractId: ready.contractId,
      actorEmail: abby.email,
      creatorId: "abby",
      legalName: "Abby Theriot",
    });
    assert.equal(otherCreator.ok, false);
    if (!otherCreator.ok) {
      assert.equal(otherCreator.status, 403);
      assert.equal(otherCreator.error, "You can only sign your own contract.");
    }

    const signed = await signContract(db, { ...signAs, contractId: ready.contractId, actorEmail: mariclare.email });
    assert.equal(signed.ok, true, signed.ok ? "" : signed.error);
    if (!signed.ok) return;

    const row = (await db.select().from(contractSignatures).where(eq(contractSignatures.id, signed.signatureId)))[0];
    assert.equal(row?.creatorId, "mariclare");
    assert.equal(row?.contractFilename, "esign-sign.pdf");
    assert.equal(row?.signerName, "Mari Clare Maclamroc");
    assert.equal(row?.signerEmail, mariclare.email);
    assert.equal(row?.signatureKind, "typed");
    assert.equal(row?.documentSha256, ready.sha256);
    assert.equal(row?.ip, "203.0.113.40");
    assert.equal(row?.userAgent, "PortalTest/esign");
    assert.match(row?.signedAt ?? "", /^\d{4}-\d{2}-\d{2}T/);

    const again = await signContract(db, { ...signAs, contractId: ready.contractId, actorEmail: mariclare.email });
    assert.equal(again.ok, false);
    if (!again.ok) {
      assert.equal(again.status, 409);
      assert.equal(again.error, "This version is already signed.");
    }

    const creatorView = await getDealForViewer(db, mariclare, "esign-sign");
    const creatorSig = creatorView?.signatures.find((item) => item.id === signed.signatureId);
    assert.equal(creatorSig?.signerName, "Mari Clare Maclamroc");
    assert.equal(creatorSig?.signedAt, row?.signedAt);
    assert.equal(creatorSig?.ip, null);

    const certificate = await loadSignatureCertificate(db, mariclare, "esign-sign", signed.signatureId);
    assert.equal(certificate.ok, true);
    if (certificate.ok) {
      assert.equal(certificate.certificate.signerEmail, mariclare.email);
      assert.equal(certificate.certificate.documentSha256, ready.sha256);
      assert.equal(certificate.certificate.ip, "203.0.113.40");
    }
    const stolen = await loadSignatureCertificate(db, abby, "esign-sign", signed.signatureId);
    assert.equal(stolen.ok, false);
    if (!stolen.ok) assert.equal(stolen.status, 404);

    const adminCert = await loadSignatureCertificate(db, admin, "esign-sign", signed.signatureId);
    assert.equal(adminCert.ok, true);

    assert.match(source("src/app/api/deals/[id]/contracts/[contractId]/sign/route.ts"), /You can only sign your own contract/);
    assert.match(source("src/app/api/deals/[id]/signatures/[signatureId]/certificate/route.ts"), /loadSignatureCertificate/);
  });

  test("a drawn signature is stored, and a webhook failure does not undo the save", async () => {
    const ready = await readyDeal(db, "esign-drawn", "Esign Drawn");
    process.env.PORTAL_CONTRACT_WEBHOOK_URL = "https://example.test/contract-signed";
    let posted = 0;
    setContractWebhookFetchForTests(async () => {
      posted += 1;
      return new Response("nope", { status: 500 });
    });
    const drawn = await signContract(db, {
      ...signAs,
      contractId: ready.contractId,
      actorEmail: mariclare.email,
      signatureKind: "drawn",
      signaturePng: DRAWN_PNG,
    });
    assert.equal(drawn.ok, true, drawn.ok ? "" : drawn.error);
    if (!drawn.ok) return;
    const row = (await db.select().from(contractSignatures).where(eq(contractSignatures.id, drawn.signatureId)))[0];
    assert.equal(row?.signatureKind, "drawn");
    assert.equal(row?.signaturePng, DRAWN_PNG);
    assert.equal(posted, 1);
    delete process.env.PORTAL_CONTRACT_WEBHOOK_URL;
    setContractWebhookFetchForTests(null);
  });

  test("a revised contract version can be signed after the old request is replaced", async () => {
    const first = await readyDeal(db, "esign-revised", "Esign Revised");
    const pdf = await onePagePdf("Esign Revised v2");
    const revised = await saveContract(db, {
      dealId: "esign-revised",
      filename: "esign-revised-v2.pdf",
      mimeType: "application/pdf",
      bytes: pdf,
      actorEmail: admin.email,
      actorRole: "admin",
    });
    assert.equal(revised.ok, true, revised.ok ? "" : revised.error);
    if (!revised.ok) return;
    const oldSign = await signContract(db, { ...signAs, contractId: first.contractId, actorEmail: mariclare.email });
    assert.equal(oldSign.ok, false);
    if (!oldSign.ok) assert.equal(oldSign.error, "This version was replaced. Sign the newest contract.");
    assert.equal((await approveContract(db, { contractId: revised.id, actorEmail: admin.email, actorRole: "admin" })).ok, true);
    const signed = await signContract(db, { ...signAs, contractId: revised.id, actorEmail: mariclare.email });
    assert.equal(signed.ok, true, signed.ok ? "" : signed.error);
  });

  test("the deal card shows the inline viewer and signing drawer", () => {
    const card = source("src/components/deal-contract-sign.tsx");
    assert.match(card, /Contract ready to sign/);
    assert.match(card, /Sign this contract/);
    assert.match(card, /Open full PDF/);
    assert.match(card, /Download PDF/);
    assert.match(card, /ESIGN_CONSENT_LABEL/);
    assert.match(card, /Full legal name/);
    assert.match(card, /Draw my signature/);
    assert.match(card, /Download e-signature certificate/);
    assert.match(source("src/components/deal-board.tsx"), /DealContractSign/);
    assert.match(source("src/app/globals.css"), /\.sign-drawer/);
    assert.match(source("drizzle/0076_contract_esign_audit.sql"), /signature_png/);
  });
});
