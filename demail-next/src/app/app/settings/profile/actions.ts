"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/org";
import { validateDisplayName } from "@/lib/input";
import { publicOrigin } from "@/lib/portal";

const PAGE = "/app/settings/profile";
function back(key: string, kind: "msg" | "error" = "msg"): never {
  redirect(`${PAGE}?${kind}=${key}`);
}

export async function saveName(formData: FormData) {
  const { supabase } = await getOrgContext();
  const name = validateDisplayName(formData.get("full_name"), "person", true);
  if (name === null) back("badName", "error");
  const { error } = await supabase.auth.updateUser({ data: { full_name: name } });
  back(error ? "saveFailed" : "nameSaved", error ? "error" : "msg");
}

// The new address is confirmed by link before it replaces the old one.
export async function changeEmail(formData: FormData) {
  const { supabase, user } = await getOrgContext();
  const parsed = z.string().trim().toLowerCase().email().max(254).safeParse(formData.get("email"));
  if (!parsed.success) back("badEmail", "error");
  if (parsed.data === user.email?.toLowerCase()) back("sameEmail", "error");
  const next = encodeURIComponent(`${PAGE}?msg=emailChanged`);
  const { error } = await supabase.auth.updateUser({ email: parsed.data }, { emailRedirectTo: `${await publicOrigin()}/auth/callback?next=${next}` });
  if (error) back(error.code === "email_exists" ? "emailTaken" : error.code === "over_email_send_rate_limit" ? "tooMany" : "saveFailed", "error");
  back("emailSent");
}

const passwords = z.object({ current: z.string().min(1).max(200), next: z.string().min(8).max(200), confirm: z.string() });

// Changing the password asks for the current one, so an unlocked session alone cannot take the account.
export async function changePassword(formData: FormData) {
  const { supabase, user } = await getOrgContext();
  const parsed = passwords.safeParse({ current: formData.get("current"), next: formData.get("new"), confirm: formData.get("confirm") });
  if (!parsed.success) back("badPassword", "error");
  if (parsed.data.next !== parsed.data.confirm) back("mismatch", "error");
  if (!user.email) back("saveFailed", "error");
  const { error: wrong } = await supabase.auth.signInWithPassword({ email: user.email!, password: parsed.data.current });
  if (wrong) back("wrongPassword", "error");
  const { error } = await supabase.auth.updateUser({ password: parsed.data.next });
  if (error) back(error.code === "same_password" ? "samePassword" : error.code === "weak_password" ? "weakPassword" : "saveFailed", "error");
  back("passwordChanged");
}
