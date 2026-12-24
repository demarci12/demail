import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getOrgContext } from "@/lib/org";
import { getT } from "@/lib/i18n/server";
import { LocalTime } from "@/components/ui/local-time";
import { Field, Input, Select } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

async function decide(workspace: string, id: string, email: string, form: FormData) {
  "use server";
  const { supabase, org, canManage } = await getOrgContext();
  const path = "/app/contacts/" + id;
  const decision = form.get("decision");
  const country = String(form.get("country") ?? "").trim().toUpperCase();
  const evidence = String(form.get("evidence") ?? "").trim();
  if (!canManage || org.id !== workspace || (decision !== "allow" && decision !== "withdraw") ||
    (decision === "allow" && (!/^[A-Z]{2}$/.test(country) || !evidence || evidence.length > 160))) {
    redirect(path + "?permission=error");
  }
  const { data, error } = await supabase.rpc("record_campaign_permission", {
    p_org: org.id, p_contact: id, p_email: email, p_decision: decision,
    p_country: decision === "allow" ? country : null, p_evidence: evidence || null,
  });
  if (error || !data) redirect(path + "?permission=error");
  revalidatePath("/app/campaigns", "layout");
  revalidatePath(path);
  redirect(path + "?permission=saved");
}

export async function Permissions({ id, email, notice }: { id: string; email: string; notice?: string }) {
  const { supabase, org, canManage } = await getOrgContext();
  const t = await getT();
  const { data, error } = await supabase.from("contact_permission_events").select("id, decision, country, evidence, created_at")
    .eq("organization_id", org.id).eq("contact_id", id).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(10);
  return <Card className="space-y-3 text-sm">
    <h2 className="font-semibold">{t("pc.history")}</h2>
    {notice && <p role="status">{t(notice === "saved" ? "pc.saved" : "pc.error")}</p>}
    {error ? <p>{t("pc.error")}</p> : !data.length ? <p>{t("pc.empty")}</p> :
      <ol className="divide-y divide-slate-200">{data.map((e) => <li className="flex flex-wrap gap-2 py-2" key={e.id}>
        <LocalTime iso={e.created_at} />
        <strong>{t(e.decision === "allow" ? "pc.allow" : e.decision === "withdraw" ? "pc.withdraw" : e.decision === "address_changed" ? "pc.changed" : "pc.unsub")}</strong>
        <span className="break-all">{e.country} {e.evidence}</span>
      </li>)}</ol>}
    {canManage && !error && <form action={decide.bind(null, org.id, id, email)} className="space-y-3">
      <p className="text-xs text-slate-600">{t("pc.hint")}</p>
      <Field label={t("pc.decision")}><Select name="decision" required defaultValue="">
        <option value="" disabled>{t("pc.choose")}</option>
        <option value="withdraw">{t("pc.withdraw")}</option>
        <option value="allow">{t("pc.allow")}</option>
      </Select></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("origin.country")}><Input name="country" maxLength={2} placeholder="HU" /></Field>
        <Field label={t("origin.reference")}><Input name="evidence" maxLength={160} /></Field>
      </div>
      <Button type="submit" variant="secondary">{t("pc.record")}</Button>
    </form>}
  </Card>;
}
