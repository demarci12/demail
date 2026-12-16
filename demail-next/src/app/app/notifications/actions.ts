"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/org";
import { NOTIFICATION_CATEGORIES } from "@/lib/notifications";

const PAGE = "/app/notifications";

// Opening a notification marks it read and follows its link, which the database only accepts under /app.
export async function openNotification(id: string) {
  if (!z.string().uuid().safeParse(id).success) redirect(PAGE);
  const { supabase, user, org } = await getOrgContext();
  const { data } = await supabase.from("notifications").select("link, read_at").eq("id", id).eq("user_id", user.id).eq("organization_id", org.id).maybeSingle();
  if (!data) redirect(PAGE);
  if (!data.read_at) await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", id).eq("user_id", user.id);
  revalidatePath("/app", "layout");
  redirect(/^\/app(\/|$)/.test(data.link) ? data.link : PAGE);
}

export async function markAllRead() {
  const { supabase, user, org } = await getOrgContext();
  await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("user_id", user.id).eq("organization_id", org.id).is("read_at", null);
  revalidatePath("/app", "layout");
  redirect(PAGE);
}

export async function clearRead() {
  const { supabase, user, org } = await getOrgContext();
  await supabase.from("notifications").delete().eq("user_id", user.id).eq("organization_id", org.id).not("read_at", "is", null);
  revalidatePath(PAGE);
  redirect(`${PAGE}?msg=cleared`);
}

export async function saveNotificationSettings(formData: FormData) {
  const { supabase, user } = await getOrgContext();
  const on = new Set(formData.getAll("on").map(String));
  const muted = NOTIFICATION_CATEGORIES.filter((c) => !on.has(c));
  const { error } = await supabase.from("notification_settings").upsert({ user_id: user.id, muted }, { onConflict: "user_id" });
  redirect(`${PAGE}?msg=${error ? "settingsError" : "settingsSaved"}`);
}
