"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { publicOrigin } from "@/lib/portal";
import { safeNext } from "@/lib/org";
import { getT } from "@/lib/i18n/server";
import { recoverySession } from "@/lib/recovery";

const credentials = z.object({ email: z.string().trim().email(), password: z.string().min(8).max(200) });

function back(path: string, next: string, error: string): never {
  const q = new URLSearchParams({ error });
  if (next !== "/app") q.set("next", next);
  redirect(`${path}?${q}`);
}

export async function login(formData: FormData) {
  const t = await getT();
  const next = safeNext(formData.get("next"));
  const parsed = credentials.safeParse({ email: formData.get("email"), password: formData.get("password") });
  if (!parsed.success) back("/login", next, t("auth.err.invalid"));
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) back("/login", next, t("auth.err.wrong"));
  redirect(next);
}

export async function signup(formData: FormData) {
  const t = await getT();
  const next = safeNext(formData.get("next"));
  const parsed = credentials.safeParse({ email: formData.get("email"), password: formData.get("password") });
  if (!parsed.success) back("/signup", next, t("auth.err.invalid"));
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    ...parsed.data,
    options: { emailRedirectTo: `${await publicOrigin()}/auth/callback?next=${encodeURIComponent(next)}` },
  });
  if (error) back("/signup", next, error.message);
  if (data.session) redirect(next === "/app" ? "/onboarding" : next);
  redirect("/login?message=" + encodeURIComponent(t("auth.msg.confirm")));
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

// Always answers the same way, so the form does not reveal which addresses have an account.
export async function requestPasswordReset(formData: FormData) {
  const t = await getT();
  const parsed = z.string().trim().email().max(254).safeParse(formData.get("email"));
  if (!parsed.success) redirect("/forgot-password?error=" + encodeURIComponent(t("fp.err.email")));
  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data, { redirectTo: `${await publicOrigin()}/auth/callback?next=/reset-password` });
  if (error?.code === "over_email_send_rate_limit") redirect("/forgot-password?error=" + encodeURIComponent(t("fp.err.tooMany")));
  redirect("/login?message=" + encodeURIComponent(t("fp.sent")));
}

export async function setNewPassword(formData: FormData) {
  const t = await getT();
  const next = String(formData.get("password") ?? "");
  if (next.length < 8 || next.length > 200) redirect("/reset-password?error=" + encodeURIComponent(t("fp.err.short")));
  if (next !== String(formData.get("confirm") ?? "")) redirect("/reset-password?error=" + encodeURIComponent(t("pf.err.mismatch")));
  const { supabase, ok } = await recoverySession();
  if (!ok) redirect("/forgot-password?error=" + encodeURIComponent(t("fp.err.expired")));
  const { error } = await supabase.auth.updateUser({ password: next });
  if (error) redirect("/reset-password?error=" + encodeURIComponent(t(error.code === "same_password" ? "pf.err.samePassword" : error.code === "weak_password" ? "pf.err.weakPassword" : "pf.err.saveFailed")));
  redirect("/app/settings/profile?msg=passwordChanged");
}
