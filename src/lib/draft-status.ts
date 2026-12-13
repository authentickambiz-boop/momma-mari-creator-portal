const DRAFT_STATUS_LABEL: Record<string, string> = {
  uploading: "Upload didn't finish",
  new: "Waiting for your manager",
  email_awaiting_ok: "Approved — email waiting for Kamron",
  sent: "Sent to the brand",
  approved: "Approved",
  revisions: "Changes requested",
};

export function draftStatusLabel(status: string) {
  return DRAFT_STATUS_LABEL[status] ?? status;
}
