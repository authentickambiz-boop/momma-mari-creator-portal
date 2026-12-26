export const DEAL_STATUSES = ["pitch", "negotiating", "active", "delivered", "paid"] as const;
export type DealStatus = (typeof DEAL_STATUSES)[number];

export const DRAFT_STATUSES = ["uploading", "new", "email_awaiting_ok", "sent", "approved", "revisions"] as const;
export type DraftStatus = (typeof DRAFT_STATUSES)[number];

export type ManagerPermissions = {
  approveEmail: boolean;
  approveVideo: boolean;
  approveContract: boolean;
  countersign: boolean;
  canPriceDeals?: boolean;
};

export type Viewer = {
  email: string;
  role: "admin" | "manager" | "creator";
  creatorId: string | null;
  name: string;
  initials?: string;
  managerId?: string | null;
  permissions?: ManagerPermissions;
  assignedCreatorIds?: string[];
};

export type Chip = { text: string; tone: string };

export type CreatorProfile = {
  id: string;
  name: string;
  email: string;
  handles: string | null;
  kidsAges: string | null;
  payoutMethod: string | null;
  splitPercent: number | null;
  monthlyGoalCents: number | null;
  driveFolderId: string | null;
  initials: string;
  listNote: string | null;
  signerIsMinor: boolean;
  primaryManagerId: string | null;
  backupManagerId: string | null;
  isSeed: boolean;
  accounts: {
    tiktok: AccountLink;
    instagram: AccountLink;
    facebook: AccountLink;
    youtube: AccountLink;
    email: AccountLink;
  };
};

export type AccountLink = { status: string; connectUrl: string | null };

export type DealSummary = {
  id: string;
  creatorId: string;
  creatorName: string;
  brand: string;
  subtitle: string | null;
  status: string;
  amountDisplay: string | null;
  chips: Chip[];
  nextStep: string | null;
  visibleToCreator: boolean;
  needsCreator: boolean;
  isSeed: boolean;
  uploadEnabled: boolean;
  earningsChipText: string | null;
  earningsChipTone: string | null;
  pipelineCents: number | null;
  pipelineName: string | null;
  sortOrder: number;
  workflowStage: string | null;
  updatedAt: string;
  postDate: string | null;
  uploadDue: string | null;
  deadlineFlag: "none" | "reminder" | "overdue";
  rushRevision: boolean;
  deadlineReview: string;
  postingFlexible: boolean;
  expiryReason: string | null;
  proposedPostDate: string | null;
  proposedFlexible: boolean;
};

export type StageEventView = {
  id: string;
  fromStage: string | null;
  toStage: string;
  actorEmail: string;
  actorRole: string;
  note: string | null;
  createdAt: string;
};

export type RevisionView = {
  id: string;
  occurredLabel: string;
  occurredAt: string | null;
  source: string;
  summary: string;
  emailUrl: string | null;
  isSeed: boolean;
};

export type DraftView = {
  id: string;
  version: number;
  filename: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  bytesReceived: number;
  driveFileId: string | null;
  driveFileUrl: string | null;
  status: string;
  gmailThreadId: string | null;
  uploadedAt: string | null;
  mediaStored: boolean;
  uploadError: string | null;
  previewUrl: string | null;
  isSeed: boolean;
  review: { decision: string; note: string | null; actorEmail: string; createdAt: string } | null;
  safety: { kind: "school" | "house" | "location" | "name"; held: boolean }[];
};

export type PaymentView = {
  id: string;
  dealId: string;
  amountOwedCents: number | null;
  amountLabel: string | null;
  dueDate: string | null;
  dueLabel: string | null;
  landedDate: string | null;
  landedAmountCents: number | null;
  creatorSplitPercent: number | null;
  agencySplitPercent: number | null;
  creatorPayoutCents: number | null;
  payoutApprovedOn: string | null;
  paidOutDate: string | null;
  paymentStatus: string | null;
  isSeed: boolean;
};

export type ShipmentView = {
  id: string;
  carrier: string;
  trackingNumber: string;
  trackingUrl: string | null;
  status: string;
  statusLabel: string;
  receivedAt: string | null;
};

export type LivePostView = {
  id: string;
  platform: string;
  url: string;
  meetsBrief: boolean | null;
  confirmedAt: string | null;
  confirmedBy: string | null;
};

export type InterestView = {
  decision: string;
  note: string | null;
  createdAt: string;
  approvalId: string | null;
};

export type ContractCheckView = {
  item: string;
  label: string;
  status: string;
  note: string | null;
};

export type ContractView = {
  id: string;
  version: number;
  filename: string;
  mimeType: string;
  sha256: string | null;
  driveFileId: string | null;
  driveFileUrl: string | null;
  signingFormat: string;
  signingLabel: string;
  countersign: boolean;
  status: string;
  uploadedBy: string;
  createdAt: string;
  approvalId: string | null;
  /** True when the PDF or DOCX bytes are stored on the portal, not only in Drive. */
  portalFile: boolean;
  /** Null for creators. Checklist notes never leave the admin view. */
  checks: ContractCheckView[] | null;
};

export type SignatureView = {
  id: string;
  contractId: string;
  version: number;
  role: string;
  status: string;
  signerName: string | null;
  signerEmail: string | null;
  signedAt: string | null;
  documentSha256: string | null;
  signedSha256: string | null;
  signedFilename: string | null;
  driveFileUrl: string | null;
  guardian: boolean;
  ip: string | null;
  userAgent: string | null;
  signatureKind: string | null;
};

export type DealDetail = DealSummary & {
  contact: string | null;
  gmailThreadId: string | null;
  rateLabel: string | null;
  rateCents: number | null;
  deliverables: string[];
  usageRights: string | null;
  brief: string | null;
  briefUrl: string | null;
  draftDue: string | null;
  postDate: string | null;
  paymentTerms: string | null;
  kamronNotes: string | null;
  botMessage: string | null;
  stage: number | null;
  stageEvents: StageEventView[] | null;
  uploadLabel: string | null;
  driveFolderId: string | null;
  revisions: RevisionView[];
  drafts: DraftView[];
  payment: PaymentView | null;
  interest: InterestView | null;
  offerReleased: boolean;
  brandEmail: string | null;
  canRespondToOffer: boolean;
  canReleaseOffer: boolean;
  contracts: ContractView[];
  signatures: SignatureView[];
  signerIsMinor: boolean;
  shipment: ShipmentView | null;
  livePosts: LivePostView[];
  canConfirmProduct: boolean;
  canSubmitPosts: boolean;
  canMarkPayment: boolean;
  productRequired: boolean;
  rateReady: boolean;
  rateConfirmedAt: string | null;
  canConfirmRate: boolean;
  agreedRateLabel: string | null;
  brandReplyDraft: string | null;
  reviewStatus: string | null;
  deposit: {
    status: "not_requested" | "invoiced" | "received" | "not_required";
    statusLabel: string;
    amountCents: number | null;
    invoicedOn: string | null;
    receivedOn: string | null;
    filmingLocked: boolean;
    lockMessage: string | null;
    overrideReason: string | null;
  };
};

export type InboxItem = {
  id: string;
  occurredOn: string;
  source: string;
  amountLabel: string;
  isSeed: boolean;
};

export type DailyMetric = {
  id: string;
  creatorId: string;
  platform: string;
  metricDate: string;
  followers: number | null;
  newFollowers: number | null;
  views: number | null;
  engagementRate: number | null;
  saves: number | null;
  isExample: boolean;
};

export type PostMetric = {
  id: string;
  title: string;
  platform: string;
  views: number | null;
  saves: number | null;
  isExample: boolean;
};
