import { NextResponse } from "next/server";
import { getDb } from "@/db/getDb";
import { updateDeal } from "@/lib/bot-api";
import { botGuard, loggedRouteError, readBody } from "@/lib/http";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const denied = botGuard(request);
  if (denied) return denied;
  const { id } = await context.params;
  const body = await readBody(request);
  if (!body) return NextResponse.json({ error: "Expected JSON." }, { status: 400 });
  try {
    const db = await getDb();
    const result = await updateDeal(db, id, body);
    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    return loggedRouteError("bot deal update", error);
  }
}
