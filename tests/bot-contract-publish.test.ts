import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import { POST as approveBotContract } from "../src/app/api/bot/contracts/[id]/approve/route";
import { POST as postBotContract } from "../src/app/api/bot/contracts/route";
import { getDb } from "../src/db/getDb";
import type { PortalDb } from "../src/db/index";
import { contractFiles, contracts } from "../src/db/schema";
import { upsertDeal } from "../src/lib/bot-api";
import { approveContract, saveContract } from "../src/lib/contracts";
import { getDealForViewer } from "../src/lib/queries";
import { signContract } from "../src/lib/signing";
import { listUnreadCreatorNotices } from "../src/lib/video-review";
import { admin, mariclare } from "./harness";

const dir = mkdtempSync(path.join(os.tmpdir(), "bot-contract-publish-"));
process.env.PORTAL_SQLITE_PATH = path.join(dir, "portal.sqlite");

function source(file: string) {
  return readFileSync(path.join(process.cwd(), file), "utf8");
}

function botPost(url: string, body: unknown) {
  return new Request(url, {
    method: "POST",
    headers: {
      authorization: `Bearer ${process.env.BOT_API_TOKEN}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

async function onePagePdf() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([420, 560]);
  page.drawText("Momma Mari contract", { x: 50, y: 500, size: 16 });
  return new Uint8Array(await doc.save());
}

function sha256(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex");
}

async function openDeal(db: PortalDb, id: string, brand: string) {
  const created = await upsertDeal(db, {
    id,
    brand,
    creatorId: "mariclare",
    contact: `hello@${id}.example`,
    visibleToCreator: true,
    workflowStage: "creator_interested",
    amountDisplay: "$800",
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
}

describe("bot contract publish", { concurrency: 1 }, () => {
  let db: PortalDb;

  before(async () => {
    db = await getDb();
  });

  after(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test("a bot PDF upload is stored, and a contract with no file cannot be published", async () => {
    const kosblingBefore = await getDealForViewer(db, admin, "kosbling");
    await openDeal(db, "bot-publish-reject", "Reject Publish");

    const missing = await postBotContract(new Request("http://localhost/api/bot/contracts", { method: "POST", body: "{}" }));
    assert.equal(missing.status, 401);
    const missingApprove = await approveBotContract(
      new Request("http://localhost/api/bot/contracts/x/approve", { method: "POST", body: "{}" }),
      { params: Promise.resolve({ id: "x" }) },
    );
    assert.equal(missingApprove.status, 401);

    const pdf = await onePagePdf();
    const tooBig = Buffer.alloc(1_000_001);
    tooBig.set(Buffer.from("%PDF-1.4"), 0);
    const oversized = await postBotContract(botPost("http://localhost/api/bot/contracts", {
      dealId: "bot-publish-reject",
      filename: "too-big.pdf",
      mimeType: "application/pdf",
      fileBase64: tooBig.toString("base64"),
    }));
    assert.equal(oversized.status, 400);
    assert.equal((await oversized.json() as { error: string }).error, "That PDF is over 1 MB.");

    const notPdf = await postBotContract(botPost("http://localhost/api/bot/contracts", {
      dealId: "bot-publish-reject",
      filename: "notes.pdf",
      mimeType: "application/pdf",
      fileBase64: Buffer.from("this is not a pdf").toString("base64"),
    }));
    assert.equal(notPdf.status, 400);
    assert.equal((await notPdf.json() as { error: string }).error, "That file isn't a PDF. Send a real PDF.");

    const wrongName = await postBotContract(botPost("http://localhost/api/bot/contracts", {
      dealId: "bot-publish-reject",
      filename: "brand.docx",
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      fileBase64: Buffer.from(pdf).toString("base64"),
    }));
    assert.equal(wrongName.status, 400);
    assert.equal((await wrongName.json() as { error: string }).error, "Upload a PDF.");

    const garbage = await postBotContract(botPost("http://localhost/api/bot/contracts", {
      dealId: "bot-publish-reject",
      filename: "brand.pdf",
      fileBase64: "not base64 ***",
    }));
    assert.equal(garbage.status, 400);
    assert.equal((await garbage.json() as { error: string }).error, "fileBase64 must be a base64 PDF.");
    assert.equal((await db.select().from(contracts).where(eq(contracts.dealId, "bot-publish-reject"))).length, 0);

    const metadata = await postBotContract(botPost("http://localhost/api/bot/contracts", {
      dealId: "bot-publish-reject",
      filename: "from-email.pdf",
      mimeType: "application/pdf",
      sha256: "ab".repeat(32),
      driveFileId: "drive-only",
      driveFileUrl: "https://drive.google.com/file/d/drive-only/view",
    }));
    assert.equal(metadata.status, 201);
    const metaBody = await metadata.json() as { id: string; stored: boolean; sha256: string; workflowStage: string };
    assert.equal(metaBody.stored, false);
    assert.equal(metaBody.sha256, "ab".repeat(32));
    assert.equal(metaBody.workflowStage, "contract_received");
    const hidden = await getDealForViewer(db, mariclare, "bot-publish-reject");
    assert.equal(hidden?.contracts.length, 0);

    const unpublished = await approveBotContract(
      botPost(`http://localhost/api/bot/contracts/${metaBody.id}/approve`, {
        approvedBy: "owner-ok",
        note: "Kamron OK, but there is no file",
      }),
      { params: Promise.resolve({ id: metaBody.id }) },
    );
    assert.equal(unpublished.status, 400);
    assert.equal((await unpublished.json() as { error: string }).error, "This contract has no stored PDF, so it can't be published.");
    assert.equal((await getDealForViewer(db, admin, "bot-publish-reject"))?.workflowStage, "contract_received");
    assert.equal((await getDealForViewer(db, mariclare, "bot-publish-reject"))?.contracts.length, 0);

    const dataUrl = await postBotContract(botPost("http://localhost/api/bot/contracts", {
      dealId: "bot-publish-reject",
      filename: "wrapped.pdf",
      fileBase64: `data:application/pdf;base64,${Buffer.from(pdf).toString("base64")}`,
    }));
    assert.equal(dataUrl.status, 201);
    const dataBody = await dataUrl.json() as { stored: boolean; sha256: string; version: number };
    assert.equal(dataBody.stored, true);
    assert.equal(dataBody.version, 2);
    assert.equal(dataBody.sha256, sha256(pdf));

    const kosblingAfter = await getDealForViewer(db, admin, "kosbling");
    assert.equal(kosblingAfter?.workflowStage, "draft_due");
    assert.equal(kosblingAfter?.brand, "KOSBLING");
    assert.equal(kosblingAfter?.workflowStage, kosblingBefore?.workflowStage);
    assert.equal(kosblingAfter?.contracts.length, 0);
  });

  test("owner OK publishes the stored PDF and the creator can sign it", async () => {
    await openDeal(db, "bot-publish-sign", "Sign Publish");
    const pdf = await onePagePdf();
    const wrapped = Buffer.from(pdf).toString("base64").replace(/(.{64})/g, "$1\n");
    const uploaded = await postBotContract(botPost("http://localhost/api/bot/contracts", {
      dealId: "bot-publish-sign",
      filename: "sign-publish.pdf",
      mimeType: "application/octet-stream",
      sha256: "ab".repeat(32),
      fileBase64: wrapped,
    }));
    assert.equal(uploaded.status, 201);
    const body = await uploaded.json() as { id: string; version: number; stored: boolean; sha256: string; signingFormat: string; workflowStage: string };
    assert.equal(body.version, 1);
    assert.equal(body.stored, true);
    assert.equal(body.signingFormat, "pdf");
    assert.equal(body.sha256, sha256(pdf));
    assert.notEqual(body.sha256, "ab".repeat(32));
    assert.equal(body.workflowStage, "contract_received");
    const stored = await db.select().from(contractFiles).where(eq(contractFiles.contractId, body.id));
    assert.equal(Buffer.compare(Buffer.from(stored[0]?.bytesBase64 ?? "", "base64"), Buffer.from(pdf)), 0);
    assert.equal((await getDealForViewer(db, mariclare, "bot-publish-sign"))?.contracts.length, 0);

    const stillStaff = await approveContract(db, { contractId: body.id, actorEmail: "bot", actorRole: "bot" });
    assert.equal(stillStaff.ok, false);
    if (!stillStaff.ok) {
      assert.equal(stillStaff.status, 403);
      assert.equal(stillStaff.error, "You can't approve this contract.");
    }
    const blank = await approveBotContract(
      botPost(`http://localhost/api/bot/contracts/${body.id}/approve`, { approvedBy: "owner-ok", note: "   " }),
      { params: Promise.resolve({ id: body.id }) },
    );
    assert.equal(blank.status, 400);
    const wrongBy = await approveBotContract(
      botPost(`http://localhost/api/bot/contracts/${body.id}/approve`, { approvedBy: "kamron", note: "Kamron OK" }),
      { params: Promise.resolve({ id: body.id }) },
    );
    assert.equal(wrongBy.status, 400);
    assert.equal((await wrongBy.json() as { error: string }).error, "approvedBy must be owner-ok.");
    assert.equal((await getDealForViewer(db, admin, "bot-publish-sign"))?.contracts[0]?.status, "received");

    const note = "Kamron OK Dec 14 4:13 PM, chat msg ref";
    const approved = await approveBotContract(
      botPost(`http://localhost/api/bot/contracts/${body.id}/approve`, { approvedBy: "owner-ok", note: `  ${note}  ` }),
      { params: Promise.resolve({ id: body.id }) },
    );
    assert.equal(approved.status, 200);
    const published = await approved.json() as { id: string; status: string; workflowStage: string; signable: boolean };
    assert.deepEqual(published, {
      id: body.id,
      status: "approved",
      workflowStage: "approved_by_agency",
      signable: true,
    });

    const owner = await getDealForViewer(db, admin, "bot-publish-sign");
    const audit = owner?.stageEvents?.find((event) => event.toStage === "approved_by_agency" && event.actorRole === "bot");
    assert.equal(audit?.actorEmail, "bot");
    assert.equal(audit?.note, `Contract v1 approved (owner OK via bot): ${note}`);
    assert.equal(owner?.signatures.some((row) => row.contractId === body.id && row.status === "requested"), true);

    const creator = await getDealForViewer(db, mariclare, "bot-publish-sign");
    assert.equal(creator?.workflowStage, "approved_by_agency");
    assert.equal(creator?.contracts.length, 1);
    assert.equal(creator?.contracts[0]?.filename, "sign-publish.pdf");
    assert.equal(creator?.contracts[0]?.status, "approved");
    assert.equal(creator?.contracts[0]?.signingFormat, "pdf");
    assert.equal(creator?.contracts[0]?.checks, null);
    const requested = creator?.signatures.some((row) => row.contractId === body.id && row.status === "requested");
    assert.equal(requested, true);
    const notices = await listUnreadCreatorNotices(db, "mariclare");
    assert.equal(notices.some((notice) => notice.dealId === "bot-publish-sign" && notice.kind === "contract_approved" && notice.message.includes("ready for you to sign")), true);

    const again = await approveBotContract(
      botPost(`http://localhost/api/bot/contracts/${body.id}/approve`, { approvedBy: "owner-ok", note }),
      { params: Promise.resolve({ id: body.id }) },
    );
    assert.equal(again.status, 409);

    const signed = await signContract(db, {
      contractId: body.id,
      actorEmail: mariclare.email,
      actorRole: "creator",
      creatorId: "mariclare",
      legalName: "Mari Clare Maclamroc",
      signatureKind: "typed",
      consentEsign: true,
      consentRead: true,
      guardianConfirm: true,
      ip: "203.0.113.14",
      userAgent: "PortalTest/bot-publish",
    });
    assert.equal(signed.ok, true, signed.ok ? "" : `${signed.status} ${signed.error}`);
    if (!signed.ok) return;
    assert.equal(signed.status, "final");
    assert.equal(signed.workflowStage, "waiting_for_product");
    const afterSign = await getDealForViewer(db, admin, "bot-publish-sign");
    const signature = afterSign?.signatures.find((row) => row.id === signed.signatureId);
    assert.equal(signature?.documentSha256, sha256(pdf));
    assert.equal(signature?.signerName, "Mari Clare Maclamroc");
  });

  test("an admin approval note stays the staff sentence", async () => {
    await openDeal(db, "bot-publish-admin", "Admin Publish");
    const pdf = await onePagePdf();
    const saved = await saveContract(db, {
      dealId: "bot-publish-admin",
      filename: "admin.pdf",
      mimeType: "application/pdf",
      bytes: pdf,
      actorEmail: admin.email,
      actorRole: "admin",
    });
    assert.equal(saved.ok, true);
    if (!saved.ok) return;
    const approved = await approveContract(db, { contractId: saved.id, actorEmail: admin.email, actorRole: "admin" });
    assert.equal(approved.ok, true);
    const deal = await getDealForViewer(db, admin, "bot-publish-admin");
    assert.equal(deal?.stageEvents?.some((event) => event.toStage === "approved_by_agency" && event.actorRole === "admin" && event.note === "Contract v1 approved."), true);
    assert.equal(deal?.stageEvents?.some((event) => (event.note ?? "").includes("owner OK via bot")), false);
  });

  test("the sign page links to the full PDF for phones that only show page 1", () => {
    const page = source("src/app/deals/[id]/sign/page.tsx");
    const frame = page.indexOf('className="sign-frame"');
    const link = page.indexOf("Open full PDF");
    assert.equal(frame > 0 && link > frame, true);
    assert.match(page, /target="_blank"/);
    assert.match(page, /rel="noopener noreferrer"/);
    assert.match(page, /sign-pdf-link/);
    assert.match(source("src/app/globals.css"), /\.sign-pdf-link \{[^}]*min-height: 44px/);
    const route = source("src/app/api/bot/contracts/route.ts");
    const approve = source("src/app/api/bot/contracts/[id]/approve/route.ts");
    assert.match(route, /botGuard/);
    assert.match(route, /fileBase64/);
    assert.match(approve, /botGuard/);
    assert.match(approve, /approveContractAsBot/);
    assert.equal(/[^A-Za-z]approveContract\(/.test(approve), false);
  });
});
