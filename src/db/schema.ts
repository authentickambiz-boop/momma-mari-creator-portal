import { integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const creators = sqliteTable("creators", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  handles: text("handles"),
  kidsAges: text("kids_ages"),
  payoutMethod: text("payout_method"),
  splitPercent: real("split_percent"),
  monthlyGoalCents: integer("monthly_goal_cents"),
  driveFolderId: text("drive_folder_id"),
  initials: text("initials").notNull(),
  tiktokStatus: text("tiktok_status").notNull(),
  instagramStatus: text("instagram_status").notNull(),
  facebookStatus: text("facebook_status").notNull(),
  youtubeStatus: text("youtube_status").notNull(),
  emailStatus: text("email_status").notNull(),
  tiktokConnectUrl: text("tiktok_connect_url"),
  instagramConnectUrl: text("instagram_connect_url"),
  facebookConnectUrl: text("facebook_connect_url"),
  youtubeConnectUrl: text("youtube_connect_url"),
  listNote: text("list_note"),
  gmailRefreshToken: text("gmail_refresh_token"),
  gmailEmail: text("gmail_email"),
  gmailConnectedAt: text("gmail_connected_at"),
  gmailReconnectReason: text("gmail_reconnect_reason"),
  driveRefreshToken: text("drive_refresh_token"),
  driveReconnectReason: text("drive_reconnect_reason"),
  emailSetup: text("email_setup"),
  hostedEmailAddress: text("hosted_email_address"),
  signerIsMinor: integer("signer_is_minor", { mode: "boolean" }).notNull().default(false),
  contracted: integer("contracted", { mode: "boolean" }).notNull().default(false),
  /** free for self-serve sign-ups. Existing roster rows stay managed. */
  accountTier: text("account_tier").notNull().default("managed"),
  primaryManagerId: text("primary_manager_id"),
  backupManagerId: text("backup_manager_id"),
  isSeed: integer("is_seed", { mode: "boolean" }).notNull(),
  createdAt: text("created_at").notNull(),
});

