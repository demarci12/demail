import { NextResponse } from "next/server";
import { cronAuthorized } from "@/lib/cron-auth";
import { withHeartbeat } from "@/lib/cron-heartbeat";
import { runAutomations } from "@/lib/automations/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function handle(request: Request) {
  if (!cronAuthorized(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    return NextResponse.json(await withHeartbeat("automations", runAutomations));
  } catch (e) {
    console.error("Automations tick failed", e instanceof Error ? e.name : "unknown error");
    return NextResponse.json({ error: "automations_failed" }, { status: 500 });
  }
}

// pg_cron posts; a GET works for manual runs.
export const POST = handle;
export const GET = handle;
