/**
 * Prints idempotent SQL for local account mapping. Does not write production.
 *
 * Admin stays on ADMIN_EMAILS. Creator logins stay on the creators table.
 * Never put a creator Gmail on ADMIN_EMAILS: resolveLogin checks admin first.
 */
import { writeFileSync } from "node:fs";

const ADMIN_EMAILS = "Kamron@mommamari.com,authentickambiz@gmail.com";
const CREATOR_LOGINS = ["mmaclamroc@gmail.com", "authentickam@gmail.com"];

function refusedAdminLine(adminLine: string) {
  const listed = adminLine.split(",").map((email) => email.trim().toLowerCase()).filter(Boolean);
  return CREATOR_LOGINS.filter((email) => listed.includes(email));
}

const blocked = refusedAdminLine(ADMIN_EMAILS);
if (blocked.length) {
  console.error(`Refusing ADMIN_EMAILS that include creator logins: ${blocked.join(", ")}`);
  process.exit(1);
}

const sql = `-- Idempotent account mapping. Safe to run twice.
UPDATE creators
SET email = 'authentickam@gmail.com'
WHERE id = 'authentickam'
  AND lower(email) = 'authentickam@example.com'
  AND NOT EXISTS (
    SELECT 1 FROM creators AS other
    WHERE lower(other.email) = 'authentickam@gmail.com'
      AND other.id != 'authentickam'
  );
`;

writeFileSync("scripts/seed-accounts.sql", sql);
console.log(sql);
console.log(`ADMIN_EMAILS=${ADMIN_EMAILS}`);
console.log("Keep creator Gmail accounts off ADMIN_EMAILS.");
