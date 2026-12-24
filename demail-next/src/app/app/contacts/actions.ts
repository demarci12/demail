"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { contactOrigin, type ContactOrigin } from "@/lib/contact-origin";
import { z } from "zod";
import { getT } from "@/lib/i18n/server";
import { getOrgContext } from "@/lib/org";
import { blockAddresses, findBlock } from "@/lib/suppress";
import { recordAudit } from "@/lib/audit";
import { EMAIL_PATTERN, importEmail, mergeDuplicateContacts, readTimezones } from "@/lib/csv";
import { verifyTargets } from "@/lib/verify/run";
import { contactPersonName } from "@/lib/contact-name";
import { applyCustomFields } from "@/lib/custom-fields";
import type { Json } from "@/lib/database.types";
import { validateDisplayName } from "@/lib/input";
import { normalizeTimezone } from "@/lib/timezone";

const text = z.string().trim().max(200).optional().transform((v) => v || null);
const contactSchema = z.object({
  email: z.string().trim().toLowerCase().regex(EMAIL_PATTERN).max(320),
  first_name: contactPersonName.transform((name) => name || null),
  last_name: contactPersonName.transform((name) => name || null),
  company: text,
  phone: text,
  timezone: z.string().max(100).optional().transform((value, ctx) => {
    if (!value?.trim()) return null;
    const name = normalizeTimezone(value);
    if (!name) ctx.addIssue({ code: "custom", message: "timezone" });
    return name;
  }),
});
const VIEW_ONLY = "Your role can only view this workspace.";
const BAD_TIMEZONE = "Unknown timezone. Use a name like Europe/Budapest, or leave it empty.";
const BAD_CONTACT = "Check the email address and use plain-text names of up to 50 characters.";
function problem(error: z.ZodError) {
  return encodeURIComponent(error.issues.every((issue) => issue.path[0] === "timezone") ? BAD_TIMEZONE : BAD_CONTACT);
}

function fields(formData: FormData) {
  return contactSchema.safeParse({
    email: formData.get("email"),
    first_name: formData.get("first_name") ?? undefined,
    last_name: formData.get("last_name") ?? undefined,
    company: formData.get("company") ?? undefined,
    phone: formData.get("phone") ?? undefined,
    timezone: formData.get("timezone") ?? undefined,
  });
}

export async function createContact(formData: FormData) {
  const { supabase, org, canWrite } = await getOrgContext();
  if (!canWrite) redirect("/app/contacts/new?error=" + encodeURIComponent(VIEW_ONLY));
  const parsed = fields(formData);
  if (!parsed.success) redirect("/app/contacts/new?error=" + problem(parsed.error));
  const { data, error } = await supabase.from("contacts").insert({ ...parsed.data, organization_id: org.id, ...((await findBlock(supabase, org.id, parsed.data.email)) && { subscribed: false }) }).select("id").single();
  if (error || !data) redirect("/app/contacts/new?error=" + encodeURIComponent(error?.code === "23505" ? "That email already exists." : "Could not create the contact."));
  revalidatePath("/app/contacts");
  redirect(`/app/contacts/${data.id}`);
}

export async function updateContact(id: string, formData: FormData) {
  const { supabase, org, canWrite } = await getOrgContext();
  if (!canWrite) redirect(`/app/contacts/${id}?error=` + encodeURIComponent(VIEW_ONLY));
  const parsed = fields(formData);
  if (!parsed.success) redirect(`/app/contacts/${id}?error=` + problem(parsed.error));
  const { data: stored } = await supabase.from("contacts").select("custom_fields").eq("id", id).eq("organization_id", org.id).maybeSingle();
  if (!stored) redirect(`/app/contacts/${id}?error=` + encodeURIComponent("Could not save the contact."));
  const custom = applyCustomFields(stored.custom_fields, formData.entries());
  if (!custom) redirect(`/app/contacts/${id}?error=` + encodeURIComponent("Keep each custom field under 1,000 characters."));
  const { error } = await supabase.from("contacts").update({ ...parsed.data, custom_fields: custom as Json, ...((await findBlock(supabase, org.id, parsed.data.email)) && { subscribed: false }) }).eq("id", id).eq("organization_id", org.id);
  if (error) redirect(`/app/contacts/${id}?error=` + encodeURIComponent(error.code === "23505" ? "That email already exists." : "Could not save the contact."));
  revalidatePath("/app/contacts");
  redirect(`/app/contacts/${id}?saved=1`);
}

// The way back for someone blocked by mistake or who asked to hear from you again. Stopped campaigns stay stopped.
export async function allowEmails(id: string) {
  const { supabase, org, canManage } = await getOrgContext();
  const refuse = (message: string): never => redirect(`/app/contacts/${id}?error=` + encodeURIComponent(message));
  if (!canManage) return refuse("Only owners and admins can allow emails again.");
  const { data: contact } = await supabase.from("contacts").select("email").eq("id", id).eq("organization_id", org.id).maybeSingle();
  if (!contact) return refuse("Could not save the contact.");
  if ((await findBlock(supabase, org.id, contact.email))?.kind === "domain") return refuse("This person's whole company is blocked. Remove the company on the Suppression page first.");
  const { error } = await supabase.from("suppressed_recipients").delete().eq("organization_id", org.id).ilike("email", contact.email.replace(/[\\%_]/g, "\\$&"));
  if (error) return refuse("Could not save the contact.");
  const { error: failed } = await supabase.from("contacts").update({ subscribed: true }).eq("id", id).eq("organization_id", org.id);
  if (failed) return refuse("Could not save the contact.");
  revalidatePath("/app/contacts");
  redirect(`/app/contacts/${id}?allowed=1`);
}

