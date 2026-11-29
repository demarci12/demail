import { NextResponse } from "next/server";
import { z } from "zod";
import { pollerAuthorized } from "@/lib/poller-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { runSyncTick } from "@/lib/sync/run";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
// The poller saw new mail: mark that mailbox due and run the normal sync, so every reply rule stays in one place.
export async function POST(request: Request) {
  if (!pollerAuthorized(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = z.object({ mailbox_id: z.string().uuid() }).safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  const admin = createAdminClient();
  const { data: mailbox } = await admin.from("mailboxes").select("id, organization_id").eq("id", body.data.mailbox_id).eq("provider", "smtp").maybeSingle();
  if (!mailbox) return NextResponse.json({ error: "not_found" }, { status: 404 });
  await admin.from("mailbox_sync_state").update({ next_sync_at: new Date().toISOString() }).eq("mailbox_id", mailbox.id).eq("organization_id", mailbox.organization_id);
  try {
    return NextResponse.json(await runSyncTick({ organizationId: mailbox.organization_id, viaPoller: true }));
  } catch {
    return NextResponse.json({ error: "sync_failed" }, { status: 500 });
  }
}
