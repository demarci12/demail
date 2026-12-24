import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getOrgContext } from "@/lib/org";
import { getT } from "@/lib/i18n/server";
import { recordAudit } from "@/lib/audit";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";

const path = "/app/settings/security";
async function save(form: FormData) {
  "use server";
  const { supabase, org, user, role, canManage } = await getOrgContext();
  if (role !== "owner" || !canManage || form.get("workspace") !== org.id) redirect(path + "?controls=error");
  const countries = [...new Set(String(form.get("countries") ?? "").trim().split(/[,\s]+/).filter(Boolean))];
  if (countries.length > 250 || countries.some((v) => !/^[a-zA-Z]{2}$/.test(v))) redirect(path + "?controls=invalid");
  const values = {
    campaign_hold: form.has("hold"),
    require_campaign_dns: form.has("dns"),
    campaign_countries: countries.map((v) => v.toUpperCase()),
  };
  const { error } = await supabase.from("workspace_security").upsert({
    organization_id: org.id, updated_at: new Date().toISOString(), ...values,
  });
  if (error) redirect(path + "?controls=error");
  await recordAudit({ orgId: org.id, actor: user.id, action: "security.campaign_controls", targetType: "workspace", metadata: { ...values, campaign_countries: values.campaign_countries.join(",") } });
  revalidatePath("/app", "layout");
  redirect(path + "?controls=saved");
}

export async function CampaignControls({ notice }: { notice?: string }) {
  const { supabase, org, role, canManage } = await getOrgContext();
  const t = await getT();
  const { data, error } = await supabase.from("workspace_security")
    .select("campaign_hold,campaign_countries,require_campaign_dns").eq("organization_id", org.id).maybeSingle();
  if (error) return <Card>{t("pc.error")}</Card>;
  return <Card className="space-y-3">
    <h2 className="font-semibold">{t("pc.title")}</h2>
    {notice && <p role="status">{t(notice === "saved" ? "pc.saved" : notice === "invalid" ? "pc.invalid" : "pc.error")}</p>}
    <form action={save}>
      <input type="hidden" name="workspace" value={org.id} />
      <fieldset disabled={role !== "owner" || !canManage} className="space-y-3 text-sm">
        <label className="flex items-center gap-2"><input className="wb-check" type="checkbox" name="hold" defaultChecked={data?.campaign_hold} />{t("pc.hold")}</label>
        <p className="text-xs text-slate-600">{t("pc.holdHelp")}</p>
        <label className="flex items-center gap-2"><input className="wb-check" type="checkbox" name="dns" defaultChecked={data?.require_campaign_dns} />{t("pc.dns")}</label>
        <Field label={t("pc.countries")}><Input name="countries" placeholder="HU, AT" defaultValue={data?.campaign_countries.join(", ")} /></Field>
        <p className="text-xs text-slate-600">{t("pc.scope")}</p>
        {role === "owner" && canManage && <Button type="submit">{t("pc.save")}</Button>}
      </fieldset>
    </form>
  </Card>;
}
