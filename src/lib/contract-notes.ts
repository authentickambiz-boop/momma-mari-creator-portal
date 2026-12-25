const CONTRACT_MATCHES = [
  { code: "past", error: "This deal is already past the contract. Nothing was changed." },
  { code: "review", error: "This file needs review before signing. Upload a PDF or mark it as DocuSign." },
  { code: "type", error: "Upload a PDF or DOCX." },
  { code: "type", error: "That file is over 20 MB." },
  { code: "changes", error: "Mark at least one checklist item as an issue, or write the changes to request." },
  { code: "items", error: "Each checklist item is ok, an issue, or not checked." },
  { code: "email", error: "Add the brand email before asking for changes." },
  { code: "signemail", error: "Add the brand email before the signed contract can be queued." },
  { code: "upload", error: "Upload the completed signed PDF." },
  { code: "signed", error: "This version is already signed." },
  { code: "ready", error: "This deal isn't ready to sign. Nothing was changed." },
  { code: "drive_token", error: "Google Drive refused the login (the token is expired, revoked, or not set up), so this contract was not saved. This file is over 1 MB, and the portal cannot keep it unless Drive accepts the copy. Reconnect Drive, then upload the contract again." },
  { code: "drive_quota", error: "Google Drive is out of space or hit a limit, so this contract was not saved. This file is over 1 MB, and the portal cannot keep it unless Drive accepts the copy. Free space in Drive, then upload the contract again." },
  { code: "drive_timeout", error: "Google Drive timed out, so this contract was not saved. This file is over 1 MB, and the portal cannot keep it unless Drive accepts the copy. Wait a moment, then upload the contract again." },
  { code: "drive_permission", error: "Google Drive refused access to the Contracts folder, so this contract was not saved. This file is over 1 MB, and the portal cannot keep it unless Drive accepts the copy. Check that the Drive account can write to that folder, then upload the contract again." },
  { code: "drive_folder", error: "This creator has no Drive folder yet, so this contract was not saved. This file is over 1 MB, and the portal cannot keep it unless Drive accepts the copy. Set the creator's Drive folder, then upload the contract again." },
  { code: "drive", error: "Google Drive did not store this file, so the contract was not saved. This file is over 1 MB, and the portal cannot keep it unless Drive accepts the copy. Check the Drive connection, then upload the contract again." },
  { code: "save", error: "The upload failed before the contract could be saved. Nothing was stored. Try the upload again." },
  { code: "stage", error: "The contract file is saved, but the deal stage did not move. Refresh this page before you upload it again." },
  { code: "forbidden", error: "You can't upload a contract." },
  { code: "missing", error: "Deal not found." },
] as const;

const CONTRACT_NOTES = {
  past: "This deal is already past the contract. Nothing was changed.",
  review: "This file needs review before signing. Upload a PDF or mark it as DocuSign.",
  type: "Upload a PDF or DOCX under 20 MB.",
  changes: "Mark at least one checklist item as an issue, or write the changes to request.",
  items: "Each checklist item is ok, an issue, or not checked.",
  email: "Add the brand email before asking for changes. The email stays in your queue.",
  signemail: "Add the brand email before the signed contract can be queued.",
  upload: "Upload the completed signed PDF.",
  signed: "This version is already signed.",
  ready: "This deal isn't ready to sign. Nothing was changed.",
  drive_token: "Google Drive refused the login (the token is expired, revoked, or not set up), so this contract was not saved. This file is over 1 MB, and the portal cannot keep it unless Drive accepts the copy. Reconnect Drive, then upload the contract again.",
  drive_quota: "Google Drive is out of space or hit a limit, so this contract was not saved. This file is over 1 MB, and the portal cannot keep it unless Drive accepts the copy. Free space in Drive, then upload the contract again.",
  drive_timeout: "Google Drive timed out, so this contract was not saved. This file is over 1 MB, and the portal cannot keep it unless Drive accepts the copy. Wait a moment, then upload the contract again.",
  drive_permission: "Google Drive refused access to the Contracts folder, so this contract was not saved. This file is over 1 MB, and the portal cannot keep it unless Drive accepts the copy. Check that the Drive account can write to that folder, then upload the contract again.",
  drive_folder: "This creator has no Drive folder yet, so this contract was not saved. This file is over 1 MB, and the portal cannot keep it unless Drive accepts the copy. Set the creator's Drive folder, then upload the contract again.",
  drive: "Google Drive did not store this file, so the contract was not saved. This file is over 1 MB, and the portal cannot keep it unless Drive accepts the copy. Check the Drive connection, then upload the contract again.",
  kept_token: "This contract is saved on the portal. Google Drive refused the login (the token is expired, revoked, or not set up), so there is no Drive link. The creator can open the portal copy after you approve the contract. Reconnect Drive, then upload again only if you also need the file in the Contracts folder.",
  kept_quota: "This contract is saved on the portal. Google Drive is out of space or hit a limit, so there is no Drive link. The creator can open the portal copy after you approve the contract. Free space in Drive, then upload again if you also need the file in the Contracts folder.",
  kept_timeout: "This contract is saved on the portal. Google Drive timed out, so there is no Drive link. The creator can open the portal copy after you approve the contract. Try again later if you also need the file in the Contracts folder.",
  kept_permission: "This contract is saved on the portal. Google Drive refused access to the Contracts folder, so there is no Drive link. The creator can open the portal copy after you approve the contract. Check that the Drive account can write to that folder, then upload again if you also need the Drive copy.",
  kept_folder: "This contract is saved on the portal. This creator has no Drive folder yet, so there is no Drive link. The creator can open the portal copy after you approve the contract. Set the creator's Drive folder, then upload again if you also need the file in the Contracts folder.",
  kept_drive: "This contract is saved on the portal. Google Drive did not store a copy, so there is no Drive link. The creator can open the portal copy after you approve the contract. Check the Drive connection, then upload again if you also need the file in the Contracts folder.",
  save: "The upload failed before the contract could be saved. Nothing was stored. Try the upload again.",
  stage: "The contract file is saved, but the deal stage did not move. Refresh this page before you upload it again.",
  forbidden: "You can't upload a contract. Sign in as the owner, then try again.",
  missing: "That deal was not found, so the contract was not saved. Open the deal again and upload the file there.",
} as const;

