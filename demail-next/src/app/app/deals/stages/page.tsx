import { redirect } from "next/navigation";
import { ArrowDown, ArrowUp } from "lucide-react";
import { readRows } from "@/lib/read-rows";
import { getOrgContext } from "@/lib/org";
import { getT } from "@/lib/i18n/server";
import { STAGE_COLORS } from "@/lib/crm";
import { Alert, Card, PageFrame, SectionLabel } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { addStage, deleteStage, shiftStage, updateStage } from "../actions";

export default async function Stages({ searchParams }: { searchParams: Promise<{ msg?: string; error?: string }> }) {
  const sp = await searchParams;
  const { supabase, org, canWrite } = await getOrgContext();
  if (!canWrite) redirect("/app/deals");
  const t = await getT();
  const { data: pipeline } = await supabase.from("pipelines").select("id, name").eq("organization_id", org.id).order("position").order("created_at").limit(1).maybeSingle();
  if (!pipeline) redirect("/app/deals");
  const [{ data: stages }, { data: deals }] = await Promise.all([
    supabase.from("pipeline_stages").select("id, name, color").eq("pipeline_id", pipeline.id).eq("organization_id", org.id).order("position").order("created_at"),
    readRows((a, b, options) => supabase.from("deals").select("stage_id", options).eq("pipeline_id", pipeline.id).eq("organization_id", org.id).order("id").range(a, b)),
  ]);
  const counts = new Map<string, number>();
  for (const d of deals ?? []) counts.set(d.stage_id, (counts.get(d.stage_id) ?? 0) + 1);
  const list = stages ?? [];
  const icon = "grid size-8 place-items-center rounded-md border border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-40";

  return (
    <PageFrame label={t("dc.stagesTitle")} back={{ href: "/app/deals", text: t("dc.title") }} meta={pipeline.name} className="max-w-3xl">
      {sp.msg && <Alert tone="info">{sp.msg}</Alert>}
      {sp.error && <Alert>{sp.error}</Alert>}
      <p className="text-[13px] text-slate-600">{t("dc.stagesLead")}</p>
      {!deals && <Alert>{t("report.incomplete")}</Alert>}
      <ul className="flex flex-col gap-2">
        {list.map((s, i) => {
          const n = counts.get(s.id) ?? 0;
          return (
            <li key={s.id}>
              <Card className="flex flex-col gap-3">
                <div className="flex flex-wrap items-end gap-2">
                  <form action={updateStage.bind(null, s.id)} className="flex min-w-0 flex-1 flex-wrap items-end gap-2">
                    <div className="min-w-40 flex-1"><Field label={t("dc.stageName")}><Input name="name" required maxLength={60} defaultValue={s.name} /></Field></div>
                    <Field label={t("dc.stageColor")}>
                      <Select name="color" defaultValue={s.color} className="w-auto!">
                        {STAGE_COLORS.map((c, k) => <option key={c} value={c}>{t("dc.color", { n: k + 1 })}</option>)}
                      </Select>
                    </Field>
                    <span aria-hidden="true" className="mb-2.5 size-3 rounded-full" style={{ background: s.color }} />
                    <Button type="submit" variant="secondary">{t("dc.save")}</Button>
                  </form>
                  <form action={shiftStage.bind(null, s.id, -1)}><button type="submit" disabled={i === 0} className={icon} title={t("dc.moveUp")}><ArrowUp aria-hidden="true" className="size-3.5" /><span className="sr-only">{t("dc.moveUp")}</span></button></form>
                  <form action={shiftStage.bind(null, s.id, 1)}><button type="submit" disabled={i === list.length - 1} className={icon} title={t("dc.moveDown")}><ArrowDown aria-hidden="true" className="size-3.5" /><span className="sr-only">{t("dc.moveDown")}</span></button></form>
                </div>
                {deals && list.length > 1 && (
                  <form action={deleteStage.bind(null, s.id)} className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 text-[12px] text-slate-600">
                    {n > 0 ? (
                      <>
                        <span>{t(n === 1 ? "dc.stageHas1" : "dc.stageHasN", { n })}</span>
                        <Select name="move_to" required defaultValue="" aria-label={t("dc.moveDealsTo")} className="w-auto!">
                          <option value="" disabled>{t("dc.moveDealsTo")}</option>
                          {list.filter((o) => o.id !== s.id).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                        </Select>
                      </>
                    ) : <span>{t("dc.stageEmpty")}</span>}
                    <Button type="submit" variant="ghost" className="ml-auto text-red-700!">{t("dc.stageDelete")}</Button>
                  </form>
                )}
              </Card>
            </li>
          );
        })}
      </ul>
      {list.length < 12 && (
        <Card>
          <SectionLabel>{t("dc.addStage")}</SectionLabel>
          <form action={addStage.bind(null, pipeline.id)} className="mt-2 flex flex-wrap items-end gap-2">
            <div className="min-w-48 flex-1"><Field label={t("dc.stageName")}><Input name="name" required maxLength={60} /></Field></div>
            <Button type="submit">{t("dc.addStage")}</Button>
          </form>
        </Card>
      )}
    </PageFrame>
  );
}
