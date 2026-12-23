import { NextResponse } from "next/server";
import { cronAuthorized } from "@/lib/cron-auth";
import { withHeartbeat } from "@/lib/cron-heartbeat";
import { runCrmTick } from "@/lib/crm/run";
import { runSalesforceTick } from "@/lib/crm/run-salesforce";
import { runPipedriveTick } from "@/lib/crm/run-pipedrive";
import { runZohoTick } from "@/lib/crm/run-zoho";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
async function handle(request: Request) {
  if (!cronAuthorized(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    // Run all four providers; each claims only its own rows and runs in its own budget window.
    const [hubspot, salesforce, pipedrive, zoho] = await Promise.allSettled([
      withHeartbeat("crm", runCrmTick),
      runSalesforceTick(),
      runPipedriveTick(),
      runZohoTick(),
    ]);
    return NextResponse.json({ hubspot: hubspot.status === "fulfilled" ? hubspot.value : null, salesforce: salesforce.status === "fulfilled" ? salesforce.value : null, pipedrive: pipedrive.status === "fulfilled" ? pipedrive.value : null, zoho: zoho.status === "fulfilled" ? zoho.value : null });
  } catch (e) {
    console.error("crm tick failed", e instanceof Error ? e.name : "unknown error");
    return NextResponse.json({ error: "crm_failed" }, { status: 500 });
  }
}
// pg_cron posts; the Vercel daily cron fallback issues a GET.
export const POST = handle;
export const GET = handle;
