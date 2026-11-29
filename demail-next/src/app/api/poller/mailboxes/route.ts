import { NextResponse } from "next/server";
import { pollerAuthorized } from "@/lib/poller-auth";
import { loadServers } from "@/lib/mail/smtp/config";
import { resolvePublicHost } from "@/lib/mail/smtp/hosts";
import { createAdminClient } from "@/lib/supabase/admin";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Lists active IMAP mailboxes for the optional poller, with credentials opened for the poller's memory only.
// The address is resolved and checked here, so the poller connects to a public IP and never to an internal host.
export async function GET(request: Request) {
  if (!pollerAuthorized(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const admin = createAdminClient();
  const { data: boxes } = await admin.from("mailboxes").select("id, organization_id").eq("provider", "smtp").eq("status", "active").limit(500);
  const out: { id: string; host: string; ip: string; port: number; security: string; username: string; password: string }[] = [];
  for (const b of boxes ?? []) {
    try {
      const s = await loadServers(admin, b.id, b.organization_id);
      if (!s.imap) continue;
      const ip = await resolvePublicHost(s.imap.host);
      out.push({ id: b.id, host: s.imap.host, ip, port: s.imap.port, security: s.imap.security, username: s.imap.username, password: s.imap.password });
    } catch {
      // A mailbox that cannot be opened is skipped; the normal sync reports its error.
    }
  }
  return NextResponse.json({ mailboxes: out }, { headers: { "cache-control": "no-store" } });
}
