import { NextResponse } from "next/server";
import { authorizeBot } from "./bot-api";
import { logPortalError } from "./portal-error";

export function botGuard(request: Request) {
  const auth = authorizeBot(request.headers.get("authorization"));
  if (!auth.ok) return NextResponse.json(auth.body, { status: auth.status });
  return null;
}

/** Unexpected failures on a bot or upload route. The client gets a reference, not the raw error. */
export function loggedRouteError(label: string, error: unknown) {
  const ref = logPortalError(label, error);
  return NextResponse.json({ error: "That request could not be finished.", ref }, { status: 500 });
}

export async function readBody(request: Request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}