export type ContractDriveKind = "token" | "quota" | "timeout" | "permission" | "folder" | "drive";

const DRIVE_ABORT: Record<ContractDriveKind, string> = {
  token: CONTRACT_NOTES.drive_token,
  quota: CONTRACT_NOTES.drive_quota,
  timeout: CONTRACT_NOTES.drive_timeout,
  permission: CONTRACT_NOTES.drive_permission,
  folder: CONTRACT_NOTES.drive_folder,
  drive: CONTRACT_NOTES.drive,
};

/** Sentence returned when a file larger than the portal row cap cannot be copied to Drive. */
export function contractDriveAbortError(kind: ContractDriveKind) {
  return DRIVE_ABORT[kind];
}

/** Query code when the portal kept the file and Drive did not. */
export function contractDriveKeptCode(kind: ContractDriveKind) {
  return `kept_${kind}` as const;
}

const SIGN_MATCHES = [
  { code: "boxes", error: "Check both boxes: agree to sign electronically, and confirm you have read and agree." },
  { code: "counter", error: "Check both boxes before countersigning." },
  { code: "name", error: "Enter your full legal name." },
  { code: "guardian", error: "A parent or guardian has to sign this contract." },
  { code: "content", error: "Confirm you are the parent or guardian for any minor in this content." },
  { code: "draw", error: "Draw your signature, or switch to a typed signature." },
  { code: "draw", error: "Draw your signature, or type it." },
  { code: "pdf", error: "This file isn't a PDF we can sign. Upload a PDF, or upload the completed DocuSign copy." },
  { code: "mismatch", error: "This file doesn't match the approved version. Nothing was signed." },
  { code: "signemail", error: "Add the brand email before the signed contract can be queued." },
  { code: "replaced", error: "This version was replaced. Sign the newest contract." },
  { code: "signed", error: "This version is already signed." },
  { code: "past", error: "This deal is already past signing. Nothing was changed." },
  { code: "ready", error: "This deal isn't ready to sign. Nothing was changed." },
  { code: "own", error: "You can only sign your own contract." },
  { code: "review", error: "This file needs review before signing. Upload a PDF or mark it as DocuSign." },
  { code: "upload", error: "Upload the completed signed PDF." },
] as const;

function exactCode(rows: readonly { code: string; error: string }[], error: string) {
  return rows.find((row) => row.error === error)?.code ?? "1";
}

/** A short code for a refused contract step. Unknown wording stays the fixed fallback. */
export function contractErrorCode(error: string) {
  return exactCode(CONTRACT_MATCHES, error);
}

/** A known contract sentence. Unknown codes and the generic fallback stay null so the page can use its own fixed line. */
export function contractErrorNote(code: string | undefined) {
  if (!code || code === "1") return null;
  return CONTRACT_NOTES[code as keyof typeof CONTRACT_NOTES] ?? null;
}

/** A short code for a refused signature. Unknown wording stays the fixed fallback. */
export function signErrorCode(error: string) {
  return exactCode(SIGN_MATCHES, error);
}
