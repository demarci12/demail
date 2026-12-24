import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getOrgContext } from "@/lib/org";
import { getT } from "@/lib/i18n/server";
import { recordAudit } from "@/lib/audit";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";

const path = "/app/settings/security";
async function changeHold(workspace: string, version: string | null, pause: boolean) {
  "use server";
  const { supabase, org, user, role, canManage } = await getOrgContext();
  if (role !== "owner" || !canManage || workspace !== org.id) redirect(path + "?controls=error");
  const table = supabase.from("workspace_security");
  const update = { campaign_hold: pause, updated_at: new Date().toISOString() };
  // A pause can always be requested. A release must match the specific hold that was reviewed.
  const result = pause
    ? await table.upsert({ organization_id: org.id, ...update }).select("campaign_hold").single()
    : await table.update(update).eq("organization_id", org.id).eq("campaign_hold", true)
      .eq("updated_at", version ?? "").select("campaign_hold").maybeSingle();
  if (result.error) redirect(path + "?controls=error");
  if (result.data?.campaign_hold !== pause) redirect(path + "?controls=stale");
  await recordAudit({ orgId: org.id, actor: user.id, action: "security.campaign_controls", targetType: "workspace", metadata: { campaign_hold: pause } });
  revalidatePath("/app", "layout");
  redirect(path + "?controls=saved");
}

async function save(workspace: string, version: string | null, form: FormData) {
  "use server";
  const { supabase, org, user, role, canManage } = await getOrgContext();
  if (role !== "owner" || !canManage || workspace !== org.id || !form.has("countries")) redirect(path + "?controls=error");
  const codes = String(form.get("countries")).trim().split(/[,\s]+/).filter(Boolean);
  if (codes.some(v => !/^[a-zA-Z]{2}$/.test(v))) redirect(path + "?controls=invalid");
  const countries = [...new Set(codes.map(v => v.toUpperCase()))];
  if (countries.length > 250) redirect(path + "?controls=invalid");
  const values = { require_campaign_dns: form.has("dns"), campaign_countries: countries };
  const update = { ...values, updated_at: new Date().toISOString() };
  const table = supabase.from("workspace_security");
  const result = version
    ? await table.update(update).eq("organization_id", org.id).eq("updated_at", version).select("organization_id").maybeSingle()
    : await table.insert({ organization_id: org.id, ...update }).select("organization_id").single();
  if (result.error && result.error.code !== "23505") redirect(path + "?controls=error");
  if (!result.data) redirect(path + "?controls=stale");
  await recordAudit({ orgId: org.id, actor: user.id, action: "security.campaign_controls", targetType: "workspace", metadata: { ...values, campaign_countries: countries.join(",") } });
  revalidatePath("/app", "layout");
  redirect(path + "?controls=saved");
}

export async function CampaignControls({ notice }: { notice?: string }) {
  const { supabase, org, role, canManage } = await getOrgContext();
  const t = await getT();
  const { data, error } = await supabase.from("workspace_security")
    .select("campaign_hold,campaign_countries,require_campaign_dns,updated_at").eq("organization_id", org.id).maybeSingle();
  if (error) return <Card>{t("pc.error")}</Card>;
  const version = data?.updated_at ?? null;
  const held = data?.campaign_hold ?? false;
  return <Card className="space-y-3">
    <h2 className="font-semibold">{t("pc.title")}</h2>
    {notice && <p role="status">{t(notice === "saved" ? "pc.saved" : notice === "invalid" ? "pc.invalid" : notice === "stale" ? "pc.stale" : "pc.error")}</p>}
    <div className="space-y-2 border-b border-slate-200 pb-3">
      <p className={held ? "text-sm font-semibold text-amber-800" : "text-sm"}>{t(held ? "pc.paused" : "pc.open")}</p>
      <p className="text-xs text-slate-600">{t("pc.holdHelp")}</p>
      {role === "owner" && canManage && <form action={changeHold.bind(null, org.id, version, !held)}>
        <Button type="submit" variant={held ? "secondary" : "danger"}>{t(held ? "pc.release" : "pc.pauseNow")}</Button>
      </form>}
    </div>
    <form key={version ?? "initial"} action={save.bind(null, org.id, version)}>
      <fieldset disabled={role !== "owner" || !canManage} className="space-y-3 text-sm">
        <label className="flex items-center gap-2"><input className="wb-check" type="checkbox" name="dns" defaultChecked={data?.require_campaign_dns} />{t("pc.dns")}</label>
        <Field label={t("pc.countries")}><Input name="countries" placeholder="HU, AT" defaultValue={data?.campaign_countries.join(", ")} /></Field>
        <p className="text-xs text-slate-600">{t("pc.scope")}</p>
        {role === "owner" && canManage && <Button type="submit">{t("pc.save")}</Button>}
      </fieldset>
    </form>
  </Card>;
}
