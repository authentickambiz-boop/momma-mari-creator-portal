import { redactPortalLog } from "./portal-error";

/** One hosting-log line for a contract upload failure. Tokens are stripped. */
export function logContractUpload(input: {
  route: string;
  dealId: string;
  step: string;
  code: string;
  error?: unknown;
  google?: string | null;
  status?: number | null;
}) {
  const message = input.error instanceof Error ? input.error.message : String(input.error ?? "");
  const safe = redactPortalLog(message).replace(/\s+/g, " ").slice(0, 500);
  const google = input.google ? redactPortalLog(input.google).replace(/\s+/g, " ").slice(0, 80) : "";
  const status = input.status == null || input.status === 0 ? "-" : String(input.status);
  console.error(
    `[contract-upload] route=${input.route} deal=${input.dealId || "-"} step=${input.step} code=${input.code} google=${google || "-"} status=${status} message=${safe || "-"}`,
  );
  if (input.error instanceof Error && input.error.stack) {
    console.error(
      `[contract-upload] route=${input.route} deal=${input.dealId || "-"} step=${input.step} ${redactPortalLog(input.error.stack).slice(0, 2000)}`,
    );
  }
}
