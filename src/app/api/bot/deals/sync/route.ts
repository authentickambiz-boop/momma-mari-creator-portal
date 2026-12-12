import { NextResponse } from "next/server";
import { getDb } from "@/db/getDb";
import { syncDeals } from "@/lib/bot-api";
import { sweepExpiredDeals } from "@/lib/deal-window";
import { botGuard, loggedRouteError, readBody } from "@/lib/http";

export async function POST(request: Request) {
  const denied = botGuard(request);
  if (denied) return denied;
  const body = await readBody(request);
  if (!body) return NextResponse.json({ error: "Expected JSON." }, { status: 400 });
  try {
    const db = await getDb();
    const result = await syncDeals(db, body);
    await sweepExpiredDeals(db);
    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    return loggedRouteError("bot deal sync", error);
  }
}
