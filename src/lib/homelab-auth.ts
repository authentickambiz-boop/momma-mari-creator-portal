import { NextResponse } from "next/server";
import { getDb } from "@/db/getDb";
import { findCreatorById } from "./queries";
import { assignedCreatorIds, findManagerByEmail } from "./managers";
import { adminDisplayName } from "./authz";
import { safeEqual } from "./format";
import { readCookie } from "./homelab-cookie";
import { readSession, sessionCookieName } from "./session";
import type { Viewer } from "./types";

export type HomelabAuth =
  | { ok: true; kind: "worker" }
  | { ok: true; kind: "portal"; viewer: Viewer }
  | { ok: false; status: 401 | 503; body: { error: string } };

function bearerToken(header: string | null) {
  const match = header?.match(/^Bearer\s+(\S+)\s*$/i);
  return match?.[1] ?? null;
}

export function homelabBridgeSecret() {
  return process.env.HOMELAB_BRIDGE_SECRET?.trim() ?? "";
}

export function authorizeHomelabWorker(header: string | null): HomelabAuth {
  const expected = homelabBridgeSecret();
  if (!expected) {
    return { ok: false, status: 503, body: { error: "HOMELAB_BRIDGE_SECRET is not configured." } };
  }
  const token = bearerToken(header);
  if (!token || !safeEqual(token, expected)) {
    return { ok: false, status: 401, body: { error: "Missing or invalid bearer token." } };
  }
  return { ok: true, kind: "worker" };
}

async function viewerFromRequest(request: Request): Promise<Viewer | null> {
  const raw = readCookie(request.headers.get("cookie"), sessionCookieName());
  if (!raw) return null;
  const db = await getDb();
  const session = await readSession(db, raw);
  if (!session) return null;
  if (session.role === "admin") {
    return { email: session.email, role: "admin", creatorId: null, name: adminDisplayName(), initials: "K" };
  }
  if (session.role === "manager") {
    const manager = await findManagerByEmail(db, session.email);
    if (!manager || !manager.active) return null;
    return {
      email: manager.email,
      role: "manager",
      creatorId: null,
      name: manager.name,
      initials: manager.name.slice(0, 1).toUpperCase(),
      managerId: manager.id,
      permissions: manager.permissions,
      assignedCreatorIds: await assignedCreatorIds(db, manager.id),
    };
  }
  if (!session.creatorId) return null;
  const creator = await findCreatorById(db, session.creatorId);
  if (!creator) return null;
  return {
    email: creator.email,
    role: "creator",
    creatorId: creator.id,
    name: creator.name,
    initials: creator.initials,
  };
}

/** Worker bearer secret, or a signed-in creator/admin portal session. */
export async function authorizeHomelabPortalOrWorker(request: Request): Promise<HomelabAuth> {
  const header = request.headers.get("authorization");
  const token = bearerToken(header);
  const expected = homelabBridgeSecret();
  if (token) {
    if (!expected) {
      return { ok: false, status: 503, body: { error: "HOMELAB_BRIDGE_SECRET is not configured." } };
    }
    if (!safeEqual(token, expected)) {
      return { ok: false, status: 401, body: { error: "Missing or invalid bearer token." } };
    }
    return { ok: true, kind: "worker" };
  }
  const viewer = await viewerFromRequest(request);
  if (viewer && (viewer.role === "creator" || viewer.role === "admin")) {
    return { ok: true, kind: "portal", viewer };
  }
  if (!expected) {
    return { ok: false, status: 503, body: { error: "HOMELAB_BRIDGE_SECRET is not configured." } };
  }
  return { ok: false, status: 401, body: { error: "Missing or invalid bearer token." } };
}

export async function authorizeHomelabReviewer(request: Request): Promise<HomelabAuth> {
  const viewer = await viewerFromRequest(request);
  if (viewer && (viewer.role === "creator" || viewer.role === "admin")) {
    return { ok: true, kind: "portal", viewer };
  }
  const header = request.headers.get("authorization");
  if (bearerToken(header)) return authorizeHomelabWorker(header);
  return { ok: false, status: 401, body: { error: "Sign in required." } };
}

export function homelabDenied(auth: HomelabAuth) {
  if (auth.ok) return null;
  return NextResponse.json(auth.body, { status: auth.status });
}

export function creatorScope(auth: Extract<HomelabAuth, { ok: true }>, requested: string | null) {
  if (auth.kind === "worker") return requested;
  if (auth.viewer.role === "admin") return requested;
  return auth.viewer.creatorId;
}
