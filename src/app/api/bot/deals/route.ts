import { NextResponse } from "next/server";
import { getDb } from "@/db/getDb";
import { listBotDeals, upsertDeal } from "@/lib/bot-api";
import { sweepExpiredDeals } from "@/lib/deal-window";
import { botGuard, loggedRouteError, readBody } from "@/lib/http";

export async function GET(request: Request) {
  const denied = botGuard(request);
  if (denied) return denied;
  try {
    const url = new URL(request.url);
    const db = await getDb();
    await sweepExpiredDeals(db);
    const result = await listBotDeals(db, url.searchParams.get("creator"), url.searchParams.get("window"));
    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    return loggedRouteError("bot deals list", error);
  }
}

export async function PUT(request: Request) {
  const denied = botGuard(request);
  if (denied) return denied;
  const body = await readBody(request);
  if (!body) return NextResponse.json({ error: "Expected JSON." }, { status: 400 });
  try {
    const db = await getDb();
    const result = await upsertDeal(db, body);
    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    return loggedRouteError("bot deal upsert", error);
  }
}
