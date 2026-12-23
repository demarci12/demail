"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getOrgContext, setOrgCookie } from "@/lib/org";
import { validateDisplayName } from "@/lib/input";
import { publicEnv } from "@/lib/env";
const PATH = "/app/agency";
export type AttachState = { link?: string; error?: string };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NEEDS_OWNER = "A client workspace needs its own owner before it leaves the agency. Invite one in that workspace's Members page first.";
const fail = (message: string): never => redirect(`${PATH}?error=${encodeURIComponent(message)}`);
const done = (message: string): never => {
  revalidatePath("/app", "layout");
  return redirect(`${PATH}?msg=${encodeURIComponent(message)}`);
};
// The database messages are fixed strings, so matching on one picks the sentence shown to the member.
const detachMessage = (message: string) => (message.includes("own owner") ? NEEDS_OWNER : "Only an owner of the client or of its agency can do this.");
export async function turnIntoAgency() {
  const { supabase, org, role, canManage } = await getOrgContext();
  if (!canManage || role !== "owner" || org.agency_id) return fail("Only an owner of a workspace that is not a client can turn it into an agency.");
  const { error } = await supabase.rpc("set_agency_mode", { p_org: org.id, p_on: true });
  if (error) return fail("Only an owner can change this.");
  return done(`${org.name} is now an agency.`);
}
export async function turnOffAgency() {
  const { supabase, org, role, canManage } = await getOrgContext();
  if (!canManage || role !== "owner") return fail("Only an owner can change this.");
  const { error } = await supabase.rpc("set_agency_mode", { p_org: org.id, p_on: false });
  if (error) return fail(error.code === "42501" ? "Only an owner can change this." : "Remove or release every client workspace first.");
  return done("Agency mode is off.");
}
export async function createClientWorkspace(formData: FormData) {
  const { supabase, org, canManage } = await getOrgContext();
  if (!org.is_agency || !canManage) return fail("Only owners and admins of an agency can create client workspaces.");
  const name = validateDisplayName(formData.get("name"), "workspace");
  if (name === null) return fail("Enter a workspace name up to 64 characters with at least one letter or number. Use plain text without links or addresses.");
  const { data, error } = await supabase.rpc("create_client_workspace", { p_agency: org.id, p_name: name });
  if (error || !data) return fail("Could not create the client workspace.");
  return done(`Created ${name}. Open it from the list or the workspace switcher.`);
}
export async function openClient(clientId: string) {
  const ctx = await getOrgContext();
  if (!UUID_RE.test(clientId) || !ctx.orgs.some((o) => o.id === clientId)) return fail("That workspace is not available to you.");
  await setOrgCookie(clientId);
  redirect("/app");
}
export async function releaseClient(clientId: string) {
  const { supabase, org, role, canManage } = await getOrgContext();
  if (!UUID_RE.test(clientId)) return fail("That workspace is not available to you.");
  if (!org.is_agency || !canManage || role !== "owner") return fail("Only an owner of the agency can release a client workspace.");
  const { error } = await supabase.rpc("detach_client_workspace", { p_client: clientId });
  if (error) return fail(detachMessage(error.message));
  return done("The client workspace was released. Its own members keep it, and agency staff no longer reach it.");
}
export async function leaveAgency() {
  const { supabase, org, canManage } = await getOrgContext();
  if (!canManage) return fail(detachMessage("owner"));
  if (!org.agency_id) return fail("This workspace is not managed by an agency.");
  const { error } = await supabase.rpc("detach_client_workspace", { p_client: org.id });
  if (error) return fail(detachMessage(error.message));
  return done("This workspace left the agency. Agency staff no longer reach it.");
}
export async function createAttachInvite(_prev: AttachState, formData: FormData): Promise<AttachState> {
  void formData;
  const { supabase, org, canManage } = await getOrgContext();
  if (!org.is_agency || !canManage) return { error: "Only owners and admins of an agency can invite a workspace." };
  const { data, error } = await supabase.rpc("create_agency_attach_invite", { p_agency: org.id });
  if (error || !data) {
    return { error: error?.message.includes("too many open") ? "Revoke an open invitation first. An agency can have 20 at a time." : "Could not create the invitation." };
  }
  revalidatePath(PATH);
  return { link: `${publicEnv().NEXT_PUBLIC_APP_URL}/agency-invite/${data}` };
}
export async function revokeAttachInvite(id: string) {
  const { supabase, org, canManage } = await getOrgContext();
  if (!UUID_RE.test(id) || !canManage) return fail("Only owners and admins of the agency can revoke an invitation.");
  const { error } = await supabase.from("agency_attach_invites").delete().eq("id", id).eq("organization_id", org.id);
  if (error) return fail("Could not revoke the invitation.");
  return done("The invitation was revoked.");
}
// A blank field means no limit.
const optionalInt = (max: number) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? null : v), z.coerce.number().int().min(1).max(max).nullable());
const poolsSchema = z.object({
  monthly_send_pool: optionalInt(10_000_000),
  monthly_ai_pool: optionalInt(1_000_000),
  share_ai_key: z.boolean(),
});
const capsSchema = z.object({
  monthly_send_cap: optionalInt(10_000_000),
  monthly_ai_cap: optionalInt(1_000_000),
});
export async function saveAgencyPools(formData: FormData) {
  const { supabase, org, canManage } = await getOrgContext();
  if (!org.is_agency || !canManage) return fail("Only owners and admins of an agency can change its shared limits.");
  const parsed = poolsSchema.safeParse({
    monthly_send_pool: formData.get("monthly_send_pool") ?? "",
    monthly_ai_pool: formData.get("monthly_ai_pool") ?? "",
    share_ai_key: formData.get("share_ai_key") === "on",
  });
  if (!parsed.success) return fail("Leave a limit blank for no limit, or enter a whole number: up to 10000000 emails and 1000000 AI calls a month.");
  const { error } = await supabase.from("agency_pools").upsert({ organization_id: org.id, ...parsed.data }, { onConflict: "organization_id" });
  if (error) return fail("Could not save the shared limits.");
  return done("Shared limits saved.");
}
export async function saveClientCaps(clientId: string, formData: FormData) {
  const { supabase, org, canManage } = await getOrgContext();
  if (!UUID_RE.test(clientId)) return fail("That workspace is not available to you.");
  if (!org.is_agency || !canManage) return fail("Only owners and admins of an agency can change client limits.");
  const { data: clients } = await supabase.rpc("agency_clients", { p_agency: org.id });
  if (!(clients ?? []).some((c) => c.id === clientId)) return fail("That workspace is not a client of this agency.");
  const parsed = capsSchema.safeParse({
    monthly_send_cap: formData.get("monthly_send_cap") ?? "",
    monthly_ai_cap: formData.get("monthly_ai_cap") ?? "",
  });
  if (!parsed.success) return fail("Leave a cap blank for no limit, or enter a whole number: up to 10000000 emails and 1000000 AI calls a month.");
  const { error } = await supabase
    .from("agency_client_caps")
    .upsert({ organization_id: clientId, agency_id: org.id, ...parsed.data }, { onConflict: "organization_id,agency_id" });
  if (error) return fail("Could not save the limits for the client workspace.");
  return done("Limits saved for the client workspace.");
}