export const creatorOnboarding = sqliteTable("creator_onboarding", {
  creatorId: text("creator_id").primaryKey(),
  botName: text("bot_name"),
  niche: text("niche"),
  kidsAges: text("kids_ages"),
  contentStyle: text("content_style"),
  rates: text("rates"),
  favoriteBrands: text("favorite_brands"),
  platformsJson: text("platforms_json").notNull(),
  finishedAt: text("finished_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const managers = sqliteTable("managers", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  canApproveEmail: integer("can_approve_email", { mode: "boolean" }).notNull().default(true),
  canApproveVideo: integer("can_approve_video", { mode: "boolean" }).notNull().default(true),
  canApproveContract: integer("can_approve_contract", { mode: "boolean" }).notNull().default(false),
  canCountersign: integer("can_countersign", { mode: "boolean" }).notNull().default(false),
  canPriceDeals: integer("can_price_deals", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull(),
  deactivatedAt: text("deactivated_at"),
});

export const adminNotifications = sqliteTable("admin_notifications", {
  id: text("id").primaryKey(),
  kind: text("kind").notNull(),
  creatorId: text("creator_id"),
  managerId: text("manager_id"),
  message: text("message").notNull(),
  createdAt: text("created_at").notNull(),
  readAt: text("read_at"),
});

export const deals = sqliteTable("deals", {
  id: text("id").primaryKey(),
  creatorId: text("creator_id").notNull(),
  brand: text("brand").notNull(),
  subtitle: text("subtitle"),
  contact: text("contact"),
  gmailThreadId: text("gmail_thread_id"),
  offerAllocationId: text("offer_allocation_id"),
  reviewStatus: text("review_status").notNull().default("pending"),
  productRequired: integer("product_required", { mode: "boolean" }).notNull().default(true),
  rateReady: integer("rate_ready", { mode: "boolean" }).notNull().default(false),
  rateConfirmedAt: text("rate_confirmed_at"),
  rushRevision: integer("rush_revision", { mode: "boolean" }).notNull().default(false),
  status: text("status").notNull(),
  amountDisplay: text("amount_display"),
  rateLabel: text("rate_label"),
  rateCents: integer("rate_cents"),
  pipelineCents: integer("pipeline_cents"),
  pipelineName: text("pipeline_name"),
  deliverablesJson: text("deliverables_json").notNull(),
  usageRights: text("usage_rights"),
  brief: text("brief"),
  briefUrl: text("brief_url"),
  draftDue: text("draft_due"),
  postDate: text("post_date"),
  paymentTerms: text("payment_terms"),
  visibleToCreator: integer("visible_to_creator", { mode: "boolean" }).notNull(),
  kamronNotes: text("kamron_notes"),
  nextStep: text("next_step"),
  botMessage: text("bot_message"),
  stage: integer("stage"),
  workflowStage: text("workflow_stage"),
  uploadEnabled: integer("upload_enabled", { mode: "boolean" }).notNull(),
  uploadLabel: text("upload_label"),
  chipsJson: text("chips_json").notNull(),
  earningsChipText: text("earnings_chip_text"),
  earningsChipTone: text("earnings_chip_tone"),
  needsCreator: integer("needs_creator", { mode: "boolean" }).notNull(),
  driveFolderId: text("drive_folder_id"),
  sortOrder: integer("sort_order").notNull(),
  isSeed: integer("is_seed", { mode: "boolean" }).notNull(),
  deadlineReview: text("deadline_review").notNull().default("clear"),
  postingFlexible: integer("posting_flexible", { mode: "boolean" }).notNull().default(false),
  expiredAt: text("expired_at"),
  expiryReason: text("expiry_reason"),
  proposedPostDate: text("proposed_post_date"),
  proposedFlexible: integer("proposed_flexible", { mode: "boolean" }).notNull().default(false),
  archivedAt: text("archived_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const drafts = sqliteTable("drafts", {
  id: text("id").primaryKey(),
  dealId: text("deal_id").notNull(),
  version: integer("version").notNull(),
  filename: text("filename"),
  mimeType: text("mime_type"),
  sizeBytes: integer("size_bytes"),
  bytesReceived: integer("bytes_received").notNull(),
  driveFileId: text("drive_file_id"),
  driveFileUrl: text("drive_file_url"),
  driveFolderId: text("drive_folder_id"),
  uploadSessionUrl: text("upload_session_url"),
  status: text("status").notNull(),
  gmailThreadId: text("gmail_thread_id"),
  uploadedAt: text("uploaded_at"),
  mediaStored: integer("media_stored", { mode: "boolean" }).notNull().default(false),
  uploadError: text("upload_error"),
  isSeed: integer("is_seed", { mode: "boolean" }).notNull(),
  createdAt: text("created_at").notNull(),
});

export const revisions = sqliteTable("revisions", {
  id: text("id").primaryKey(),
  dealId: text("deal_id").notNull(),
  draftId: text("draft_id"),
  occurredLabel: text("occurred_label").notNull(),
  occurredAt: text("occurred_at"),
  source: text("source").notNull(),
  summary: text("summary").notNull(),
  emailUrl: text("email_url"),
  sortOrder: integer("sort_order").notNull(),
  isSeed: integer("is_seed", { mode: "boolean" }).notNull(),
  createdAt: text("created_at").notNull(),
});

export const payments = sqliteTable("payments", {
  id: text("id").primaryKey(),
  dealId: text("deal_id").notNull(),
  amountOwedCents: integer("amount_owed_cents"),
  amountLabel: text("amount_label"),
  dueDate: text("due_date"),
  dueLabel: text("due_label"),
  landedDate: text("landed_date"),
  landedAmountCents: integer("landed_amount_cents"),
  creatorSplitPercent: real("creator_split_percent"),
  agencySplitPercent: real("agency_split_percent"),
  creatorPayoutCents: integer("creator_payout_cents"),
  payoutApprovedOn: text("payout_approved_on"),
  paidOutDate: text("paid_out_date"),
  paymentStatus: text("payment_status"),
  isSeed: integer("is_seed", { mode: "boolean" }).notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const inboxItems = sqliteTable("inbox_items", {
  id: text("id").primaryKey(),
  creatorId: text("creator_id").notNull(),
  occurredOn: text("occurred_on").notNull(),
  source: text("source").notNull(),
  amountLabel: text("amount_label").notNull(),
  isSeed: integer("is_seed", { mode: "boolean" }).notNull(),
});

export const analyticsDaily = sqliteTable(
  "analytics_daily",
  {
    id: text("id").primaryKey(),
    creatorId: text("creator_id").notNull(),
    platform: text("platform").notNull(),
    metricDate: text("metric_date").notNull(),
    followers: integer("followers"),
    newFollowers: integer("new_followers"),
    views: integer("views"),
    engagementRate: real("engagement_rate"),
    saves: integer("saves"),
    isExample: integer("is_example", { mode: "boolean" }).notNull(),
    createdAt: text("created_at").notNull(),
  },
  (table) => [uniqueIndex("analytics_daily_key").on(table.creatorId, table.platform, table.metricDate)],
);

export const analyticsPosts = sqliteTable("analytics_posts", {
  id: text("id").primaryKey(),
  creatorId: text("creator_id").notNull(),
  title: text("title").notNull(),
  platform: text("platform").notNull(),
  views: integer("views"),
  saves: integer("saves"),
  isExample: integer("is_example", { mode: "boolean" }).notNull(),
  createdAt: text("created_at").notNull(),
});

export const dealStageEvents = sqliteTable("deal_stage_events", {
  id: text("id").primaryKey(),
  dealId: text("deal_id").notNull(),
  fromStage: text("from_stage"),
  toStage: text("to_stage").notNull(),
  actorEmail: text("actor_email").notNull(),
  actorRole: text("actor_role").notNull(),
  note: text("note"),
  createdAt: text("created_at").notNull(),
});

export const approvalEmails = sqliteTable("approval_emails", {
  id: text("id").primaryKey(),
  dealId: text("deal_id").notNull(),
  gate: text("gate").notNull(),
  status: text("status").notNull(),
  toEmail: text("to_email").notNull(),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  attachmentNote: text("attachment_note"),
  attachmentUrl: text("attachment_url"),
  fromEmail: text("from_email").notNull(),
  gmailThreadId: text("gmail_thread_id"),
  gmailMessageId: text("gmail_message_id"),
  sentAt: text("sent_at"),
  brandContactName: text("brand_contact_name"),
  brandContactEmail: text("brand_contact_email"),
  brandContactCompany: text("brand_contact_company"),
  suggestedCreatorId: text("suggested_creator_id"),
  suggestedPlan: text("suggested_plan"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const approvalEvents = sqliteTable("approval_events", {
  id: text("id").primaryKey(),
  approvalId: text("approval_id").notNull(),
  action: text("action").notNull(),
  actorEmail: text("actor_email").notNull(),
  actorRole: text("actor_role").notNull(),
  subject: text("subject"),
  body: text("body"),
  note: text("note"),
  createdAt: text("created_at").notNull(),
});

export const brandContacts = sqliteTable("brand_contacts", {
  id: text("id").primaryKey(),
  dealId: text("deal_id"),
  approvalId: text("approval_id").notNull().unique(),
  company: text("company").notNull(),
  contactName: text("contact_name"),
  contactEmail: text("contact_email"),
  note: text("note"),
  suggestedCreatorId: text("suggested_creator_id"),
  suggestedPlan: text("suggested_plan"),
  savedBy: text("saved_by").notNull(),
  createdAt: text("created_at").notNull(),
});

export const offerScreenings = sqliteTable("offer_screenings", {
  id: text("id").primaryKey(),
  dealId: text("deal_id").notNull(),
  decision: text("decision").notNull(),
  actorEmail: text("actor_email").notNull(),
  brandEmail: text("brand_email"),
  note: text("note"),
  createdAt: text("created_at").notNull(),
});

export const creatorInterest = sqliteTable("creator_interest", {
  id: text("id").primaryKey(),
  dealId: text("deal_id").notNull(),
  creatorId: text("creator_id").notNull(),
  decision: text("decision").notNull(),
  note: text("note"),
  approvalId: text("approval_id"),
  createdAt: text("created_at").notNull(),
});

export const draftReviews = sqliteTable("draft_reviews", {
  id: text("id").primaryKey(),
  draftId: text("draft_id").notNull(),
  dealId: text("deal_id").notNull(),
  decision: text("decision").notNull(),
  note: text("note"),
  actorEmail: text("actor_email").notNull(),
  approvalId: text("approval_id"),
  createdAt: text("created_at").notNull(),
});

export const creatorNotifications = sqliteTable("creator_notifications", {
  id: text("id").primaryKey(),
  creatorId: text("creator_id").notNull(),
  dealId: text("deal_id"),
  kind: text("kind").notNull(),
  message: text("message").notNull(),
  createdAt: text("created_at").notNull(),
  readAt: text("read_at"),
});

export const contracts = sqliteTable("contracts", {
  id: text("id").primaryKey(),
  dealId: text("deal_id").notNull(),
  version: integer("version").notNull(),
  filename: text("filename").notNull(),
  mimeType: text("mime_type").notNull(),
  sizeBytes: integer("size_bytes"),
  sha256: text("sha256"),
  driveFileId: text("drive_file_id"),
  driveFileUrl: text("drive_file_url"),
  driveFolderId: text("drive_folder_id"),
  source: text("source").notNull(),
  signingFormat: text("signing_format").notNull(),
  countersign: integer("countersign", { mode: "boolean" }).notNull(),
  status: text("status").notNull(),
  uploadedBy: text("uploaded_by").notNull(),
  approvalId: text("approval_id"),
  createdAt: text("created_at").notNull(),
});

export const contractChecks = sqliteTable("contract_checks", {
  id: text("id").primaryKey(),
  contractId: text("contract_id").notNull(),
  item: text("item").notNull(),
  status: text("status").notNull(),
  note: text("note"),
  createdAt: text("created_at").notNull(),
});

export const contractFiles = sqliteTable("contract_files", {
  contractId: text("contract_id").primaryKey(),
  bytesBase64: text("bytes_base64").notNull(),
});

export const contractSignatures = sqliteTable("contract_signatures", {
  id: text("id").primaryKey(),
  contractId: text("contract_id").notNull(),
  dealId: text("deal_id").notNull(),
  version: integer("version").notNull(),
  role: text("role").notNull(),
  status: text("status").notNull(),
  signerName: text("signer_name"),
  signerEmail: text("signer_email"),
  signedAt: text("signed_at"),
  ip: text("ip"),
  userAgent: text("user_agent"),
  documentSha256: text("document_sha256"),
  signatureKind: text("signature_kind"),
  consentEsign: integer("consent_esign", { mode: "boolean" }),
  consentRead: integer("consent_read", { mode: "boolean" }),
  guardian: integer("guardian", { mode: "boolean" }).notNull(),
  signedSha256: text("signed_sha256"),
  signedFilename: text("signed_filename"),
  driveFileId: text("drive_file_id"),
  driveFileUrl: text("drive_file_url"),
  approvalId: text("approval_id"),
  voidedAt: text("voided_at"),
  createdAt: text("created_at").notNull(),
  creatorId: text("creator_id"),
  contractFilename: text("contract_filename"),
  signaturePng: text("signature_png"),
});

export const signatureFiles = sqliteTable("signature_files", {
  signatureId: text("signature_id").primaryKey(),
  bytesBase64: text("bytes_base64").notNull(),
});

export const shipments = sqliteTable("shipments", {
  id: text("id").primaryKey(),
  dealId: text("deal_id").notNull().unique(),
  carrier: text("carrier").notNull(),
  trackingNumber: text("tracking_number").notNull(),
  status: text("status").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  receivedAt: text("received_at"),
});

export const livePosts = sqliteTable("live_posts", {
  id: text("id").primaryKey(),
  dealId: text("deal_id").notNull(),
  platform: text("platform").notNull(),
  url: text("url").notNull(),
  meetsBrief: integer("meets_brief", { mode: "boolean" }),
  confirmedAt: text("confirmed_at"),
  confirmedBy: text("confirmed_by"),
  postedOn: text("posted_on"),
  deliverableLabel: text("deliverable_label"),
  proofKind: text("proof_kind"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const emailCopies = sqliteTable("email_copies", {
  id: text("id").primaryKey(),
  approvalId: text("approval_id").notNull(),
  dealId: text("deal_id").notNull(),
  kind: text("kind").notNull(),
  filename: text("filename").notNull(),
  sha256: text("sha256").notNull(),
  driveFileId: text("drive_file_id"),
  driveFileUrl: text("drive_file_url"),
  driveFolderId: text("drive_folder_id"),
  stored: text("stored").notNull(),
  createdAt: text("created_at").notNull(),
});

export const creatorReportDrafts = sqliteTable(
  "creator_report_drafts",
  {
    id: text("id").primaryKey(),
    creatorId: text("creator_id").notNull(),
    month: text("month").notNull(),
    approvalId: text("approval_id").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (table) => [uniqueIndex("creator_report_drafts_creator_month").on(table.creatorId, table.month)],
);

export const emailCopyFiles = sqliteTable("email_copy_files", {
  copyId: text("copy_id").primaryKey(),
  bytesBase64: text("bytes_base64").notNull(),
});

export const communityChannels = sqliteTable("community_channels", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  kind: text("kind").notNull(),
  createdAt: text("created_at").notNull(),
});

export const communityMembers = sqliteTable("community_members", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  creatorId: text("creator_id"),
  displayName: text("display_name").notNull(),
  role: text("role").notNull(),
  status: text("status").notNull(),
  mutedUntil: text("muted_until"),
  guidelinesAt: text("guidelines_at"),
  lastSeenAt: text("last_seen_at"),
  lastPostAt: text("last_post_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const communityMessages = sqliteTable("community_messages", {
  id: text("id").primaryKey(),
  channelId: text("channel_id").notNull(),
  authorMemberId: text("author_member_id").notNull(),
  authorName: text("author_name").notNull(),
  body: text("body"),
  photoId: text("photo_id"),
  pinned: integer("pinned", { mode: "boolean" }).notNull().default(false),
  held: integer("held", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull(),
  deletedAt: text("deleted_at"),
});

export const communityReactions = sqliteTable("community_reactions", {
  id: text("id").primaryKey(),
  messageId: text("message_id").notNull(),
  memberId: text("member_id").notNull(),
  emoji: text("emoji").notNull(),
  createdAt: text("created_at").notNull(),
});

export const communityReports = sqliteTable("community_reports", {
  id: text("id").primaryKey(),
  messageId: text("message_id").notNull(),
  reporterMemberId: text("reporter_member_id").notNull(),
  status: text("status").notNull(),
  createdAt: text("created_at").notNull(),
  resolvedAt: text("resolved_at"),
  resolvedBy: text("resolved_by"),
});

export const communityAudit = sqliteTable("community_audit", {
  id: text("id").primaryKey(),
  actorName: text("actor_name").notNull(),
  action: text("action").notNull(),
  targetName: text("target_name"),
  messageId: text("message_id"),
  createdAt: text("created_at").notNull(),
});

export const communityPhotos = sqliteTable("community_photos", {
  id: text("id").primaryKey(),
  sha256: text("sha256").notNull(),
  contentType: text("content_type").notNull(),
  bytesBase64: text("bytes_base64"),
  r2Key: text("r2_key"),
  held: integer("held", { mode: "boolean" }).notNull(),
  approved: integer("approved", { mode: "boolean" }),
  createdAt: text("created_at").notNull(),
});

export const communityFilterHits = sqliteTable("community_filter_hits", {
  id: text("id").primaryKey(),
  kind: text("kind").notNull(),
  createdAt: text("created_at").notNull(),
});

export const communitySettings = sqliteTable("community_settings", {
  id: text("id").primaryKey(),
  readOnly: integer("read_only", { mode: "boolean" }).notNull(),
  slowSeconds: integer("slow_seconds").notNull(),
});

export const communityState = sqliteTable("community_state", {
  id: text("id").primaryKey(),
  cursor: text("cursor").notNull(),
});

export const creatorProfiles = sqliteTable("creator_profiles", {
  creatorId: text("creator_id").primaryKey(),
  profileOn: integer("profile_on", { mode: "boolean" }).notNull().default(false),
  displayName: text("display_name"),
  displayNameOn: integer("display_name_on", { mode: "boolean" }).notNull().default(false),
  avatarOn: integer("avatar_on", { mode: "boolean" }).notNull().default(false),
  bio: text("bio"),
  bioOn: integer("bio_on", { mode: "boolean" }).notNull().default(false),
  niches: text("niches"),
  nichesOn: integer("niches_on", { mode: "boolean" }).notNull().default(false),
  handles: text("handles"),
  handlesOn: integer("handles_on", { mode: "boolean" }).notNull().default(false),
  audience: text("audience"),
  audienceOn: integer("audience_on", { mode: "boolean" }).notNull().default(false),
  formats: text("formats"),
  formatsOn: integer("formats_on", { mode: "boolean" }).notNull().default(false),
  askMe: text("ask_me"),
  askMeOn: integer("ask_me_on", { mode: "boolean" }).notNull().default(false),
  collabs: integer("collabs", { mode: "boolean" }).notNull().default(false),
  collabsOn: integer("collabs_on", { mode: "boolean" }).notNull().default(false),
  state: text("state"),
  stateOn: integer("state_on", { mode: "boolean" }).notNull().default(false),
  brands: text("brands"),
  brandsOn: integer("brands_on", { mode: "boolean" }).notNull().default(false),
  childName: text("child_name"),
  childAge: text("child_age"),
  familyOn: integer("family_on", { mode: "boolean" }).notNull().default(false),
  joinedOn: integer("joined_on", { mode: "boolean" }).notNull().default(true),
  coverOn: integer("cover_on", { mode: "boolean" }).notNull().default(false),
  avatarImage: text("avatar_image"),
  avatarMime: text("avatar_mime"),
  avatarFilename: text("avatar_filename"),
  coverImage: text("cover_image"),
  coverMime: text("cover_mime"),
  coverFilename: text("cover_filename"),
  platformsJson: text("platforms_json"),
  platformsOn: integer("platforms_on", { mode: "boolean" }).notNull().default(false),
  pinsJson: text("pins_json"),
  pinsOn: integer("pins_on", { mode: "boolean" }).notNull().default(false),
  snack: text("snack"),
  snackOn: integer("snack_on", { mode: "boolean" }).notNull().default(false),
  loving: text("loving"),
  lovingOn: integer("loving_on", { mode: "boolean" }).notNull().default(false),
  weekend: text("weekend"),
  weekendOn: integer("weekend_on", { mode: "boolean" }).notNull().default(false),
  safetyKinds: text("safety_kinds"),
  photoHold: integer("photo_hold", { mode: "boolean" }).notNull().default(false),
  nicheOther: text("niche_other"),
  avgViewers: integer("avg_viewers"),
  hoursPerWeek: integer("hours_per_week"),
  streamCategories: text("stream_categories"),
  analyticsProof: text("analytics_proof"),
  meetsBar: integer("meets_bar", { mode: "boolean" }).notNull().default(false),
  updatedAt: text("updated_at").notNull(),
});

export const profileAdminLog = sqliteTable("profile_admin_log", {
  id: text("id").primaryKey(),
  creatorId: text("creator_id").notNull(),
  field: text("field").notNull(),
  action: text("action").notNull(),
  reason: text("reason").notNull(),
  actorName: text("actor_name").notNull(),
  createdAt: text("created_at").notNull(),
});

export const deliverableDates = sqliteTable("deliverable_dates", {
  id: text("id").primaryKey(),
  dealId: text("deal_id").notNull(),
  kind: text("kind").notNull(),
  dueOn: text("due_on").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const deliverableNudges = sqliteTable("deliverable_nudges", {
  id: text("id").primaryKey(),
  dealId: text("deal_id").notNull(),
  kind: text("kind").notNull(),
  dueOn: text("due_on").notNull(),
  channel: text("channel").notNull(),
  approvalId: text("approval_id"),
  createdAt: text("created_at").notNull(),
});

export const creatorCalendars = sqliteTable("creator_calendars", {
  creatorId: text("creator_id").primaryKey(),
  connected: integer("connected", { mode: "boolean" }).notNull().default(false),
  refreshToken: text("refresh_token"),
  calendarEmail: text("calendar_email"),
  status: text("status").notNull().default("off"),
  updatedAt: text("updated_at").notNull(),
});

export const brandCrmEntries = sqliteTable("brand_crm_entries", {
  id: text("id").primaryKey(),
  brandKey: text("brand_key").notNull(),
  kind: text("kind").notNull(),
  contactName: text("contact_name"),
  contactEmail: text("contact_email"),
  response: text("response"),
  note: text("note"),
  actorName: text("actor_name").notNull(),
  createdAt: text("created_at").notNull(),
  ratePaidCents: integer("rate_paid_cents"),
  outcome: text("outcome"),
  nextFollowUp: text("next_follow_up"),
  creatorId: text("creator_id"),
  domain: text("domain"),
});

export const usageRights = sqliteTable("usage_rights", {
  id: text("id").primaryKey(),
  dealId: text("deal_id").notNull().unique(),
  startsOn: text("starts_on").notNull(),
  endsOn: text("ends_on"),
  usageType: text("usage_type"),
  territory: text("territory"),
  exclusivityCategory: text("exclusivity_category"),
  exclusivityEndsOn: text("exclusivity_ends_on"),
  tier: text("tier"),
  channelsJson: text("channels_json"),
  perpetualOverride: integer("perpetual_override", { mode: "boolean" }).notNull().default(false),
  renewalFeeCents: integer("renewal_fee_cents"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const usageRenewalDrafts = sqliteTable(
  "usage_renewal_drafts",
  {
    id: text("id").primaryKey(),
    dealId: text("deal_id").notNull(),
    windowEndsOn: text("window_ends_on").notNull(),
    approvalId: text("approval_id").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (table) => [uniqueIndex("usage_renewal_drafts_window").on(table.dealId, table.windowEndsOn)],
);

export const usageRenewalFees = sqliteTable(
  "usage_renewal_fees",
  {
    id: text("id").primaryKey(),
    dealId: text("deal_id").notNull(),
    windowEndsOn: text("window_ends_on").notNull(),
    amountCents: integer("amount_cents").notNull(),
    creatorCents: integer("creator_cents").notNull(),
    agencyCents: integer("agency_cents").notNull(),
    payoutLineId: text("payout_line_id"),
    invoiceId: text("invoice_id"),
    createdAt: text("created_at").notNull(),
  },
  (table) => [uniqueIndex("usage_renewal_fees_window").on(table.dealId, table.windowEndsOn)],
);

export const brandRecapDrafts = sqliteTable(
  "brand_recap_drafts",
  {
    id: text("id").primaryKey(),
    dealId: text("deal_id").notNull(),
    milestone: text("milestone").notNull(),
    goLiveOn: text("go_live_on").notNull(),
    approvalId: text("approval_id").notNull(),
    token: text("token").notNull().unique(),
    nextCampaignNote: text("next_campaign_note"),
    createdAt: text("created_at").notNull(),
  },
  (table) => [uniqueIndex("brand_recap_drafts_deal_milestone").on(table.dealId, table.milestone)],
);

export const brandRecapGoals = sqliteTable("brand_recap_goals", {
  dealId: text("deal_id").primaryKey(),
  goalType: text("goal_type").notNull(),
  targetValue: text("target_value").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const brandRecapSnapshots = sqliteTable("brand_recap_snapshots", {
  id: text("id").primaryKey(),
  dealId: text("deal_id").notNull(),
  postId: text("post_id"),
  window: text("window").notNull(),
  metric: text("metric").notNull(),
  value: text("value").notNull(),
  source: text("source").notNull(),
  createdAt: text("created_at").notNull(),
});

export const mediaKits = sqliteTable("media_kits", {
  creatorId: text("creator_id").primaryKey(),
  slug: text("slug").notNull().unique(),
  published: integer("published", { mode: "boolean" }).notNull().default(false),
  displayName: text("display_name"),
  bio: text("bio"),
  followers: integer("followers"),
  avgViews: integer("avg_views"),
  engagement: text("engagement"),
  niches: text("niches"),
  platformsJson: text("platforms_json"),
  updatedAt: text("updated_at").notNull(),
});

export const dealCategoryOverrides = sqliteTable("deal_category_overrides", {
  dealId: text("deal_id").primaryKey(),
  overridden: integer("overridden", { mode: "boolean" }).notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const draftSafetyFlags = sqliteTable(
  "draft_safety_flags",
  {
    id: text("id").primaryKey(),
    draftId: text("draft_id").notNull(),
    dealId: text("deal_id").notNull(),
    kind: text("kind").notNull(),
    held: integer("held", { mode: "boolean" }).notNull(),
    clearedBy: text("cleared_by"),
    clearedAt: text("cleared_at"),
    createdAt: text("created_at").notNull(),
  },
  (table) => [uniqueIndex("draft_safety_flags_draft_kind").on(table.draftId, table.kind)],
);

export const referralSettings = sqliteTable("referral_settings", {
  id: text("id").primaryKey(),
  perkCents: integer("perk_cents"),
  updatedAt: text("updated_at").notNull(),
});

export const referrals = sqliteTable("referrals", {
  id: text("id").primaryKey(),
  referrerCreatorId: text("referrer_creator_id").notNull(),
  referredName: text("referred_name").notNull(),
  referredEmail: text("referred_email").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
});

export const pushSubscriptions = sqliteTable(
  "push_subscriptions",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    endpoint: text("endpoint").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (table) => [uniqueIndex("push_subscriptions_endpoint").on(table.endpoint)],
);

export const pushNotices = sqliteTable("push_notices", {
  id: text("id").primaryKey(),
  email: text("email").notNull(),
  kind: text("kind").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  status: text("status").notNull(),
  createdAt: text("created_at").notNull(),
});

export const sessions = sqliteTable("sessions", {
  id: text("id").primaryKey(),
  email: text("email").notNull(),
  creatorId: text("creator_id"),
  role: text("role").notNull(),
  createdAt: text("created_at").notNull(),
  expiresAt: text("expires_at").notNull(),
});

export const creatorDealRules = sqliteTable("creator_deal_rules", {
  creatorId: text("creator_id").primaryKey(),
  rulesJson: text("rules_json").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const pricingSettings = sqliteTable("pricing_settings", {
  id: text("id").primaryKey(),
  minAgencyProfitCents: integer("min_agency_profit_cents").notNull(),
  catalogJson: text("catalog_json").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const campaigns = sqliteTable("campaigns", {
  id: text("id").primaryKey(),
  brand: text("brand").notNull(),
  name: text("name").notNull(),
  budgetCents: integer("budget_cents").notNull(),
  nichesJson: text("niches_json").notNull(),
  platformsJson: text("platforms_json").notNull(),
  deliverablesJson: text("deliverables_json").notNull(),
  slots: integer("slots").notNull(),
  startsOn: text("starts_on"),
  endsOn: text("ends_on"),
  status: text("status").notNull(),
  openOutside: integer("open_outside", { mode: "boolean" }).notNull().default(false),
  updatedAt: text("updated_at").notNull(),
  contactName: text("contact_name"),
  contactEmail: text("contact_email"),
  offerFlag: text("offer_flag"),
  nextFollowUp: text("next_follow_up"),
  kind: text("kind").notNull().default("campaign"),
  goalType: text("goal_type"),
  goalTarget: text("goal_target"),
});

export const campaignAllocations = sqliteTable("campaign_allocations", {
  id: text("id").primaryKey(),
  campaignId: text("campaign_id").notNull(),
  creatorId: text("creator_id"),
  prospectId: text("prospect_id"),
  amountCents: integer("amount_cents").notNull(),
  createdAt: text("created_at").notNull(),
  response: text("response"),
  question: text("question"),
  respondedAt: text("responded_at"),
});

export const prospects = sqliteTable("prospects", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  nichesJson: text("niches_json").notNull(),
  notes: text("notes"),
  convertedCreatorId: text("converted_creator_id"),
  createdAt: text("created_at").notNull(),
});

export const outsideOffers = sqliteTable("outside_offers", {
  id: text("id").primaryKey(),
  campaignId: text("campaign_id").notNull(),
  prospectId: text("prospect_id").notNull(),
  amountCents: integer("amount_cents").notNull(),
  status: text("status").notNull(),
  approvalId: text("approval_id"),
  createdAt: text("created_at").notNull(),
});

export const creatorRankSettings = sqliteTable("creator_rank_settings", {
  id: text("id").primaryKey(),
  weightsJson: text("weights_json").notNull(),
  cadence: text("cadence").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const creatorRankInputs = sqliteTable("creator_rank_inputs", {
  creatorId: text("creator_id").primaryKey(),
  inputsJson: text("inputs_json").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const creatorRankHistory = sqliteTable("creator_rank_history", {
  id: text("id").primaryKey(),
  creatorId: text("creator_id").notNull(),
  score: integer("score").notNull(),
  tier: text("tier").notNull(),
  rank: integer("rank").notNull(),
  recordedOn: text("recorded_on").notNull(),
  createdAt: text("created_at").notNull(),
});

export const rankReports = sqliteTable("rank_reports", {
  id: text("id").primaryKey(),
  level: text("level").notNull(),
  subjectId: text("subject_id"),
  title: text("title").notNull(),
  showRanks: integer("show_ranks", { mode: "boolean" }).notNull(),
  token: text("token").notNull().unique(),
  bodyJson: text("body_json").notNull(),
  createdAt: text("created_at").notNull(),
});

export const pods = sqliteTable("pods", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  managerId: text("manager_id").notNull(),
  niche: text("niche").notNull(),
  sizeBand: text("size_band").notNull(),
  channelId: text("channel_id"),
  createdAt: text("created_at").notNull(),
});

export const podMembers = sqliteTable("pod_members", {
  podId: text("pod_id").notNull(),
  creatorId: text("creator_id").notNull(),
});

export const podDates = sqliteTable("pod_dates", {
  id: text("id").primaryKey(),
  podId: text("pod_id").notNull(),
  creatorId: text("creator_id"),
  title: text("title").notNull(),
  onDate: text("on_date").notNull(),
  createdAt: text("created_at").notNull(),
});

export const collabIdeas = sqliteTable("collab_ideas", {
  id: text("id").primaryKey(),
  podId: text("pod_id").notNull(),
  creatorId: text("creator_id").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  partnerId: text("partner_id"),
  status: text("status").notNull(),
  createdAt: text("created_at").notNull(),
});

export const podShoutouts = sqliteTable("pod_shoutouts", {
  id: text("id").primaryKey(),
  podId: text("pod_id").notNull(),
  authorEmail: text("author_email").notNull(),
  body: text("body").notNull(),
  createdAt: text("created_at").notNull(),
});

export const podGoals = sqliteTable("pod_goals", {
  id: text("id").primaryKey(),
  podId: text("pod_id").notNull(),
  title: text("title").notNull(),
  target: integer("target").notNull(),
  progress: integer("progress").notNull(),
  createdAt: text("created_at").notNull(),
});

export const podMetrics = sqliteTable("pod_metrics", {
  id: text("id").primaryKey(),
  podId: text("pod_id").notNull(),
  month: text("month").notNull(),
  followers: integer("followers").notNull(),
  collabPosts: integer("collab_posts").notNull(),
  createdAt: text("created_at").notNull(),
});

export const reinvestmentSettings = sqliteTable("reinvestment_settings", {
  id: text("id").primaryKey(),
  targetPercent: integer("target_percent").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const reinvestmentEntries = sqliteTable("reinvestment_entries", {
  id: text("id").primaryKey(),
  month: text("month").notNull(),
  category: text("category").notNull(),
  amountCents: integer("amount_cents").notNull(),
  note: text("note"),
  createdAt: text("created_at").notNull(),
});

export const benchCreators = sqliteTable("bench_creators", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  slug: text("slug").notNull().unique(),
  nichesJson: text("niches_json").notNull(),
  platformsJson: text("platforms_json").notNull(),
  portfolioJson: text("portfolio_json").notNull(),
  score: integer("score"),
  status: text("status").notNull(),
  creatorId: text("creator_id"),
  createdAt: text("created_at").notNull(),
  promotedAt: text("promoted_at"),
});

export const benchOffers = sqliteTable("bench_offers", {
  id: text("id").primaryKey(),
  campaignId: text("campaign_id").notNull(),
  benchId: text("bench_id").notNull(),
  amountCents: integer("amount_cents").notNull(),
  status: text("status").notNull(),
  approvalId: text("approval_id"),
  feeCents: integer("fee_cents"),
  createdAt: text("created_at").notNull(),
});

export const creatorQuestionnaires = sqliteTable("creator_questionnaires", {
  creatorId: text("creator_id").primaryKey(),
  step: text("step").notNull(),
  answersJson: text("answers_json").notNull(),
  pausedAt: text("paused_at"),
  finishedAt: text("finished_at"),
  updatedAt: text("updated_at").notNull(),
});

export const creatorAccounts = sqliteTable("creator_accounts", {
  creatorId: text("creator_id").primaryKey(),
  plan: text("plan").notNull(),
  aiTier: text("ai_tier").notNull(),
  aiCreditsUsed: integer("ai_credits_used").notNull(),
  addOns: text("add_ons").notNull(),
  emailNotices: integer("email_notices", { mode: "boolean" }).notNull(),
  pushNotices: integer("push_notices", { mode: "boolean" }).notNull(),
  quietHours: integer("quiet_hours", { mode: "boolean" }).notNull(),
  communityVisible: integer("community_visible", { mode: "boolean" }).notNull(),
  stripeCustomerId: text("stripe_customer_id"),
  stripeSubscriptionId: text("stripe_subscription_id"),
  subscriptionStatus: text("subscription_status"),
  subscriptionPlan: text("subscription_plan"),
  subscriptionInterval: text("subscription_interval"),
  subscriptionEventAt: integer("subscription_event_at"),
  updatedAt: text("updated_at").notNull(),
});

export const stripeWebhookEvents = sqliteTable("stripe_webhook_events", {
  id: text("id").primaryKey(),
  type: text("type").notNull(),
  createdAt: text("created_at").notNull(),
});

export const creatorPurchases = sqliteTable("creator_purchases", {
  id: text("id").primaryKey(),
  creatorId: text("creator_id").notNull(),
  offerId: text("offer_id").notNull(),
  priceId: text("price_id").notNull(),
  amountCents: integer("amount_cents").notNull(),
  createdAt: text("created_at").notNull(),
});

export const fulfillmentOrders = sqliteTable("fulfillment_orders", {
  id: text("id").primaryKey(),
  purchaseId: text("purchase_id").notNull().unique(),
  creatorId: text("creator_id").notNull(),
  product: text("product").notNull(),
  status: text("status").notNull(),
  createdAt: text("created_at").notNull(),
  dueOn: text("due_on").notNull(),
  claimedAt: text("claimed_at"),
  deliveredAt: text("delivered_at"),
  deliveryUrl: text("delivery_url"),
  deliveryFilename: text("delivery_filename"),
  deliveryBody: text("delivery_body"),
});

export const brandReplyDrafts = sqliteTable("brand_reply_drafts", {
  dealId: text("deal_id").primaryKey(),
  body: text("body").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const gmailWatches = sqliteTable("gmail_watches", {
  mailbox: text("mailbox").primaryKey(),
  creatorId: text("creator_id").notNull(),
  historyId: text("history_id"),
  expiration: text("expiration"),
  topic: text("topic"),
  updatedAt: text("updated_at").notNull(),
});

export const gmailSeenMessages = sqliteTable("gmail_seen_messages", {
  messageId: text("message_id").primaryKey(),
  mailbox: text("mailbox").notNull(),
  threadId: text("thread_id"),
  createdAt: text("created_at").notNull(),
});

export const agencyMailboxes = sqliteTable("agency_mailboxes", {
  mailbox: text("mailbox").primaryKey(),
  label: text("label").notNull(),
  refreshToken: text("refresh_token"),
  connectedAt: text("connected_at"),
  reconnectReason: text("reconnect_reason"),
});

export const gmailPortalDrafts = sqliteTable(
  "gmail_portal_drafts",
  {
    id: text("id").primaryKey(),
    mailbox: text("mailbox").notNull(),
    threadId: text("thread_id").notNull(),
    gmailDraftId: text("gmail_draft_id"),
    dealId: text("deal_id"),
    createdAt: text("created_at").notNull(),
  },
  (table) => [uniqueIndex("gmail_portal_drafts_thread").on(table.mailbox, table.threadId)],
);

export const platformInvites = sqliteTable("platform_invites", {
  id: text("id").primaryKey(),
  creatorId: text("creator_id").notNull(),
  brand: text("brand").notNull(),
  platform: text("platform").notNull(),
  accountHandle: text("account_handle"),
  actionNeeded: text("action_needed").notNull(),
  deadlineAt: text("deadline_at"),
  doneAt: text("done_at"),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const gmailBridgeThreads = sqliteTable(
  "gmail_bridge_threads",
  {
    id: text("id").primaryKey(),
    creatorId: text("creator_id").notNull(),
    mailbox: text("mailbox").notNull(),
    threadId: text("thread_id").notNull(),
    dealId: text("deal_id"),
    brand: text("brand").notNull(),
    subject: text("subject").notNull(),
    snippet: text("snippet").notNull(),
    fromEmail: text("from_email").notNull(),
    classification: text("classification").notNull(),
    private: integer("private", { mode: "boolean" }).notNull().default(false),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [uniqueIndex("gmail_bridge_threads_creator_thread").on(table.creatorId, table.threadId)],
);

export const gmailBridgeMessages = sqliteTable("gmail_bridge_messages", {
  messageId: text("message_id").primaryKey(),
  threadRowId: text("thread_row_id").notNull(),
  fromEmail: text("from_email").notNull(),
  subject: text("subject").notNull(),
  snippet: text("snippet").notNull(),
  attachmentsJson: text("attachments_json").notNull().default("[]"),
  createdAt: text("created_at").notNull(),
});

export const gmailBridgeAudit = sqliteTable("gmail_bridge_audit", {
  id: text("id").primaryKey(),
  actorEmail: text("actor_email").notNull(),
  actorRole: text("actor_role").notNull(),
  threadRowId: text("thread_row_id").notNull(),
  action: text("action").notNull(),
  createdAt: text("created_at").notNull(),
});

/** One row the first time a creator signs in. Later sign-ins raise login_count. */
export const creatorPortalLogins = sqliteTable("creator_portal_logins", {
  creatorId: text("creator_id").primaryKey(),
  firstLoginAt: text("first_login_at").notNull(),
  loginCount: integer("login_count").notNull(),
});

/** One row when that creator's Gmail bridge starts. The start time is not rewritten. */
export const gmailBridgeStarts = sqliteTable("gmail_bridge_starts", {
  creatorId: text("creator_id").primaryKey(),
  startedAt: text("started_at").notNull(),
  mailbox: text("mailbox").notNull(),
});

export const inboxEvents = sqliteTable("inbox_events", {
  id: text("id").primaryKey(),
  mailbox: text("mailbox").notNull(),
  messageId: text("message_id").notNull().unique(),
  threadId: text("thread_id"),
  dealId: text("deal_id"),
  kind: text("kind").notNull(),
  createdAt: text("created_at").notNull(),
});

export const supportMessages = sqliteTable("support_messages", {
  id: text("id").primaryKey(),
  authorEmail: text("author_email").notNull(),
  authorName: text("author_name").notNull(),
  creatorId: text("creator_id"),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  createdAt: text("created_at").notNull(),
});

export const capabilityGrants = sqliteTable("capability_grants", {
  id: text("id").primaryKey(),
  subjectType: text("subject_type").notNull(),
  subjectId: text("subject_id").notNull(),
  capability: text("capability").notNull(),
  level: text("level").notNull(),
  trainingJson: text("training_json").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const capabilityAudit = sqliteTable("capability_audit", {
  id: text("id").primaryKey(),
  actorEmail: text("actor_email").notNull(),
  actorRole: text("actor_role").notNull(),
  subjectType: text("subject_type"),
  subjectId: text("subject_id"),
  capability: text("capability"),
  action: text("action").notNull(),
  detail: text("detail"),
  createdAt: text("created_at").notNull(),
});

export const capabilityDrafts = sqliteTable("capability_drafts", {
  id: text("id").primaryKey(),
  subjectType: text("subject_type").notNull(),
  subjectId: text("subject_id").notNull(),
  capability: text("capability").notNull(),
  level: text("level").notNull(),
  actorEmail: text("actor_email").notNull(),
  summary: text("summary").notNull(),
  effectJson: text("effect_json").notNull(),
  status: text("status").notNull(),
  reviewedBy: text("reviewed_by"),
  reviewedAt: text("reviewed_at"),
  createdAt: text("created_at").notNull(),
});

export const giftedOffers = sqliteTable("gifted_offers", {
  id: text("id").primaryKey(),
  brand: text("brand").notNull(),
  product: text("product").notNull(),
  photosJson: text("photos_json").notNull(),
  deliverable: text("deliverable").notNull(),
  dueOn: text("due_on").notNull(),
  retailValueCents: integer("retail_value_cents").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
});

export const giftedApplications = sqliteTable("gifted_applications", {
  id: text("id").primaryKey(),
  offerId: text("offer_id").notNull(),
  creatorId: text("creator_id"),
  benchId: text("bench_id"),
  status: text("status").notNull(),
  termsVersion: text("terms_version").notNull(),
  termsAcceptedAt: text("terms_accepted_at").notNull(),
  postUrl: text("post_url"),
  appliedAt: text("applied_at").notNull(),
  approvedAt: text("approved_at"),
  shippedAt: text("shipped_at"),
  deliveredAt: text("delivered_at"),
  postedAt: text("posted_at"),
  overdueAt: text("overdue_at"),
  chargedAt: text("charged_at"),
  amountOwedCents: integer("amount_owed_cents"),
  findersFeeCents: integer("finders_fee_cents"),
  updatedAt: text("updated_at").notNull(),
});

export const creatorApplicationAttempts = sqliteTable("creator_application_attempts", {
  id: text("id").primaryKey(),
  email: text("email").notNull(),
  ip: text("ip").notNull(),
  createdAt: text("created_at").notNull(),
});

export const creatorApplications = sqliteTable("creator_applications", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  handles: text("handles").notNull(),
  followers: text("followers").notNull(),
  niche: text("niche").notNull(),
  rates: text("rates"),
  message: text("message").notNull(),
  status: text("status").notNull(),
  creatorId: text("creator_id"),
  invitedAt: text("invited_at"),
  createdAt: text("created_at").notNull(),
  reviewedAt: text("reviewed_at"),
});

export const botTokens = sqliteTable("bot_tokens", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  tokenHint: text("token_hint").notNull(),
  revealOnce: text("reveal_once"),
  active: integer("active", { mode: "boolean" }).notNull(),
  createdAt: text("created_at").notNull(),
  revokedAt: text("revoked_at"),
});

export const creatorOfferReviews = sqliteTable("creator_offer_reviews", {
  id: text("id").primaryKey(),
  creatorId: text("creator_id").notNull(),
  brand: text("brand").notNull(),
  contactEmail: text("contact_email").notNull(),
  offerLabel: text("offer_label").notNull(),
  summary: text("summary").notNull(),
  decision: text("decision"),
  counterNote: text("counter_note"),
  decidedAt: text("decided_at"),
  reviewMode: text("review_mode"),
  archivedAt: text("archived_at"),
  createdAt: text("created_at").notNull(),
});

export const creatorTasks = sqliteTable("creator_tasks", {
  id: text("id").primaryKey(),
  creatorId: text("creator_id").notNull(),
  dealId: text("deal_id"),
  title: text("title").notNull(),
  detail: text("detail"),
  dueDate: text("due_date"),
  category: text("category").notNull(),
  status: text("status").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const brandCampaignReports = sqliteTable("brand_campaign_reports", {
  id: text("id").primaryKey(),
  token: text("token").notNull().unique(),
  dealId: text("deal_id").notNull(),
  title: text("title").notNull(),
  viewsLabel: text("views_label"),
  engagementLabel: text("engagement_label"),
  clicksLabel: text("clicks_label"),
  commentsLabel: text("comments_label"),
  codesLabel: text("codes_label"),
  contentLinks: text("content_links"),
  createdAt: text("created_at").notNull(),
});

export const creatorShowcases = sqliteTable("creator_showcases", {
  creatorId: text("creator_id").primaryKey(),
  publicOn: integer("public_on", { mode: "boolean" }).notNull().default(false),
  bio: text("bio"),
  photoPath: text("photo_path"),
  updatedAt: text("updated_at").notNull(),
});

export const analyticsSnapshots = sqliteTable(
  "analytics_snapshots",
  {
    id: text("id").primaryKey(),
    creatorId: text("creator_id").notNull(),
    platform: text("platform").notNull(),
    capturedOn: text("captured_on").notNull(),
    source: text("source").notNull(),
    periodKey: text("period_key").notNull().default(""),
    period: text("period"),
    handle: text("handle"),
    benchmark: text("benchmark"),
    updatedLabel: text("updated_label"),
    channelName: text("channel_name"),
    totalAudience: text("total_audience"),
    largestPlatform: text("largest_platform"),
    location: text("location"),
    metricsJson: text("metrics_json").notNull(),
    audienceJson: text("audience_json"),
    clipsJson: text("clips_json"),
    revenueCents: integer("revenue_cents"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [uniqueIndex("analytics_snapshot_key").on(table.creatorId, table.platform, table.capturedOn, table.periodKey)],
);

export const brandInvoices = sqliteTable("brand_invoices", {
  id: text("id").primaryKey(),
  dealId: text("deal_id").notNull().unique(),
  brand: text("brand").notNull(),
  amountCents: integer("amount_cents").notNull(),
  currency: text("currency").notNull().default("usd"),
  netDays: integer("net_days").notNull(),
  issuedOn: text("issued_on").notNull(),
  dueOn: text("due_on").notNull(),
  poNumber: text("po_number"),
  status: text("status").notNull(),
  stripeInvoiceId: text("stripe_invoice_id"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const invoiceReminders = sqliteTable(
  "invoice_reminders",
  {
    id: text("id").primaryKey(),
    invoiceId: text("invoice_id").notNull(),
    kind: text("kind").notNull(),
    dueOn: text("due_on").notNull(),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    status: text("status").notNull(),
    approvedAt: text("approved_at"),
    approvedBy: text("approved_by"),
    sentAt: text("sent_at"),
    createdAt: text("created_at").notNull(),
  },
  (table) => [uniqueIndex("invoice_reminders_invoice_kind").on(table.invoiceId, table.kind)],
);

export const payoutLedger = sqliteTable("payout_ledger", {
  id: text("id").primaryKey(),
  creatorId: text("creator_id").notNull(),
  dealId: text("deal_id"),
  brand: text("brand").notNull(),
  grossCents: integer("gross_cents").notNull(),
  feeCents: integer("fee_cents").notNull(),
  expenseCents: integer("expense_cents").notNull(),
  creatorCents: integer("creator_cents").notNull(),
  agencyCents: integer("agency_cents").notNull(),
  brandPaidOn: text("brand_paid_on"),
  payoutOn: text("payout_on"),
  weekOf: text("week_of"),
  note: text("note"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const creatorW9s = sqliteTable("creator_w9s", {
  id: text("id").primaryKey(),
  creatorId: text("creator_id").notNull(),
  filename: text("filename").notNull(),
  mimeType: text("mime_type").notNull(),
  ciphertext: text("ciphertext").notNull(),
  byteLength: integer("byte_length").notNull(),
  uploadedBy: text("uploaded_by").notNull(),
  createdAt: text("created_at").notNull(),
});

export const pricingWaitlist = sqliteTable("pricing_waitlist", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  createdAt: text("created_at").notNull(),
});

export const brandPipelineCards = sqliteTable("brand_pipeline_cards", {
  id: text("id").primaryKey(),
  sourceKey: text("source_key").notNull().unique(),
  brand: text("brand").notNull(),
  creatorId: text("creator_id"),
  contactEmail: text("contact_email"),
  stage: text("stage").notNull(),
  valueCents: integer("value_cents"),
  nextFollowUp: text("next_follow_up"),
  note: text("note"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const creatorIntake = sqliteTable("creator_intake", {
  id: text("id").primaryKey(),
  applicationId: text("application_id"),
  creatorId: text("creator_id"),
  legalName: text("legal_name"),
  preferredName: text("preferred_name"),
  email: text("email").notNull(),
  phone: text("phone"),
  addressLine1: text("address_line1"),
  addressLine2: text("address_line2"),
  city: text("city"),
  addressState: text("address_state"),
  zip: text("zip"),
  country: text("country"),
  stateOfResidence: text("state_of_residence"),
  nichesJson: text("niches_json").notNull().default("[]"),
  goalsJson: text("goals_json").notNull().default("[]"),
  goalsText: text("goals_text"),
  currentRates: text("current_rates"),
  kidsInContent: integer("kids_in_content", { mode: "boolean" }),
  kidsCount: integer("kids_count"),
  kidsAges: text("kids_ages"),
  familyNotes: text("family_notes"),
  analyticsMode: text("analytics_mode"),
  consentJson: text("consent_json").notNull().default("{}"),
  status: text("status").notNull(),
  submittedAt: text("submitted_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const creatorPlatforms = sqliteTable("creator_platforms", {
  id: text("id").primaryKey(),
  intakeId: text("intake_id").notNull(),
  platform: text("platform").notNull(),
  handle: text("handle").notNull(),
  url: text("url"),
  followers: integer("followers"),
  avgViews: integer("avg_views"),
  capturedAt: text("captured_at"),
  source: text("source").notNull(),
  createdAt: text("created_at").notNull(),
});

export const intakeFiles = sqliteTable("intake_files", {
  id: text("id").primaryKey(),
  intakeId: text("intake_id").notNull(),
  platformId: text("platform_id"),
  filename: text("filename").notNull(),
  contentType: text("content_type").notNull(),
  byteLength: integer("byte_length").notNull(),
  storageKey: text("storage_key").notNull(),
  createdAt: text("created_at").notNull(),
});

export const giftGuideReservations = sqliteTable("gift_guide_reservations", {
  id: text("id").primaryKey(),
  brandCrmId: text("brand_crm_id").notNull(),
  brandContactId: text("brand_contact_id").notNull(),
  approvalId: text("approval_id").notNull(),
  brandName: text("brand_name").notNull(),
  contactName: text("contact_name").notNull(),
  email: text("email").notNull(),
  website: text("website"),
  productName: text("product_name").notNull(),
  productUrl: text("product_url").notNull(),
  retailPriceCents: integer("retail_price_cents").notNull(),
  category: text("category").notNull(),
  packageId: text("package_id").notNull(),
  promoCode: text("promo_code"),
  notes: text("notes"),
  ackPaid: integer("ack_paid", { mode: "boolean" }).notNull(),
  ackApproval: integer("ack_approval", { mode: "boolean" }).notNull(),
  ackKids: integer("ack_kids", { mode: "boolean" }).notNull(),
  ackUpfront: integer("ack_upfront", { mode: "boolean" }).notNull(),
  status: text("status").notNull(),
  createdAt: text("created_at").notNull(),
});

export const feedbackNotes = sqliteTable("feedback_notes", {
  id: text("id").primaryKey(),
  authorEmail: text("author_email"),
  authorName: text("author_name"),
  audience: text("audience").notNull(),
  category: text("category").notNull(),
  rating: integer("rating").notNull(),
  body: text("body").notNull(),
  followUp: integer("follow_up", { mode: "boolean" }).notNull(),
  ip: text("ip").notNull(),
  createdAt: text("created_at").notNull(),
});

export const supportTickets = sqliteTable("support_tickets", {
  id: text("id").primaryKey(),
  requesterEmail: text("requester_email").notNull(),
  requesterName: text("requester_name").notNull(),
  creatorId: text("creator_id"),
  category: text("category").notNull(),
  priority: text("priority").notNull(),
  status: text("status").notNull(),
  subject: text("subject").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const supportTicketReplies = sqliteTable("support_ticket_replies", {
  id: text("id").primaryKey(),
  ticketId: text("ticket_id").notNull(),
  authorEmail: text("author_email").notNull(),
  authorName: text("author_name").notNull(),
  body: text("body").notNull(),
  createdAt: text("created_at").notNull(),
});

export const statusIncidents = sqliteTable("status_incidents", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  state: text("state").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const briefNotices = sqliteTable("brief_notices", {
  id: text("id").primaryKey(),
  source: text("source").notNull(),
  sourceId: text("source_id").notNull(),
  brand: text("brand").notNull(),
  contactName: text("contact_name").notNull(),
  contactEmail: text("contact_email").notNull(),
  program: text("program").notNull(),
  budget: text("budget").notNull(),
  emailStatus: text("email_status").notNull(),
  emailDetail: text("email_detail"),
  createdAt: text("created_at").notNull(),
  deliveredAt: text("delivered_at"),
});

export const commissionCampaigns = sqliteTable("commission_campaigns", {
  id: text("id").primaryKey(),
  brand: text("brand").notNull(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  terms: text("terms").notNull(),
  trackingLink: text("tracking_link"),
  bonus: text("bonus"),
  rateLabel: text("rate_label").notNull(),
  status: text("status").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const commissionCampaignInterest = sqliteTable("commission_campaign_interest", {
  id: text("id").primaryKey(),
  campaignId: text("campaign_id").notNull(),
  creatorId: text("creator_id").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [uniqueIndex("commission_interest_once").on(table.campaignId, table.creatorId)]);

export const promoVisuals = sqliteTable(
  "promo_visuals",
  {
    id: text("id").primaryKey(),
    subjectType: text("subject_type").notNull(),
    subjectId: text("subject_id").notNull(),
    productName: text("product_name"),
    productPageUrl: text("product_page_url"),
    ownerImageUrl: text("owner_image_url"),
    websiteImageUrl: text("website_image_url"),
    websiteCheckedAt: text("website_checked_at"),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [uniqueIndex("promo_visuals_subject").on(table.subjectType, table.subjectId)],
);

export const promoImageFiles = sqliteTable("promo_image_files", {
  visualId: text("visual_id").primaryKey(),
  mimeType: text("mime_type").notNull(),
  bytesBase64: text("bytes_base64").notNull(),
});

export const skillLessons = sqliteTable("skill_lessons", {
  id: text("id").primaryKey(),
  topic: text("topic").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  creatorId: text("creator_id"),
  createdBy: text("created_by").notNull(),
  updatedBy: text("updated_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const creatorFiled1099s = sqliteTable("creator_filed_1099s", {
  id: text("id").primaryKey(),
  creatorId: text("creator_id").notNull(),
  taxYear: integer("tax_year").notNull(),
  filename: text("filename").notNull(),
  mimeType: text("mime_type").notNull(),
  ciphertext: text("ciphertext").notNull(),
  byteLength: integer("byte_length").notNull(),
  uploadedBy: text("uploaded_by").notNull(),
  createdAt: text("created_at").notNull(),
});

/**
 * Worlds tables stay in D1. Their CREATE statements are still
 * drizzle/0059_office_world.sql, 0060_office_commands.sql, 0061_office_wallets.sql,
 * 0063_office_characters.sql, 0064_game_wallets.sql, 0065_game_bank.sql, and
 * 0066_game_economy.sql. They are not declared here because the app no longer
 * reads them. Do not generate a migration that drops office_* or game_* until
 * the owner says those rows can go. 0062_brand_deposits.sql is brand billing
 * and is unrelated.
 */

/** Owner choice for a brand: deposit before filming, or Net 30 after a paid-on-time deal. */
export const brandBillingTerms = sqliteTable("brand_billing_terms", {
  brandKey: text("brand_key").primaryKey(),
  terms: text("terms").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/** Manual deposit on a paid deal. Gifted deals and Net 30 brands stay not required. */
export const dealDeposits = sqliteTable("deal_deposits", {
  dealId: text("deal_id").primaryKey(),
  status: text("status").notNull(),
  amountCents: integer("amount_cents"),
  invoicedOn: text("invoiced_on"),
  receivedOn: text("received_on"),
  overrideReason: text("override_reason"),
  overrideBy: text("override_by"),
  overrideAt: text("override_at"),
  updatedBy: text("updated_by"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const dealDepositEvents = sqliteTable("deal_deposit_events", {
  id: text("id").primaryKey(),
  dealId: text("deal_id").notNull(),
  action: text("action").notNull(),
  fromStatus: text("from_status"),
  toStatus: text("to_status"),
  reason: text("reason"),
  actorEmail: text("actor_email").notNull(),
  createdAt: text("created_at").notNull(),
});

/** Owner mark for whether a brand paid a deal on time. Used for Net 30 eligibility and the late flag. */
export const dealPaymentTiming = sqliteTable("deal_payment_timing", {
  dealId: text("deal_id").primaryKey(),
  dueOn: text("due_on").notNull(),
  paidOn: text("paid_on").notNull(),
  paidOnTime: integer("paid_on_time", { mode: "boolean" }).notNull(),
  daysLate: integer("days_late").notNull(),
  markedBy: text("marked_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/** One delivered sponsored post. Archive hides it. Rows are not deleted from this log. */
export const sponsoredPosts = sqliteTable("sponsored_posts", {
  id: text("id").primaryKey(),
  brand: text("brand").notNull(),
  creatorId: text("creator_id").notNull(),
  dealId: text("deal_id"),
  campaignId: text("campaign_id"),
  platform: text("platform").notNull(),
  postUrl: text("post_url").notNull(),
  postedOn: text("posted_on").notNull(),
  deliverableTerms: text("deliverable_terms").notNull(),
  archived: integer("archived", { mode: "boolean" }).notNull().default(false),
  createdBy: text("created_by").notNull(),
  createdByName: text("created_by_name").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/** One checkpoint for a sponsored post. A later window is another row, not a new column. */
export const sponsoredPostSnapshots = sqliteTable(
  "sponsored_post_snapshots",
  {
    id: text("id").primaryKey(),
    postId: text("post_id").notNull(),
    checkpoint: text("checkpoint").notNull(),
    /** Views or reach, whichever count the platform showed. */
    views: integer("views"),
    likes: integer("likes"),
    comments: integer("comments"),
    shares: integer("shares"),
    saves: integer("saves"),
    clicks: integer("clicks"),
    promoCodeUses: integer("promo_code_uses"),
    installs: integer("installs"),
    note: text("note"),
    enteredBy: text("entered_by").notNull(),
    enteredByName: text("entered_by_name").notNull(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [uniqueIndex("sponsored_post_snapshots_post_checkpoint").on(table.postId, table.checkpoint)],
);

/** Owner switches, including whether free sign-up requires an invite code. */
export const portalSettings = sqliteTable("portal_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/** One shareable code for a signed creator or a Pro-or-higher member. */
export const signupInviteCodes = sqliteTable("signup_invite_codes", {
  id: text("id").primaryKey(),
  code: text("code").notNull().unique(),
  ownerCreatorId: text("owner_creator_id").notNull(),
  usageCap: integer("usage_cap").notNull(),
  useCount: integer("use_count").notNull().default(0),
  disabledAt: text("disabled_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/** Who referred a free account. One referrer per new account. */
export const signupReferrals = sqliteTable("signup_referrals", {
  id: text("id").primaryKey(),
  codeId: text("code_id").notNull(),
  referrerCreatorId: text("referrer_creator_id").notNull(),
  referredCreatorId: text("referred_creator_id").notNull().unique(),
  createdAt: text("created_at").notNull(),
});

/** Signup and invite-code checks, counted per IP for rate limits. */
export const signupRateEvents = sqliteTable("signup_rate_events", {
  id: text("id").primaryKey(),
  kind: text("kind").notNull(),
  ip: text("ip").notNull(),
  createdAt: text("created_at").notNull(),
});

export const freeOnboarding = sqliteTable("free_onboarding", {
  creatorId: text("creator_id").primaryKey(),
  niche: text("niche"),
  nicheOther: text("niche_other"),
  statNote: text("stat_note"),
  skippedAt: text("skipped_at"),
  finishedAt: text("finished_at"),
  updatedAt: text("updated_at").notNull(),
});

export const creatorPlatformHandles = sqliteTable("creator_platform_handles", {
  id: text("id").primaryKey(),
  creatorId: text("creator_id").notNull(),
  platform: text("platform").notNull(),
  handle: text("handle").notNull(),
  followers: integer("followers"),
  views: integer("views"),
  updatedAt: text("updated_at").notNull(),
});

export const creatorStatUploads = sqliteTable("creator_stat_uploads", {
  id: text("id").primaryKey(),
  creatorId: text("creator_id").notNull(),
  platform: text("platform").notNull(),
  fileName: text("file_name").notNull(),
  contentType: text("content_type").notNull(),
  byteSize: integer("byte_size").notNull(),
  bodyBase64: text("body_base64").notNull(),
  createdAt: text("created_at").notNull(),
});

export const commissionProductRequests = sqliteTable("commission_product_requests", {
  id: text("id").primaryKey(),
  creatorId: text("creator_id").notNull(),
  campaignId: text("campaign_id").notNull(),
  status: text("status").notNull(),
  createdAt: text("created_at").notNull(),
  resolvedAt: text("resolved_at"),
});

export const welcomeChecklists = sqliteTable("welcome_checklists", {
  creatorId: text("creator_id").primaryKey(),
  guideSeenAt: text("guide_seen_at"),
  dismissedAt: text("dismissed_at"),
  updatedAt: text("updated_at").notNull(),
});

export const portalErrors = sqliteTable("portal_errors", {
  id: text("id").primaryKey(),
  ref: text("ref").notNull(),
  route: text("route").notNull(),
  label: text("label").notNull(),
  message: text("message").notNull(),
  createdAt: text("created_at").notNull(),
});

export const emailIntakeMessages = sqliteTable(
  "email_intake_messages",
  {
    id: text("id").primaryKey(),
    recipientAlias: text("recipient_alias").notNull(),
    category: text("category").notNull(),
    sender: text("sender").notNull(),
    senderEmail: text("sender_email").notNull(),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    messageId: text("message_id"),
    dedupeKey: text("dedupe_key").notNull(),
    receivedAt: text("received_at").notNull(),
    status: text("status").notNull().default("unread"),
    replyDraft: text("reply_draft"),
    approvalId: text("approval_id"),
    source: text("source").notNull().default("cloudflare-email-worker"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [uniqueIndex("email_intake_dedupe_key").on(table.dedupeKey)],
);

export const homelabJobs = sqliteTable("homelab_jobs", {
  id: text("id").primaryKey(),
  type: text("type").notNull(),
  status: text("status").notNull(),
  creatorId: text("creator_id").notNull(),
  sourceKey: text("source_key").notNull(),
  sourceUrl: text("source_url"),
  paramsJson: text("params_json").notNull().default("{}"),
  autoPost: integer("auto_post", { mode: "boolean" }).notNull().default(false),
  priority: integer("priority").notNull().default(0),
  maxAttempts: integer("max_attempts").notNull().default(3),
  attempt: integer("attempt").notNull().default(0),
  claimedBy: text("claimed_by"),
  claimedAt: text("claimed_at"),
  leaseExpiresAt: text("lease_expires_at"),
  progressPct: integer("progress_pct"),
  message: text("message"),
  outputKey: text("output_key"),
  outputSha256: text("output_sha256"),
  sizeBytes: integer("size_bytes"),
  scoreReportJson: text("score_report_json"),
  styleUpdateJson: text("style_update_json"),
  error: text("error"),
  hostMetricsJson: text("host_metrics_json"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const homelabReviews = sqliteTable("homelab_reviews", {
  id: text("id").primaryKey(),
  creatorId: text("creator_id").notNull(),
  renderJobId: text("render_job_id").notNull(),
  scoreJobId: text("score_job_id").notNull(),
  sourceKey: text("source_key").notNull(),
  outputKey: text("output_key").notNull(),
  scoreReportJson: text("score_report_json"),
  status: text("status").notNull().default("pending"),
  decision: text("decision"),
  notes: text("notes"),
  rating: integer("rating"),
  tiktokPublishId: text("tiktok_publish_id"),
  autoPost: integer("auto_post", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const homelabStyleProfiles = sqliteTable("homelab_style_profiles", {
  creatorId: text("creator_id").primaryKey(),
  profileJson: text("profile_json").notNull().default("{}"),
  updatedAt: text("updated_at").notNull(),
});

export const homelabWorkers = sqliteTable("homelab_workers", {
  workerId: text("worker_id").primaryKey(),
  lastSeenAt: text("last_seen_at").notNull(),
  backpressure: integer("backpressure", { mode: "boolean" }).notNull().default(false),
  backpressureReason: text("backpressure_reason"),
  acceptTypesJson: text("accept_types_json"),
  claim: integer("claim", { mode: "boolean" }).notNull().default(true),
  maxJobs: integer("max_jobs"),
  hostMetricsJson: text("host_metrics_json"),
});

export const creatorDealLog = sqliteTable("creator_deal_log", {
  id: text("id").primaryKey(),
  creatorId: text("creator_id").notNull(),
  brand: text("brand").notNull(),
  title: text("title"),
  stage: text("stage").notNull(),
  amountDisplay: text("amount_display"),
  contact: text("contact"),
  deliverables: text("deliverables"),
  notes: text("notes"),
  dueOn: text("due_on"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const creatorStartChecklists = sqliteTable("creator_start_checklists", {
  creatorId: text("creator_id").primaryKey(),
  w9ReadyAt: text("w9_ready_at"),
  payoutMethod: text("payout_method"),
  payoutReadyAt: text("payout_ready_at"),
  handlesReadyAt: text("handles_ready_at"),
  guidelinesAckedAt: text("guidelines_acked_at"),
  walkthroughDoneAt: text("walkthrough_done_at"),
  readyForDealsAt: text("ready_for_deals_at"),
  updatedAt: text("updated_at").notNull(),
});
