import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import type { PortalDb } from "../src/db/index";
import { contractFiles, contracts } from "../src/db/schema";
import { upsertDeal } from "../src/lib/bot-api";
import { contractDriveAbortError, contractErrorCode, contractErrorNote } from "../src/lib/contract-notes";
import { listContracts, saveContract } from "../src/lib/contracts";
import { classifyDriveError, clearDriveTokenCache, DriveRequestError } from "../src/lib/drive";
import { getDealForViewer } from "../src/lib/queries";
import { admin, mariclare, openTestDb } from "./harness";

const DRIVE_ENV = ["GOOGLE_DRIVE_REFRESH_TOKEN", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_SERVICE_ACCOUNT_JSON"] as const;

function source(name: string) {
  return readFileSync(path.join(process.cwd(), name), "utf8");
}

function pdfBytes() {
  return new Uint8Array(Buffer.from("%PDF-1.4\ncontract\n"));
}

function withDrive(enabled: boolean) {
  const saved = Object.fromEntries(DRIVE_ENV.map((key) => [key, process.env[key]]));
  for (const key of DRIVE_ENV) delete process.env[key];
  if (enabled) {
    process.env.GOOGLE_DRIVE_REFRESH_TOKEN = "refresh-token";
    process.env.GOOGLE_CLIENT_ID = "client-id";
    process.env.GOOGLE_CLIENT_SECRET = "client-secret";
  }
  clearDriveTokenCache();
  return () => {
    for (const key of DRIVE_ENV) {
      const value = saved[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    clearDriveTokenCache();
  };
}

function captureErrors() {
  const lines: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => {
    lines.push(args.map((part) => String(part)).join(" "));
  };
  return {
    lines,
    restore() {
      console.error = original;
    },
  };
}

type DriveMode = "token" | "quota" | "retry" | "ok" | "folder";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function installDrive(mode: DriveMode) {
  const previous = globalThis.fetch;
  let uploads = 0;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (url.includes("oauth2.googleapis.com/token")) {
      if (mode === "token") return json({ error: "invalid_grant" }, 400);
      return json({ access_token: "test-access-token", expires_in: 3600 });
    }
    if (url.includes("/upload/drive/")) {
      uploads += 1;
      if (mode === "quota") {
        return json({
          error: {
            message: "The user's Drive storage quota has been exceeded.",
            errors: [{ reason: "storageQuotaExceeded" }],
          },
        }, 403);
      }
      if (mode === "retry" && uploads === 1) {
        return json({ error: { message: "Backend Error", errors: [{ reason: "backendError" }] } }, 503);
      }
      return json({ id: "drive-file-1" });
    }
    if (url.includes("googleapis.com/drive") && method === "POST") {
      const raw = typeof init?.body === "string" ? init.body : "";
      return json({ id: raw.includes("02 Contracts") ? "folder-contracts" : "folder-brand" });
    }
    if (url.includes("googleapis.com/drive")) return json({ files: [] });
    return json({ error: "unexpected" }, 500);
  }) as typeof fetch;
  return () => {
    globalThis.fetch = previous;
  };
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

describe("contract upload errors", { concurrency: 1 }, () => {
  let db: PortalDb;

  before(() => {
    db = openTestDb();
  });

  after(() => {
    clearDriveTokenCache();
  });

  test("a Drive login failure is logged, and a file the portal can store is still saved", async () => {
    const kosblingBefore = await getDealForViewer(db, admin, "kosbling");
    await openDeal(db, "contract-upload-keep", "Upload Keep");
    const restoreEnv = withDrive(true);
    const restoreFetch = installDrive("token");
    const logs = captureErrors();
    try {
      const saved = await saveContract(db, {
        dealId: "contract-upload-keep",
        filename: "bld-co.pdf",
        mimeType: "application/pdf",
        bytes: pdfBytes(),
        actorEmail: admin.email,
        actorRole: "admin",
      });
      assert.equal(saved.ok, true, saved.ok ? "" : saved.error);
      if (!saved.ok) return;
      assert.equal(saved.driveNotice, "kept_token");
      assert.equal(saved.version, 1);
      assert.equal(contractErrorNote(saved.driveNotice), contractErrorNote("kept_token"));
      assert.match(contractErrorNote("kept_token") ?? "", /saved on the portal/);
      assert.match(contractErrorNote("kept_token") ?? "", /Reconnect Drive/);

      const rows = await db.select().from(contracts).where(eq(contracts.dealId, "contract-upload-keep"));
      assert.equal(rows.length, 1);
      assert.equal(rows[0]?.driveFileId, null);
      assert.equal(rows[0]?.driveFileUrl, null);
      assert.equal(rows[0]?.filename, "bld-co.pdf");
      const stored = await db.select().from(contractFiles).where(eq(contractFiles.contractId, rows[0]?.id ?? ""));
      assert.equal(Buffer.from(stored[0]?.bytesBase64 ?? "", "base64").toString(), Buffer.from(pdfBytes()).toString());

      const listed = await listContracts(db, null);
      assert.equal(listed.some((row) => row.dealId === "contract-upload-keep" && row.filename === "bld-co.pdf"), true);
      const owner = await getDealForViewer(db, admin, "contract-upload-keep");
      assert.equal(owner?.contracts[0]?.portalFile, true);
      assert.equal(owner?.contracts[0]?.driveFileUrl, null);
      const creator = await getDealForViewer(db, mariclare, "contract-upload-keep");
      assert.equal(creator?.contracts.length, 0);

      const copy = logs.lines.find((line) => line.includes("step=drive-copy"));
      const kept = logs.lines.find((line) => line.includes("step=drive-keep"));
      assert.match(copy ?? "", /route=saveContract/);
      assert.match(copy ?? "", /deal=contract-upload-keep/);
      assert.match(copy ?? "", /code=token/);
      assert.match(copy ?? "", /google=invalid_grant/);
      assert.match(copy ?? "", /status=400/);
      assert.match(kept ?? "", /code=kept_token/);
      assert.equal(logs.lines.some((line) => line.includes("ya29.") || line.includes("refresh-token")), false);
    } finally {
      logs.restore();
      restoreFetch();
      restoreEnv();
    }
    const kosblingAfter = await getDealForViewer(db, admin, "kosbling");
    assert.equal(kosblingAfter?.workflowStage, kosblingBefore?.workflowStage);
    assert.equal(kosblingAfter?.contracts.length, 0);
    assert.equal(kosblingAfter?.brand, "KOSBLING");
  });

  test("a quota failure keeps the portal copy and names the limit", async () => {
    await openDeal(db, "contract-upload-quota", "Upload Quota");
    const restoreEnv = withDrive(true);
    const restoreFetch = installDrive("quota");
    const logs = captureErrors();
    try {
      const saved = await saveContract(db, {
        dealId: "contract-upload-quota",
        filename: "quota.pdf",
        mimeType: "application/pdf",
        bytes: pdfBytes(),
        actorEmail: admin.email,
        actorRole: "admin",
      });
      assert.equal(saved.ok, true, saved.ok ? "" : saved.error);
      if (!saved.ok) return;
      assert.equal(saved.driveNotice, "kept_quota");
      assert.match(contractErrorNote("kept_quota") ?? "", /out of space/);
      const line = logs.lines.find((entry) => entry.includes("step=drive-copy") && entry.includes("deal=contract-upload-quota"));
      assert.match(line ?? "", /code=quota/);
      assert.match(line ?? "", /google=storageQuotaExceeded/);
      assert.match(line ?? "", /status=403/);
      const rows = await db.select().from(contracts).where(eq(contracts.dealId, "contract-upload-quota"));
      assert.equal(rows.length, 1);
      assert.equal(rows[0]?.driveFileId, null);
    } finally {
      logs.restore();
      restoreFetch();
      restoreEnv();
    }
  });

  test("a Drive timeout is retried, and the saved contract keeps the Drive file", async () => {
    await openDeal(db, "contract-upload-retry", "Upload Retry");
    const restoreEnv = withDrive(true);
    const restoreFetch = installDrive("retry");
    const logs = captureErrors();
    try {
      const saved = await saveContract(db, {
        dealId: "contract-upload-retry",
        filename: "retry.pdf",
        mimeType: "application/pdf",
        bytes: pdfBytes(),
        actorEmail: admin.email,
        actorRole: "admin",
      });
      assert.equal(saved.ok, true, saved.ok ? "" : saved.error);
      if (!saved.ok) return;
      assert.equal(saved.driveNotice, null);
      const rows = await db.select().from(contracts).where(eq(contracts.dealId, "contract-upload-retry"));
      assert.equal(rows[0]?.driveFileId, "drive-file-1");
      assert.equal(rows[0]?.driveFileUrl, "https://drive.google.com/file/d/drive-file-1/view");
      assert.match(logs.lines.find((line) => line.includes("deal=contract-upload-retry") && line.includes("step=drive-copy")) ?? "", /code=timeout/);
      assert.match(logs.lines.find((line) => line.includes("deal=contract-upload-retry") && line.includes("step=drive-retry")) ?? "", /code=recovered/);
      assert.equal(logs.lines.some((line) => line.includes("step=drive-keep") && line.includes("contract-upload-retry")), false);
    } finally {
      logs.restore();
      restoreFetch();
      restoreEnv();
    }
  });

  test("a file over 1 MB is not saved when Drive refuses the login", async () => {
    await openDeal(db, "contract-upload-large", "Upload Large");
    const restoreEnv = withDrive(true);
    const restoreFetch = installDrive("token");
    const logs = captureErrors();
    const big = new Uint8Array(1_000_001);
    big.set(pdfBytes());
    try {
      const saved = await saveContract(db, {
        dealId: "contract-upload-large",
        filename: "large.pdf",
        mimeType: "application/pdf",
        bytes: big,
        actorEmail: admin.email,
        actorRole: "admin",
      });
      assert.equal(saved.ok, false);
      if (saved.ok) return;
      assert.equal(saved.status, 502);
      assert.equal(saved.error, contractDriveAbortError("token"));
      assert.equal(contractErrorCode(saved.error), "drive_token");
      assert.match(contractErrorNote("drive_token") ?? "", /was not saved/);
      assert.match(contractErrorNote("drive_token") ?? "", /Reconnect Drive/);
      assert.equal((await db.select().from(contracts).where(eq(contracts.dealId, "contract-upload-large"))).length, 0);
      const listed = await listContracts(db, null);
      assert.equal(listed.some((row) => row.dealId === "contract-upload-large"), false);
      assert.match(logs.lines.find((line) => line.includes("step=drive-abort")) ?? "", /deal=contract-upload-large/);
      assert.match(logs.lines.find((line) => line.includes("step=drive-abort")) ?? "", /code=token/);
    } finally {
      logs.restore();
      restoreFetch();
      restoreEnv();
    }
  });

  test("with Drive turned off, the portal still stores the contract", async () => {
    await openDeal(db, "contract-upload-local", "Upload Local");
    const restoreEnv = withDrive(false);
    const logs = captureErrors();
    let called = false;
    const previous = globalThis.fetch;
    globalThis.fetch = (async () => {
      called = true;
      return json({ error: "should not be called" }, 500);
    }) as typeof fetch;
    try {
      const saved = await saveContract(db, {
        dealId: "contract-upload-local",
        filename: "local.pdf",
        mimeType: "application/pdf",
        bytes: pdfBytes(),
        actorEmail: admin.email,
        actorRole: "admin",
      });
      assert.equal(saved.ok, true, saved.ok ? "" : saved.error);
      if (!saved.ok) return;
      assert.equal(saved.driveNotice, null);
      assert.equal(called, false);
      const owner = await getDealForViewer(db, admin, "contract-upload-local");
      assert.equal(owner?.contracts[0]?.portalFile, true);
      assert.equal(owner?.workflowStage, "contract_received");
      assert.equal(logs.lines.some((line) => line.includes("contract-upload-local")), false);
    } finally {
      globalThis.fetch = previous;
      logs.restore();
      restoreEnv();
    }
  });

  test("Drive failures are named, and the upload form does not hide the file input", () => {
    assert.equal(classifyDriveError(new DriveRequestError("invalid_grant", "invalid_grant", 400)).code, "token");
    assert.equal(classifyDriveError(new DriveRequestError("quota", "storageQuotaExceeded", 403)).code, "quota");
    assert.equal(classifyDriveError(new DriveRequestError("Backend Error", "backendError", 503)).code, "timeout");
    assert.equal(classifyDriveError(new DriveRequestError("no folder", "no_folder", 0)).code, "folder");
    assert.equal(classifyDriveError(new DriveRequestError("forbidden", "insufficientPermissions", 403)).code, "permission");
    assert.equal(classifyDriveError(new Error("fetch failed")).code, "timeout");
    assert.equal(contractErrorCode("invalid_grant"), "1");
    assert.equal(contractErrorNote("1"), null);
    assert.equal(contractErrorCode("You can't upload a contract."), "forbidden");
    assert.match(contractErrorNote("forbidden") ?? "", /Sign in as the owner/);
    assert.equal(contractErrorCode("Deal not found."), "missing");

    const actions = source("src/app/actions.ts");
    assert.match(actions, /route: "uploadContractAction"/);
    assert.match(actions, /step: viewer \? "forbidden" : "session"/);
    assert.match(actions, /step: "file"/);
    assert.match(actions, /step: "action"/);
    assert.match(actions, /code: "save"/);
    assert.match(actions, /result\.driveNotice/);
    assert.match(actions, /unstable_rethrow/);
    const upload = actions.slice(actions.indexOf("export async function uploadContractAction"), actions.indexOf("export async function contractReviewAction"));
    assert.equal(upload.includes("contractError=1"), false);

    const board = source("src/components/deal-board.tsx");
    assert.match(board, /contractErrorNote\(contractError\)/);
    assert.match(board, /That contract change was not saved\. Nothing was emailed\./);
    assert.match(board, /Portal file/);
    const form = board.slice(board.indexOf("uploadContractAction"), board.indexOf(">Upload contract<"));
    assert.match(form, /type="file" name="file"/);
    assert.equal(/<input type="file"[^>]*\shidden/.test(form), false);

    const save = source("src/lib/contracts.ts");
    assert.match(save, /step: "drive-keep"/);
    assert.match(save, /step: "drive-abort"/);
    assert.equal(save.includes("return { ok: false, status: 502, error: message }"), false);
  });
});
