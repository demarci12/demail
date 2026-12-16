"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/org";
import { cleanText, isHttpsUrl } from "@/lib/input";
import { recordAudit } from "@/lib/audit";
import type { MeetingStatus } from "@/lib/database.types";
import { DURATIONS } from "@/lib/meetings";
import { getT } from "@/lib/i18n/server";

const uuid = z.string().uuid();
const LIST = "/app/deals/meetings";
const OUTCOMES: MeetingStatus[] = ["booked", "completed", "no_show", "canceled"];

// Errors travel as message keys and are translated on the page.
function go(path: string, error: string): never {
  const sep = path.includes("?") ? "&" : "?";
  redirect(`${path}${sep}error=${error}`);
}
function optId(v: FormDataEntryValue | null) {
  const s = String(v ?? "");
  return uuid.safeParse(s).success ? s : null;
}
type Ctx = Awaited<ReturnType<typeof getOrgContext>>;
async function writer(back: string) {
  const ctx = await getOrgContext();
  if (!ctx.canWrite) go(back, "viewer");
  return ctx;
}

async function readMeeting({ supabase, org }: Ctx, formData: FormData) {
  const title = cleanText(formData.get("title"), 200);
  if (!title) return { error: "title" } as const;
  const startRaw = String(formData.get("starts_at") ?? "");
  const start = new Date(startRaw);
  if (!startRaw || Number.isNaN(start.getTime()) || start.getUTCFullYear() < 2000 || start.getUTCFullYear() > 2100) return { error: "start" } as const;
  const minutes = Number(formData.get("duration"));
  const duration = (DURATIONS as readonly number[]).includes(minutes) ? minutes : 30;
  const joinUrl = String(formData.get("join_url") ?? "").trim();
  if (joinUrl && !isHttpsUrl(joinUrl)) return { error: "url" } as const;
  const email = String(formData.get("invitee_email") ?? "").trim().toLowerCase().slice(0, 320);
  if (email && !z.string().email().safeParse(email).success) return { error: "email" } as const;
  // A known contact is linked; any other address is kept on the meeting only.
  const { data: contact } = email
    ? await supabase.from("contacts").select("id").eq("organization_id", org.id).ilike("email", email.replace(/[\\%_]/g, "\\$&")).limit(1).maybeSingle()
    : { data: null };
  const notes = String(formData.get("notes") ?? "").replace(/\r\n/g, "\n").trim().slice(0, 5000) || null;
  return {
    row: {
      title,
      starts_at: start.toISOString(),
      ends_at: new Date(start.getTime() + duration * 60_000).toISOString(),
      invitee_email: email || null,
      invitee_name: cleanText(formData.get("invitee_name"), 120) || null,
      join_url: joinUrl || null,
      location: cleanText(formData.get("location"), 200) || null,
      notes,
      contact_id: contact?.id ?? null,
      campaign_id: optId(formData.get("campaign_id")),
      deal_id: optId(formData.get("deal_id")),
    },
  } as const;
}

export async function createMeeting(formData: FormData) {
  const back = String(formData.get("back") ?? "").startsWith("/app/deals/meetings/new") ? String(formData.get("back")) : `${LIST}/new`;
  const ctx = await writer(back);
  const parsed = await readMeeting(ctx, formData);
  if ("error" in parsed) go(back, parsed.error!);
  const { supabase, org, user } = ctx;
  const { data, error } = await supabase.from("meetings").insert({ ...parsed.row, organization_id: org.id, thread_id: optId(formData.get("thread_id")), created_by: user.id }).select("id").single();
  if (error || !data) go(back, error?.code === "23503" ? "refs" : "save");
  await recordAudit({ orgId: org.id, actor: user.id, action: "meeting.created", targetType: "meeting", targetId: data.id, metadata: { deal_id: parsed.row.deal_id } });
  revalidatePath(LIST);
  redirect(parsed.row.deal_id ? `/app/deals/${parsed.row.deal_id}?msg=${encodeURIComponent((await getT())("mt.created"))}` : `${LIST}/${data.id}?msg=created`);
}

export async function updateMeeting(id: string, formData: FormData) {
  if (!uuid.safeParse(id).success) redirect(LIST);
  const back = `${LIST}/${id}`;
  const ctx = await writer(back);
  const parsed = await readMeeting(ctx, formData);
  if ("error" in parsed) go(back, parsed.error!);
  const { supabase, org, user } = ctx;
  const { data: before } = await supabase.from("meetings").select("starts_at, status").eq("id", id).eq("organization_id", org.id).maybeSingle();
  if (!before) redirect(LIST);
  // Moving a booked meeting to another time is a reschedule, as Warmbly records it.
  const moved = before.starts_at !== parsed.row.starts_at && (before.status === "booked" || before.status === "rescheduled");
  const { error } = await supabase.from("meetings").update({ ...parsed.row, ...(moved ? { status: "rescheduled" as const } : {}) }).eq("id", id).eq("organization_id", org.id);
  if (error) go(back, error.code === "23503" ? "refs" : "save");
  await recordAudit({ orgId: org.id, actor: user.id, action: moved ? "meeting.rescheduled" : "meeting.updated", targetType: "meeting", targetId: id });
  revalidatePath(LIST);
  redirect(`${back}?msg=saved`);
}

export async function setMeetingStatus(id: string, status: MeetingStatus, formData: FormData) {
  if (!uuid.safeParse(id).success || !OUTCOMES.includes(status)) redirect(LIST);
  const back = `${LIST}/${id}`;
  const { supabase, org, user } = await writer(back);
  const reason = status === "canceled" ? cleanText(formData.get("reason"), 500) || null : null;
  const { error } = await supabase.from("meetings").update({ status, canceled_reason: reason }).eq("id", id).eq("organization_id", org.id);
  if (error) go(back, "save");
  await recordAudit({ orgId: org.id, actor: user.id, action: `meeting.${status}`, targetType: "meeting", targetId: id });
  revalidatePath(LIST);
  const next = String(formData.get("next") ?? "");
  redirect(next === "list" ? LIST : `${back}?msg=status`);
}

export async function deleteMeeting(id: string) {
  if (!uuid.safeParse(id).success) redirect(LIST);
  const { supabase, org, user } = await writer(`${LIST}/${id}`);
  const { error } = await supabase.from("meetings").delete().eq("id", id).eq("organization_id", org.id);
  if (error) go(`${LIST}/${id}`, "save");
  await recordAudit({ orgId: org.id, actor: user.id, action: "meeting.deleted", targetType: "meeting", targetId: id });
  revalidatePath(LIST);
  redirect(`${LIST}?msg=deleted`);
}
