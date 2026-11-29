import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { cleanText, EMAIL_RE } from "@/lib/input";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({ email: z.string().trim().max(320).regex(EMAIL_RE), first_name: z.string().max(100).optional(), last_name: z.string().max(100).optional(), company: z.string().max(200).optional() });
const sha = (s: string) => createHash("sha256").update(s).digest();

// The URL carries the automation id and a secret; only the secret's SHA-256 is stored. Every failure answers the same 404.
export async function POST(request: Request, ctx: { params: Promise<{ id: string; secret: string }> }) {
  const { id, secret } = await ctx.params;
  const notFound = () => NextResponse.json({ error: "not_found" }, { status: 404 });
  if (!z.string().uuid().safeParse(id).success || secret.length < 20 || secret.length > 100) return notFound();
  const db = createAdminClient();
  const { data: a } = await (db as never as { from: (t: string) => any }) // eslint-disable-line @typescript-eslint/no-explicit-any
    .from("automations")
    .select("id, organization_id, enabled, trigger_type, hook_secret_hash")
    .eq("id", id)
    .maybeSingle();
  const stored = typeof a?.hook_secret_hash === "string" ? Buffer.from(a.hook_secret_hash, "hex") : Buffer.alloc(32);
  const same = timingSafeEqual(sha(secret), stored.length === 32 ? stored : Buffer.alloc(32));
  if (!a || !same || !a.enabled || a.trigger_type !== "inbound_webhook") return notFound();
  const text = await request.text();
  if (text.length > 4096) return NextResponse.json({ error: "too_large" }, { status: 413 });
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }
  const parsed = body.safeParse(json);
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const email = parsed.data.email.toLowerCase();
  const org = a.organization_id as string;
  let { data: contact } = await db.from("contacts").select("id").eq("organization_id", org).ilike("email", email.replace(/[\\%_]/g, "\\$&")).maybeSingle();
  if (!contact) {
    const created = await db
      .from("contacts")
      .insert({ organization_id: org, email, first_name: cleanText(parsed.data.first_name ?? "", 100) || null, last_name: cleanText(parsed.data.last_name ?? "", 100) || null, company: cleanText(parsed.data.company ?? "", 200) || null })
      .select("id")
      .single();
    if (created.error) return NextResponse.json({ error: "failed" }, { status: 500 });
    contact = created.data;
  }
  const { error } = await db.from("automation_events" as never).insert({ organization_id: org, type: "inbound_webhook", contact_id: contact!.id, automation_id: id, payload: {} } as never);
  if (error) return NextResponse.json({ error: "failed" }, { status: 500 });
  return NextResponse.json({ ok: true }, { status: 202 });
}
