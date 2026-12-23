"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/org";
import { createAdminClient } from "@/lib/supabase/admin";
import { blockAddresses, readBlockList } from "@/lib/suppress";
const MAX_AT_ONCE = 5000;
const schema = z.object({
  list: z.string().max(400_000),
  reason: z.string().trim().max(300).optional().transform((v) => v || null),
});
const refuse = (message: string): never => redirect("/app/suppression?error=" + encodeURIComponent(message));

export async function addSuppression(formData: FormData) {
  const { supabase, org, canWrite, canManage } = await getOrgContext();
  if (!canWrite) return refuse("Your role can only view this workspace.");
  const parsed = schema.safeParse({ list: formData.get("list"), reason: formData.get("reason") ?? undefined });
  const found = parsed.success ? readBlockList(parsed.data.list) : null;
  if (!parsed.success || !found || found.emails.length + found.domains.length > MAX_AT_ONCE) return refuse("That list is too long. Add up to 5,000 addresses at a time.");
  const { emails, domains, shared, unreadable } = found;
  if (!emails.length && !domains.length) return refuse(shared.length ? "Whole email providers such as gmail.com cannot be blocked. Add the exact addresses instead." : "Enter a valid email address.");
  // Unblocking a company is for owners and admins, so blocking one is too.
  if (domains.length && !canManage) return refuse("Only owners and admins can block a whole company.");

  const { reason } = parsed.data;
  const result = await blockAddresses(supabase, org.id, emails, { reason, source: "manual" });
  if (result.failed) return refuse("Could not add every address. Try again.");
  if (domains.length) {
    // Members have no right to write this table directly; the role is checked above and the rows are for this workspace only.
    const { error } = await createAdminClient().from("suppressed_domains")
      .upsert(domains.map((domain) => ({ organization_id: org.id, domain, reason, source: "manual" })), { onConflict: "organization_id,domain", ignoreDuplicates: true });
    if (error) return refuse("Could not add every address. Try again.");
  }
  revalidatePath("/app/suppression");
  redirect(`/app/suppression?${new URLSearchParams({ emails: String(emails.length), domains: String(domains.length), skipped: String(shared.length + unreadable.length) })}`);
}
// People already unsubscribed by the block stay unsubscribed, as when an address is removed.
export async function removeBlockedDomain(id: string) {
  const { supabase, org, canManage } = await getOrgContext();
  if (!canManage) redirect("/app/suppression?error=" + encodeURIComponent("Only owners and admins can remove addresses."));
  const { error } = await supabase.from("suppressed_domains").delete().eq("id", id).eq("organization_id", org.id);
  if (error) redirect("/app/suppression?error=" + encodeURIComponent("Could not remove the domain."));
  revalidatePath("/app/suppression");
}
export async function removeSuppression(id: string) {
  const { supabase, org, canManage } = await getOrgContext();
  if (!canManage) redirect("/app/suppression?error=" + encodeURIComponent("Only owners and admins can remove addresses."));
  const { data: row } = await supabase.from("suppressed_recipients").select("email").eq("id", id).eq("organization_id", org.id).maybeSingle();
  const { error } = await supabase.from("suppressed_recipients").delete().eq("id", id).eq("organization_id", org.id);
  if (error) redirect("/app/suppression?error=" + encodeURIComponent("Could not remove the address."));
  revalidatePath("/app/suppression");
  // An existing contact stays unsubscribed until someone allows it on their page, so the list never brings a person back by itself.
  const { data: contact } = row
    ? await supabase.from("contacts").select("id").eq("organization_id", org.id).ilike("email", row.email.replace(/[\\%_]/g, "\\$&")).eq("subscribed", false).maybeSingle()
    : { data: null };
  if (contact) redirect(`/app/suppression?contact=${contact.id}`);
}