export async function deleteContact(id: string) {
  const { supabase, org, canManage } = await getOrgContext();
  if (!canManage) redirect(`/app/contacts/${id}?error=` + encodeURIComponent("Only owners and admins can delete contacts."));
  const { error } = await supabase.from("contacts").delete().eq("id", id).eq("organization_id", org.id);
  if (error) redirect(`/app/contacts/${id}?error=` + encodeURIComponent("Could not delete the contact."));
  revalidatePath("/app/contacts");
  redirect("/app/contacts");
}

export async function createLabel(returnTo: string, formData: FormData) {
  const { supabase, org, canWrite } = await getOrgContext();
  if (!canWrite) redirect("/app/contacts?error=" + encodeURIComponent(VIEW_ONLY));
  const name = String(formData.get("name") ?? "").trim();
  const dest = returnTo.startsWith("/app/") ? returnTo : "/app/contacts";
  const { error } = name ? await supabase.from("labels").insert({ name: name.slice(0, 60), organization_id: org.id }) : { error: null };
  // A label that already exists is what was asked for.
  if (error && error.code !== "23505") redirect(`${dest}${dest.includes("?") ? "&" : "?"}error=${encodeURIComponent("Could not create the label.")}`);
  revalidatePath(dest);
  redirect(dest);
}

export async function setContactLabel(contactId: string, labelId: string, on: boolean) {
  const { supabase, org, canWrite } = await getOrgContext();
  if (!canWrite) redirect(`/app/contacts/${contactId}?error=${encodeURIComponent(VIEW_ONLY)}`);
  // Composite foreign keys reject a label or contact from another organization.
  const { error } = on
    ? await supabase.from("contact_labels").upsert({ contact_id: contactId, label_id: labelId, organization_id: org.id })
    : await supabase.from("contact_labels").delete().eq("contact_id", contactId).eq("label_id", labelId).eq("organization_id", org.id);
  if (error) redirect(`/app/contacts/${contactId}?error=${encodeURIComponent("Could not change the label.")}`);
  revalidatePath(`/app/contacts/${contactId}`);
}

const importSchema = z.array(
  z.object({
    email: z.string().max(320).optional(),
    first_name: z.string().max(200).optional(),
    last_name: z.string().max(200).optional(),
    company: z.string().max(200).optional(),
    phone: z.string().max(200).optional(),
    timezone: z.string().max(200).optional(),
    custom: z.record(z.string().max(100), z.string().max(1000)).optional(),
  }),
).max(50000);

export type ImportResult = { created: number; updated: number; skipped: number; invalid: number; error?: string };

const BATCH = 500;

function chunks<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

// Finds or creates a label for an import, so the imported contacts can be picked as a campaign audience.
export async function importLabel(name: string): Promise<{ id?: string; error?: string }> {
  const { supabase, org, canWrite } = await getOrgContext();
  if (!canWrite) return { error: VIEW_ONLY };
  const clean = name.trim().slice(0, 60);
  if (!clean) return {};
  const { error } = await supabase.from("labels").insert({ name: clean, organization_id: org.id });
  if (error && error.code !== "23505") return { error: "Could not create the label." };
  // Names are unique ignoring case, so an existing "Budapest" is reused for "budapest".
  const { data } = await supabase.from("labels").select("id").eq("organization_id", org.id).ilike("name", clean.replace(/[\\%_]/g, "\\$&")).maybeSingle();
  return data ? { id: data.id } : { error: "Could not create the label." };
}

// Blocks people an imported file marks as unsubscribed.
export async function blockUnsubscribed(emails: unknown): Promise<{ blocked: number; error?: string }> {
  const { supabase, org, canWrite } = await getOrgContext();
  if (!canWrite) return { blocked: 0, error: VIEW_ONLY };
  const parsed = z.array(z.string().max(320)).max(1000).safeParse(emails);
  if (!parsed.success) return { blocked: 0, error: "The file could not be read. Check the column mapping." };
  const wanted = [...new Set(parsed.data.map((e) => importEmail(e)).filter(Boolean))];
  const { blocked, failed } = await blockAddresses(supabase, org.id, wanted, { reason: (await getT())("ci.blockReason"), source: "import" });
  revalidatePath("/app/suppression");
  return failed ? { blocked, error: "Could not block the unsubscribed people. Nobody was imported." } : { blocked };
}

