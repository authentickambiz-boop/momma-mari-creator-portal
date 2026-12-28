import { eq } from "drizzle-orm";
import type { PortalDb } from "@/db";
import { creatorAccounts, creators } from "@/db/schema";
import { stripeLiveEnabled } from "./stripe-billing";
import type { Viewer } from "./types";

const ACTIVE_SUBSCRIPTION = new Set(["active", "trialing"]);
const PAID_TIERS = new Set(["managed", "plus", "pro", "business"]);
const PAID_PLANS = new Set(["plus", "pro", "business", "full access", "full_access"]);

export type HomelabEntitlement = {
  allowed: boolean;
  enforced: boolean;
  plan: string | null;
  accountTier: string | null;
  subscriptionStatus: string | null;
  stripeLive: boolean;
  reason: string;
};

/** When unset, checks stay in stub mode so the studio and tests work before Stripe is reconnected. */
export function homelabEntitlementsEnforced() {
  return process.env.HOMELAB_ENTITLEMENTS_ENFORCED === "true";
}

export async function homelabEntitlementFor(
  db: PortalDb,
  viewer: Viewer | null,
  creatorId: string | null,
): Promise<HomelabEntitlement> {
  const enforced = homelabEntitlementsEnforced();
  const stripeLive = stripeLiveEnabled();
  if (viewer?.role === "admin") {
    return {
      allowed: true,
      enforced,
      plan: "admin",
      accountTier: null,
      subscriptionStatus: null,
      stripeLive,
      reason: "Admin access.",
    };
  }
  const id = creatorId || viewer?.creatorId || null;
  if (!id) {
    return {
      allowed: !enforced,
      enforced,
      plan: null,
      accountTier: null,
      subscriptionStatus: null,
      stripeLive,
      reason: enforced ? "Sign in as a creator to use the home-lab studio." : "Entitlement checks are in stub mode.",
    };
  }
  const creator = (await db.select().from(creators).where(eq(creators.id, id)))[0];
  const account = (await db.select().from(creatorAccounts).where(eq(creatorAccounts.creatorId, id)))[0];
  const accountTier = creator?.accountTier ?? null;
  const plan = account?.subscriptionPlan || account?.plan || accountTier;
  const subscriptionStatus = account?.subscriptionStatus ?? null;
  if (!enforced) {
    return {
      allowed: true,
      enforced: false,
      plan,
      accountTier,
      subscriptionStatus,
      stripeLive,
      reason: "Entitlement checks are in stub mode until HOMELAB_ENTITLEMENTS_ENFORCED=true.",
    };
  }
  const paidTier = Boolean(accountTier && PAID_TIERS.has(accountTier));
  const paidPlan = Boolean(plan && PAID_PLANS.has(plan.toLowerCase()));
  const paidSub = Boolean(subscriptionStatus && ACTIVE_SUBSCRIPTION.has(subscriptionStatus));
  const allowed = paidTier || paidPlan || paidSub;
  return {
    allowed,
    enforced: true,
    plan,
    accountTier,
    subscriptionStatus,
    stripeLive,
    reason: allowed
      ? "Creator plan is entitled to home-lab jobs."
      : "This creator plan is not entitled to home-lab jobs.",
  };
}

export async function requireHomelabEntitlement(db: PortalDb, viewer: Viewer | null, creatorId: string | null) {
  const entitlement = await homelabEntitlementFor(db, viewer, creatorId);
  if (!entitlement.allowed) {
    return { ok: false as const, status: 402, body: { error: entitlement.reason, entitlement } };
  }
  return { ok: true as const, entitlement };
}
