import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { GET as listEmailIntake } from "../src/app/api/bot/email-intake/route";
import { POST as postEmailIntake } from "../src/app/api/webhooks/email-intake/route";
import { getDb } from "../src/db/getDb";
import type { PortalDb } from "../src/db/index";
import { approvalEmails, deals, emailIntakeMessages } from "../src/db/schema";
import {
  classifyIntakeRecipient,
  emailIntakeSignature,
  sanitizeIntakeText,
  sanitizeMessageId,
  storeEmailIntake,
} from "../src/lib/email-intake";
import { openTestDb } from "./harness";

const dir = mkdtempSync(path.join(os.tmpdir(), "email-intake-"));
process.env.PORTAL_SQLITE_PATH = path.join(dir, "portal.sqlite");

const SECRET = "intake-webhook-secret-for-tests";

function source(file: string) {
  return readFileSync(path.join(process.cwd(), file), "utf8");
}

function intakePayload(overrides: Record<string, unknown> = {}) {
  return {
    sender: "June Buyer <june.buyer@cedarsoap.test>",
    recipient: "brands@mommamari.com",
    subject: "Fall partnership",
    body: "We would like to sponsor a video.",
    timestamp: "2026-12-20T15:04:05.000Z",
    messageId: "<brand-1@cedarsoap.test>",
    ...overrides,
  };
}

