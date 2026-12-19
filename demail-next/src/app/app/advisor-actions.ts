"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/org";
import { recordAudit } from "@/lib/audit";
import { getAdvisor } from "@/lib/advisor/load";
import { RULES } from "@/lib/advisor/rules";
import { changeKey } from "@/lib/advisor/text";

const target = z.object({ rule: z.enum(RULES), subject: z.string().min(1).max(253) });
const SNOOZE_MS = 7 * 86_400_000;

function done(code: string): never {
  for (const path of ["/app", "/app/mailboxes", "/app/campaigns"]) revalidatePath(path);
  redirect(`/app?advisor=${code}#what-to-fix`);
}

// Findings are recomputed here, so only a problem that exists right now can be hidden or fixed.
async function findOpen(rule: unknown, subject: unknown) {
  const parsed = target.safeParse({ rule, subject });
  if (!parsed.success) return done("error");
  const advisor = await getAdvisor();
  if (!advisor) return done("error");
  const finding = advisor.open.find((f) => f.rule === parsed.data.rule && f.subject === parsed.data.subject);
  return finding ?? done("gone");
}

export async function hideFinding(rule: string, subject: string, mode: "snooze" | "dismiss") {
  const { supabase, org, user, canWrite } = await getOrgContext();
  if (!canWrite) return done("role");
  if (mode !== "snooze" && mode !== "dismiss") return done("error");
  const f = await findOpen(rule, subject);
  const now = new Date();
  const { error } = await supabase.from("advisor_dismissals").upsert({
    organization_id: org.id, rule: f.rule, subject: f.subject, severity: f.severity, created_by: user.id, created_at: now.toISOString(),
    hidden_until: mode === "snooze" ? new Date(now.getTime() + SNOOZE_MS).toISOString() : null,
  }, { onConflict: "organization_id,rule,subject" });
  if (error) return done("error");
  await recordAudit({ orgId: org.id, actor: user.id, action: mode === "snooze" ? "advisor.snoozed" : "advisor.dismissed", targetType: "advisor", metadata: { rule: f.rule, name: f.name } });
  done(mode === "snooze" ? "snoozed" : "dismissed");
}

export async function restoreFinding(rule: string, subject: string) {
  const { supabase, org, user, canWrite } = await getOrgContext();
  if (!canWrite) return done("role");
  const parsed = target.safeParse({ rule, subject });
  if (!parsed.success) return done("error");
  const { data, error } = await supabase.from("advisor_dismissals").delete().eq("organization_id", org.id).eq("rule", parsed.data.rule).eq("subject", parsed.data.subject).select("id");
  if (error) return done("error");
  if (data.length > 0) await recordAudit({ orgId: org.id, actor: user.id, action: "advisor.restored", targetType: "advisor", metadata: { rule: parsed.data.rule } });
  done("restored");
}

export async function applyFinding(rule: string, subject: string, shown: string) {
  const { supabase, org, user, canManage } = await getOrgContext();
  if (!canManage) return done("role");
  const f = await findOpen(rule, subject);
  if (f.changes.length === 0 || changeKey(f.changes) !== shown) return done("changed");
  const now = new Date();
  const after = Object.fromEntries(f.changes.map((c) => [c.field, c.after]));
  // The ramp counts from its start date, so a safer ramp has to begin today.
  let update = supabase.from("mailboxes").update({ ...after, ...(f.rule === "new_mailbox_fast" ? { ramp_started_at: now.toISOString() } : {}) }).eq("organization_id", org.id).eq("id", f.subject);
  for (const c of f.changes) update = update.eq(c.field, c.before);
  const { data, error } = await update.select("id");
  if (error) return done("error");
  if (data.length === 0) return done("changed");
  await recordAudit({ orgId: org.id, actor: user.id, action: "advisor.applied", targetType: "mailbox", targetId: f.subject, metadata: { rule: f.rule, name: f.name, changes: changeKey(f.changes) } });
  if (f.rule === "complaint_rate") {
    // The 30-day rate stays high for a while; a week's rest keeps the cap from being halved again at once.
    await supabase.from("advisor_dismissals").upsert({
      organization_id: org.id, rule: f.rule, subject: f.subject, severity: f.severity, created_by: user.id, created_at: now.toISOString(),
      hidden_until: new Date(now.getTime() + SNOOZE_MS).toISOString(),
    }, { onConflict: "organization_id,rule,subject" });
  }
  done("applied");
}
