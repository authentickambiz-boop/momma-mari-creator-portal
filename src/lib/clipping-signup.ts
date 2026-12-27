import { eq } from "drizzle-orm";
import type { PortalDb } from "@/db";
import { approvalEmails, clippingSignupRequests, creators } from "@/db/schema";
import { normalizeEmail, nowIso } from "./format";
import { notifyStaff } from "./managers";
import type { Viewer } from "./types";

export const CLIPPING_PATH = "/clipping";
export const CLIPPING_THANKS_PATH = "/clipping/thanks";

export const CLIPPING_ROLES = ["streamer", "creator", "both"] as const;
export type ClippingRole = (typeof CLIPPING_ROLES)[number];

export const CLIPPING_PLAN_IDS = [
  "one_clip",
  "one_stream",
  "auto",
  "starter",
  "regular",
  "pro",
  "small_day",
  "small_hour",
  "not_sure",
] as const;
export type ClippingPlanId = (typeof CLIPPING_PLAN_IDS)[number];

/** Existing proposed packages. Prices stay proposals. Nothing is charged. */
export const CLIPPING_PROPOSAL_PLANS = [
  {
    id: "one_clip",
    name: "One timestamped clip",
    price: "$30",
    billing: "one time",
    included: "One clip from a moment the streamer timestamps",
    humanReview: false,
    reviewLabel: "AI edit and quality check",
    revisions: "None listed",
  },
  {
    id: "one_stream",
    name: "One stream",
    price: "$99",
    billing: "one time",
    included: "One stream of up to 4 hours, up to 5 clips",
    humanReview: false,
    reviewLabel: "AI edit and quality check",
    revisions: "None listed",
  },
  {
    id: "auto",
    name: "Auto",
    price: "$79",
    billing: "per month",
    included: "1 channel, up to 4 streams, up to 16 hours, up to 20 vertical clips. Delivery target within 48 hours",
    humanReview: false,
    reviewLabel: "AI edit and quality check",
    revisions: "None listed",
  },
  {
    id: "starter",
    name: "Starter",
    price: "$199",
    billing: "per month",
    included: "1 channel, up to 4 streams, up to 16 hours, up to 20 vertical clips. 1 revision round. Delivery target within 48 hours",
    humanReview: true,
    reviewLabel: "A person reviews every clip",
    revisions: "1 revision round",
  },
  {
    id: "regular",
    name: "Regular",
    price: "$349",
    billing: "per month",
    included: "1 channel, up to 8 streams, up to 32 hours, up to 40 vertical clips, plus 1 monthly compilation. 1 revision round. Delivery target within 48 hours",
    humanReview: true,
    reviewLabel: "A person reviews every clip",
    revisions: "1 revision round",
  },
  {
    id: "pro",
    name: "Pro",
    price: "$599",
    billing: "per month",
    included: "Up to 2 channels, up to 12 streams, up to 48 hours, up to 60 vertical clips, plus 2 compilations. 2 revision rounds. Priority delivery target within 24 hours",
    humanReview: true,
    reviewLabel: "A person reviews every clip",
    revisions: "2 revision rounds",
  },
] as const;

export const CLIPPING_EXTRAS = [
  {
    id: "extra_clip",
    name: "Extra reviewed clip",
    price: "$15",
    billing: "each",
    included: "One more clip beyond the plan's clip count. On Starter, Regular, and Pro it gets the same human review as the rest of that plan. On Auto and the two one-time offers it gets the AI edit and the quality check only.",
  },
  {
    id: "extra_hour",
    name: "Extra hour of footage",
    price: "$10",
    billing: "each",
    included: "One more hour of footage beyond the plan's hour limit, agreed before work starts.",
  },
] as const;

export const CLIPPING_EVERY_PLAN_INCLUDES = [
  "1080×1920 clips up to 60 seconds",
  "A facecam and gameplay layout",
  "Captions",
  "The streamer's handle on request",
  "A breakdown of each clip with timestamps and a draft post caption",
  "Delivery to the streamer's Google Drive, once that delivery is set up",
  "The streamer keeps ownership of the content. Nothing is posted to the streamer's social accounts.",
] as const;

/** Kamron floated these. He did not choose between them, and they do not replace the proposal prices. */
export const CLIPPING_SMALL_STREAMER_OPTIONS = [
  {
    id: "small_day",
    name: "About $5 a day",
    price: "$5/day",
    status: "not decided",
    note: "Unconfirmed small-streamer option. Not the live price.",
  },
  {
    id: "small_hour",
    name: "About $5 an hour",
    price: "$5/hour",
    status: "not decided",
    note: "Unconfirmed small-streamer option. Not the live price.",
  },
] as const;

