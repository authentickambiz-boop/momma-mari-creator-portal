import { NextResponse } from "next/server";
import { getDb } from "@/db/getDb";
import { listBotOfferReviews, upsertOfferReview } from "@/lib/creator-deal-review";
import { botGuard, loggedRouteError, readBody } from "@/lib/http";

export async function GET(request: Request) {
  const denied = botGuard(request);
  if (denied) return denied;
  try {
    const creator = new URL(request.url).searchParams.get("creator");
    const db = await getDb();
    const result = await listBotOfferReviews(db, creator);
    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    return loggedRouteError("bot offer reviews", error);
  }
}

export async function PUT(request: Request) {
  const denied = botGuard(request);
  if (denied) return denied;
  const body = await readBody(request);
  if (!body) return NextResponse.json({ error: "Expected JSON." }, { status: 400 });
  try {
    const db = await getDb();
    const result = await upsertOfferReview(db, body);
    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    return loggedRouteError("bot offer review write", error);
  }
}