export async function importContacts(rows: unknown, labelId?: string, origin?: ContactOrigin): Promise<ImportResult> {
  const result: ImportResult = { created: 0, updated: 0, skipped: 0, invalid: 0 };
  const { supabase, org, canWrite } = await getOrgContext();
  if (!canWrite) return { ...result, error: VIEW_ONLY };
  const record = contactOrigin.optional().safeParse(origin);
  if (!record.success) return { ...result, error: "Check the source and permission details." };
  const parsed = importSchema.safeParse(rows);
  if (!parsed.success) return { ...result, error: "The file could not be read. Check the column mapping." };
  if (labelId !== undefined && !z.string().uuid().safeParse(labelId).success) return { ...result, error: "Could not create the label." };

  const merged = mergeDuplicateContacts(readTimezones(parsed.data).rows.map((row) => ({
    ...row,
    first_name: validateDisplayName(row.first_name, "person", true) || undefined,
    last_name: validateDisplayName(row.last_name, "person", true) || undefined,
  })));
  result.skipped = merged.skipped;
  const audience = merged.rows.flatMap((row) => {
    const email = importEmail(row.email);
    if (!email) {
      result.invalid++;
      return [];
    }
    return [{ ...row, email }];
  });

  for (const part of chunks(audience, BATCH)) {
    const { data, error } = record.data
      ? await supabase.rpc("import_contact_batch_with_origin", { p_org: org.id, p_rows: part, p_origin: record.data })
      : await supabase.rpc("import_contact_batch", { p_org: org.id, p_rows: part });
    const batch = data?.[0];
    if (error || !batch) return { ...result, error: "Import stopped after a database error. Counts so far are shown." };
    result.created += batch.created;
    result.updated += batch.updated;
    result.skipped += batch.skipped;
    if (labelId) {
      // Composite foreign keys refuse a label from another workspace; suppressed addresses have no contact row to tag.
      const { data: found, error: readError } = await supabase.from("contacts").select("id").eq("organization_id", org.id).in("email", part.map((row) => row.email));
      const tagged = readError ? readError : (await supabase.from("contact_labels").upsert(
        (found ?? []).map((c) => ({ contact_id: c.id, label_id: labelId, organization_id: org.id })), { ignoreDuplicates: true })).error;
      if (tagged) return { ...result, error: "The contacts were imported but could not all be labelled." };
    }
  }
  revalidatePath("/app/contacts");
  return result;
}

// Verifies the caller's own contacts: the ids are read through RLS first, so another workspace's contact is never touched.
export async function verifyContacts(ids: string[]): Promise<{ checked: number; invalid: number; error?: string }> {
  const { supabase, org, canWrite } = await getOrgContext();
  if (!canWrite) return { checked: 0, invalid: 0, error: VIEW_ONLY };
  const list = z.array(z.string().uuid()).max(100).safeParse(ids);
  if (!list.success) return { checked: 0, invalid: 0, error: "Could not read the contact list." };
  const { data } = await supabase.from("contacts").select("id, organization_id, email").eq("organization_id", org.id).in("id", list.data);
  try {
    const out = await verifyTargets(data ?? []);
    revalidatePath("/app/contacts");
    return out;
  } catch {
    return { checked: 0, invalid: 0, error: "Verification failed. Try again." };
  }
}

// Verifies the next slice of this workspace's contacts that have no result yet; the import page calls it until none remain.
export async function verifyPendingContacts(): Promise<{ checked: number; invalid: number; remaining: number; error?: string }> {
  const { supabase, org, canWrite } = await getOrgContext();
  if (!canWrite) return { checked: 0, invalid: 0, remaining: 0, error: VIEW_ONLY };
  const { data } = await supabase.from("contacts").select("id, organization_id, email").eq("organization_id", org.id).is("verify_status", null).order("created_at").limit(50);
  try {
    const out = await verifyTargets(data ?? []);
    const { count } = await supabase.from("contacts").select("id", { count: "exact", head: true }).eq("organization_id", org.id).is("verify_status", null);
    revalidatePath("/app/contacts");
    return { ...out, remaining: count ?? 0 };
  } catch {
    return { checked: 0, invalid: 0, remaining: 0, error: "Verification failed. Try again." };
  }
}

// Stops one contact's emails in one campaign; only an enrollment still sending can be stopped.
export async function stopEnrollment(contactId: string, enrollmentId: string) {
  const { supabase, org, user, canWrite } = await getOrgContext();
  const page = `/app/contacts/${contactId}`;
  if (!z.string().uuid().safeParse(contactId).success || !z.string().uuid().safeParse(enrollmentId).success) redirect("/app/contacts");
  if (!canWrite) redirect(`${page}?error=${encodeURIComponent("You need campaign write access to stop these emails.")}`);
  const { data, error } = await supabase.from("campaign_contacts").update({ status: "stopped", next_send_at: null, stopped_reason: "manual" })
    .eq("id", enrollmentId).eq("contact_id", contactId).eq("organization_id", org.id).eq("status", "active").select("campaign_id").maybeSingle();
  if (error || !data) redirect(`${page}?error=${encodeURIComponent("Could not stop these emails. They may have finished already.")}`);
  await recordAudit({ orgId: org.id, actor: user.id, action: "enrollment.stopped", targetType: "campaign", targetId: data.campaign_id });
  revalidatePath(page);
  redirect(`${page}?saved=1`);
}