export const CLIPPING_PRICE_NOTE =
  "Every price on this page is a proposal. Nothing is charged. The $5 a day and $5 an hour ideas are not decided.";

export const CLIPPING_REVIEW_NOTE =
  "AI editing is on every tier. A person reviews every clip only on Starter, Regular, and Pro.";

const EMAIL_WINDOW_MS = 24 * 60 * 60 * 1000;
const IP_WINDOW_MS = 60 * 60 * 1000;
const EMAIL_LIMIT = 3;
const IP_LIMIT = 8;

export const CLIPPING_ERRORS = {
  name: "Add your name and a real email.",
  email: "Add your name and a real email.",
  role: "Choose streamer, content creator, or both.",
  rights: "Confirm you have the rights to the footage you would send.",
  creator: "Add a short note on the content you make.",
  plan: "Choose a plan, an undecided small-streamer option, or not sure yet.",
  waiting: "That request is already waiting for review. Nothing was emailed.",
  limit: "Too many requests from that email or this network. Wait and try again. Nothing was emailed.",
} as const;

export type ClippingSignupInput = {
  name: string;
  email: string;
  role: string;
  links: string;
  mainPlatform: string;
  games: string;
  plan: string;
  streamsPerWeek: string;
  streamLength: string;
  creatorNote: string;
  leaveOut: string;
  rights: boolean;
  notes: string;
};

export type ClippingSignupView = {
  id: string;
  name: string;
  email: string;
  role: string;
  links: string | null;
  mainPlatform: string | null;
  games: string | null;
  planInterest: string | null;
  streamsPerWeek: string | null;
  streamLength: string | null;
  creatorNote: string | null;
  leaveOut: string | null;
  rightsConfirmed: boolean;
  notes: string | null;
  status: string;
  accountCreated: boolean;
  paymentTaken: boolean;
  createdAt: string;
};

function clip(value: string, max: number) {
  return value.trim().slice(0, max);
}

function validEmail(email: string) {
  return email.includes("@") && !email.endsWith(".invalid") && !email.startsWith("@") && !email.endsWith("@");
}

export function clippingRoleLabel(role: string) {
  if (role === "streamer") return "Streamer";
  if (role === "creator") return "Content creator";
  if (role === "both") return "Streamer and content creator";
  return role;
}

export function clippingStatusLabel(status: string) {
  if (status === "awaiting_kamron_review") return "Waiting for Kamron to review";
  return status;
}

export function clippingPlanLabel(plan: string | null | undefined) {
  if (!plan) return "Not given";
  if (plan === "not_sure") return "Not sure yet";
  const proposal = CLIPPING_PROPOSAL_PLANS.find((item) => item.id === plan);
  if (proposal) return `${proposal.name} (${proposal.price} proposal)`;
  const small = CLIPPING_SMALL_STREAMER_OPTIONS.find((item) => item.id === plan);
  if (small) return `${small.name} (not decided)`;
  return plan;
}

export function clippingFormNote(code: string | undefined) {
  if (!code) return null;
  if (code in CLIPPING_ERRORS) return CLIPPING_ERRORS[code as keyof typeof CLIPPING_ERRORS];
  return "Check the request and try again. Nothing was emailed, and nothing was charged.";
}

export function clippingFormCode(error: string) {
  const match = (Object.keys(CLIPPING_ERRORS) as (keyof typeof CLIPPING_ERRORS)[])
    .find((code) => CLIPPING_ERRORS[code] === error);
  return match ?? "1";
}

function wantsStreamer(role: ClippingRole) {
  return role === "streamer" || role === "both";
}

function wantsCreator(role: ClippingRole) {
  return role === "creator" || role === "both";
}

