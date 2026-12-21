import { NextResponse } from "next/server";
import { cronAuthorized } from "@/lib/cron-auth";
import { withHeartbeat } from "@/lib/cron-heartbeat";
import { runAiTick } from "@/lib/ai/classify";
import { runAutomations } from "@/lib/automations/engine";
import { runFormsTick } from "@/lib/forms/run";
import { runMigrateTick } from "@/lib/migrate/run";
import { runResearchTick } from "@/lib/research/run";
import { runSendTick } from "@/lib/send/run";
import { runSlackTick } from "@/lib/slack/run";
import { runSyncTick } from "@/lib/sync/run";
import { runWarmupTick } from "@/lib/warmup/run";
import { runWebhooks } from "@/lib/webhooks/run";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
// One invocation per minute runs every per-minute lane in parallel; each lane keeps its own heartbeat, and one failing lane never stops the rest.
const LANES = {
  send: runSendTick,
  sync: runSyncTick,
  warmup: runWarmupTick,
  ai: runAiTick,
  forms: runFormsTick,
  webhooks: runWebhooks,
  automations: runAutomations,
  migrate: runMigrateTick,
  slack: runSlackTick,
  research: () => runResearchTick(),
} as const;
async function handle(request: Request) {
  if (!cronAuthorized(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const names = Object.keys(LANES) as (keyof typeof LANES)[];
  const results = await Promise.allSettled(names.map((name) => withHeartbeat<unknown>(name, () => LANES[name]())));
  const out: Record<string, unknown> = {};
  results.forEach((r, i) => {
    if (r.status === "fulfilled") out[names[i]] = r.value;
    else {
      console.error(`${names[i]} tick failed`, r.reason instanceof Error ? r.reason.name : "unknown error");
      out[names[i]] = { error: "failed" };
    }
  });
  return NextResponse.json(out);
}
// pg_cron posts; a GET works for manual runs.
export const POST = handle;
export const GET = handle;
