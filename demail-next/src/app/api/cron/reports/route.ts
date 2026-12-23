import { NextResponse } from "next/server";
import { cronAuthorized } from "@/lib/cron-auth";
import { withHeartbeat } from "@/lib/cron-heartbeat";
import { runReportsTick } from "@/lib/reports/schedule";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function handle(request: Request) {
  if (!cronAuthorized(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    return NextResponse.json(await withHeartbeat("reports", runReportsTick));
  } catch (e) {
    console.error("reports tick failed", e instanceof Error ? e.name : "unknown error");
    return NextResponse.json({ error: "reports_failed" }, { status: 500 });
  }
}

export const POST = handle;
export const GET = handle;