/** Saves a signup request. Does not create an account, take payment, or send email. */
export async function submitClippingSignup(
  db: PortalDb,
  input: ClippingSignupInput,
  meta: { ip?: string; honeypot?: string; now?: Date } = {},
) {
  if (meta.honeypot?.trim()) return { ok: true as const, dropped: true as const };
  const name = clip(input.name, 80);
  const email = normalizeEmail(input.email).slice(0, 120);
  if (!name || !validEmail(email)) return { ok: false as const, error: CLIPPING_ERRORS.name };
  if (!(CLIPPING_ROLES as readonly string[]).includes(input.role)) {
    return { ok: false as const, error: CLIPPING_ERRORS.role };
  }
  const role = input.role as ClippingRole;
  const links = clip(input.links, 400);
  const mainPlatform = clip(input.mainPlatform, 80);
  const games = clip(input.games, 160);
  const plan = clip(input.plan, 40);
  const streamsPerWeek = clip(input.streamsPerWeek, 40);
  const streamLength = clip(input.streamLength, 40);
  const creatorNote = clip(input.creatorNote, 1000);
  const leaveOut = clip(input.leaveOut, 400);
  const notes = clip(input.notes, 1000);
  if (wantsStreamer(role) && !input.rights) return { ok: false as const, error: CLIPPING_ERRORS.rights };
  if (wantsCreator(role) && !creatorNote) return { ok: false as const, error: CLIPPING_ERRORS.creator };
  if (wantsStreamer(role) && !(CLIPPING_PLAN_IDS as readonly string[]).includes(plan)) {
    return { ok: false as const, error: CLIPPING_ERRORS.plan };
  }

  const now = meta.now ?? new Date();
  const ip = (meta.ip ?? "unknown").trim().slice(0, 80) || "unknown";
  const rows = await db.select().from(clippingSignupRequests);
  const recentEmail = rows.filter((row) => row.email === email && now.getTime() - Date.parse(row.createdAt) < EMAIL_WINDOW_MS).length;
  if (recentEmail >= EMAIL_LIMIT) return { ok: false as const, error: CLIPPING_ERRORS.limit };
  if (ip !== "unknown") {
    const recentIp = rows.filter((row) => row.ip === ip && now.getTime() - Date.parse(row.createdAt) < IP_WINDOW_MS).length;
    if (recentIp >= IP_LIMIT) return { ok: false as const, error: CLIPPING_ERRORS.limit };
  }
  if (rows.some((row) => row.email === email && row.status === "awaiting_kamron_review")) {
    return { ok: false as const, error: CLIPPING_ERRORS.waiting };
  }

  const beforeApprovals = (await db.select({ id: approvalEmails.id }).from(approvalEmails)).length;
  const beforeCreators = (await db.select({ id: creators.id }).from(creators)).length;
  const id = crypto.randomUUID();
  await db.insert(clippingSignupRequests).values({
    id,
    name,
    email,
    role,
    links: links || null,
    mainPlatform: mainPlatform || null,
    games: games || null,
    planInterest: wantsStreamer(role) ? plan : null,
    streamsPerWeek: wantsStreamer(role) ? streamsPerWeek || null : null,
    streamLength: wantsStreamer(role) ? streamLength || null : null,
    creatorNote: wantsCreator(role) ? creatorNote : null,
    leaveOut: wantsStreamer(role) ? leaveOut || null : null,
    rightsConfirmed: wantsStreamer(role) ? input.rights : false,
    notes: notes || null,
    status: "awaiting_kamron_review",
    accountCreated: false,
    paymentTaken: false,
    ip,
    createdAt: nowIso(),
  });
  const afterApprovals = (await db.select({ id: approvalEmails.id }).from(approvalEmails)).length;
  const afterCreators = (await db.select({ id: creators.id }).from(creators)).length;
  if (afterApprovals !== beforeApprovals || afterCreators !== beforeCreators) {
    return { ok: false as const, error: "That request was not saved. Nothing was emailed, and nothing was charged." };
  }
  await notifyStaff(db, {
    kind: "clipping_signup",
    creatorId: null,
    message: `New clipping signup request from ${name} as ${clippingRoleLabel(role)}. Open Dashboard. Nothing was emailed, no account was created, and nothing was charged.`,
  });
  return { ok: true as const, id };
}

function toView(row: typeof clippingSignupRequests.$inferSelect): ClippingSignupView {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    links: row.links,
    mainPlatform: row.mainPlatform,
    games: row.games,
    planInterest: row.planInterest,
    streamsPerWeek: row.streamsPerWeek,
    streamLength: row.streamLength,
    creatorNote: row.creatorNote,
    leaveOut: row.leaveOut,
    rightsConfirmed: row.rightsConfirmed,
    notes: row.notes,
    status: row.status,
    accountCreated: row.accountCreated,
    paymentTaken: row.paymentTaken,
    createdAt: row.createdAt,
  };
}

export async function listClippingSignupRequests(db: PortalDb, viewer: Viewer) {
  if (viewer.role !== "admin") return [];
  const rows = await db.select().from(clippingSignupRequests);
  return rows
    .map(toView)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
}

export async function clippingSignupById(db: PortalDb, id: string) {
  const rows = await db.select().from(clippingSignupRequests).where(eq(clippingSignupRequests.id, id));
  return rows[0] ? toView(rows[0]) : null;
}