function webhookRequest(body: unknown, headers: Record<string, string> = {}) {
  return new Request("http://portal.test/api/webhooks/email-intake", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("email intake relay", { concurrency: 1 }, () => {
  let db: PortalDb;
  let previousSecret: string | undefined;
  let previousBot: string | undefined;

  before(async () => {
    previousSecret = process.env.EMAIL_INTAKE_WEBHOOK_SECRET;
    previousBot = process.env.BOT_API_TOKEN;
    process.env.EMAIL_INTAKE_WEBHOOK_SECRET = SECRET;
    process.env.BOT_API_TOKEN = "test-bot-token-please-change";
    db = await getDb();
  });

  after(() => {
    if (previousSecret === undefined) delete process.env.EMAIL_INTAKE_WEBHOOK_SECRET;
    else process.env.EMAIL_INTAKE_WEBHOOK_SECRET = previousSecret;
    if (previousBot === undefined) delete process.env.BOT_API_TOKEN;
    else process.env.BOT_API_TOKEN = previousBot;
    rmSync(dir, { recursive: true, force: true });
  });

  test("the migration is 0077 and does not reuse 0073-0076", () => {
    const sql = source("drizzle/0077_email_intake.sql");
    assert.match(sql, /CREATE TABLE email_intake_messages/);
    assert.match(sql, /email_intake_dedupe_key/);
    assert.equal(source("drizzle/0076_contract_esign_audit.sql").includes("email_intake"), false);
    assert.match(source(".env.example"), /^EMAIL_INTAKE_WEBHOOK_SECRET=$/m);
    assert.match(source("README.md"), /\/api\/webhooks\/email-intake/);
    assert.match(source("README.md"), /\/api\/bot\/email-intake/);
  });

  test("brands and creators aliases classify, and HTML is stored as plain text", () => {
    assert.equal(classifyIntakeRecipient("Brands <brands@mommamari.com>"), "brand_inquiry");
    assert.equal(classifyIntakeRecipient("creators@mommamari.com"), "creator_inquiry");
    assert.equal(classifyIntakeRecipient("hello@example.com"), "general");
    assert.equal(sanitizeIntakeText("<p>Hello <script>alert(1)</script>there</p>", 100), "Hello there");
    assert.equal(sanitizeMessageId("  <brand-1@cedarsoap.test>  "), "<brand-1@cedarsoap.test>");
  });

  test("a missing webhook secret returns 503 and stores nothing", async () => {
    delete process.env.EMAIL_INTAKE_WEBHOOK_SECRET;
    const before = (await db.select().from(emailIntakeMessages)).length;
    const response = await postEmailIntake(webhookRequest(intakePayload({ messageId: "<missing-secret@cedarsoap.test>" }), {
      "x-intake-secret": SECRET,
    }));
    assert.equal(response.status, 503);
    const payload = await response.json() as { error: string };
    assert.match(payload.error, /not configured/i);
    assert.equal((await db.select().from(emailIntakeMessages)).length, before);
    process.env.EMAIL_INTAKE_WEBHOOK_SECRET = SECRET;
  });

  test("a missing or wrong webhook secret returns 401 and stores nothing", async () => {
    const before = (await db.select().from(emailIntakeMessages)).length;
    const missing = await postEmailIntake(webhookRequest(intakePayload({ messageId: "<no-auth@cedarsoap.test>" })));
    assert.equal(missing.status, 401);
    const wrong = await postEmailIntake(webhookRequest(intakePayload({ messageId: "<wrong-auth@cedarsoap.test>" }), {
      authorization: "Bearer wrong-secret",
    }));
    assert.equal(wrong.status, 401);
    const wrongHeader = await postEmailIntake(webhookRequest(intakePayload({ messageId: "<wrong-header@cedarsoap.test>" }), {
      "x-intake-secret": "wrong-secret",
    }));
    assert.equal(wrongHeader.status, 401);
    assert.equal((await db.select().from(emailIntakeMessages)).length, before);
  });

  test("a valid secret stores the inbound message", async () => {
    const dealsBefore = (await db.select().from(deals)).length;
    const approvalsBefore = (await db.select().from(approvalEmails)).length;
    const response = await postEmailIntake(webhookRequest(intakePayload(), {
      "x-intake-secret": SECRET,
    }));
    assert.equal(response.status, 201);
    const payload = await response.json() as {
      duplicate: boolean;
      id: string;
      message: { recipientAlias: string; category: string; senderEmail: string; subject: string; body: string };
    };
    assert.equal(payload.duplicate, false);
    assert.equal(payload.message.recipientAlias, "brands@mommamari.com");
    assert.equal(payload.message.category, "brand_inquiry");
    assert.equal(payload.message.senderEmail, "june.buyer@cedarsoap.test");
    assert.equal(payload.message.subject, "Fall partnership");
    assert.equal(payload.message.body, "We would like to sponsor a video.");
    const rows = await db.select().from(emailIntakeMessages);
    assert.equal(rows.some((row) => row.id === payload.id && row.messageId === "<brand-1@cedarsoap.test>"), true);
    assert.equal((await db.select().from(deals)).length, dealsBefore);
    assert.equal((await db.select().from(approvalEmails)).length, approvalsBefore);
  });

  test("Authorization Bearer with the intake secret also stores a creators inquiry", async () => {
    const response = await postEmailIntake(webhookRequest(intakePayload({
      recipient: "Creators <creators@mommamari.com>",
      subject: "Collab question",
      messageId: "<creator-1@example.test>",
    }), {
      authorization: `Bearer ${SECRET}`,
    }));
    assert.equal(response.status, 201);
    const payload = await response.json() as { message: { category: string; recipientAlias: string } };
    assert.equal(payload.message.category, "creator_inquiry");
    assert.equal(payload.message.recipientAlias, "creators@mommamari.com");
  });

  test("a repeat Message-ID for the same alias is not stored twice", async () => {
    const first = await postEmailIntake(webhookRequest(intakePayload({
      messageId: "<dup-1@cedarsoap.test>",
      subject: "First copy",
    }), { "x-intake-secret": SECRET }));
    assert.equal(first.status, 201);
    const firstBody = await first.json() as { id: string };
    const second = await postEmailIntake(webhookRequest(intakePayload({
      messageId: "<dup-1@cedarsoap.test>",
      subject: "Second copy",
    }), { "x-intake-secret": SECRET }));
    assert.equal(second.status, 200);
    const secondBody = await second.json() as { duplicate: boolean; id: string };
    assert.equal(secondBody.duplicate, true);
    assert.equal(secondBody.id, firstBody.id);
    const rows = (await db.select().from(emailIntakeMessages)).filter((row) => row.messageId === "<dup-1@cedarsoap.test>");
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.subject, "First copy");
  });

  test("a signed Worker post is accepted, and a bad signature is rejected", async () => {
    const body = JSON.stringify(intakePayload({ messageId: "<signed-1@cedarsoap.test>" }));
    const timestamp = new Date().toISOString();
    const signature = emailIntakeSignature(SECRET, timestamp, body);
    const ok = await postEmailIntake(webhookRequest(body, {
      "x-intake-secret": SECRET,
      "x-intake-timestamp": timestamp,
      "x-intake-signature": `sha256=${signature}`,
    }));
    assert.equal(ok.status, 201);
    const bad = await postEmailIntake(webhookRequest(JSON.stringify(intakePayload({ messageId: "<signed-bad@cedarsoap.test>" })), {
      "x-intake-secret": SECRET,
      "x-intake-timestamp": timestamp,
      "x-intake-signature": "sha256=00",
    }));
    assert.equal(bad.status, 401);
  });

  test("GET /api/bot/email-intake uses the bot token and returns stored messages", async () => {
    const denied = await listEmailIntake(new Request("http://portal.test/api/bot/email-intake"));
    assert.equal(denied.status, 401);
    const wrong = await listEmailIntake(new Request("http://portal.test/api/bot/email-intake", {
      headers: { authorization: "Bearer wrong-token" },
    }));
    assert.equal(wrong.status, 401);
    const listed = await listEmailIntake(new Request("http://portal.test/api/bot/email-intake", {
      headers: { authorization: `Bearer ${process.env.BOT_API_TOKEN}` },
    }));
    assert.equal(listed.status, 200);
    const payload = await listed.json() as { messages: { messageId: string | null; category: string }[] };
    assert.equal(payload.messages.some((row) => row.messageId === "<brand-1@cedarsoap.test>" && row.category === "brand_inquiry"), true);

    const previous = process.env.BOT_API_TOKEN;
    delete process.env.BOT_API_TOKEN;
    const unconfigured = await listEmailIntake(new Request("http://portal.test/api/bot/email-intake", {
      headers: { authorization: "Bearer anything" },
    }));
    assert.equal(unconfigured.status, 503);
    process.env.BOT_API_TOKEN = previous;
  });

  test("library store treats a fingerprint repeat as a duplicate when Message-ID is absent", async () => {
    const memory = openTestDb();
    const raw = JSON.stringify(intakePayload({ messageId: "", timestamp: "2026-12-21T00:00:00.000Z" }));
    const first = await storeEmailIntake(memory, raw);
    const second = await storeEmailIntake(memory, raw);
    assert.equal(first.status, 201);
    assert.equal(second.status, 200);
    assert.equal(second.body.duplicate, true);
    assert.equal((await memory.select().from(emailIntakeMessages)).length, 1);
  });
});
