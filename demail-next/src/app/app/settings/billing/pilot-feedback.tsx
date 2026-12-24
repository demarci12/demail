import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getOrgContext } from "@/lib/org";
import { getT } from "@/lib/i18n/server";
import { billingPath } from "@/lib/outreach-plan";
import { canOrder } from "@/lib/sales";
import { Button } from "@/components/ui/button";
import { Alert, Card } from "@/components/ui/card";

const answers = ["continue", "undecided", "price", "results", "setup", "timing", "other"] as const;

async function save(workspace: string, order: string, previous: string | null, form: FormData) {
  "use server";
  const { org, supabase } = await getOrgContext();
  if (org.id !== workspace || !(await canOrder())) redirect("/app");
  const answer = answers.find(value => value === form.get("answer"));
  if (!answer) redirect(billingPath + "?feedback=error");
  const { data, error } = await supabase.rpc("save_pilot_feedback", {
    p_org: org.id, p_order: order, p_previous: previous, p_answer: answer,
  });
  revalidatePath(billingPath);
  redirect(billingPath + "?feedback=" + (error ? "error" : data ? "saved" : "stale"));
}

export async function PilotFeedback({ order, active, notice }: { order: string; active: boolean; notice?: string }) {
  const { org, supabase } = await getOrgContext();
  const t = await getT();
  const [results, feedback] = await Promise.all([
    supabase.rpc("pilot_results", { p_org: org.id, p_order: order }).maybeSingle(),
    supabase.from("pilot_feedback").select("id,answer")
      .eq("organization_id", org.id).eq("order_id", order)
      .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const { data, error } = feedback;
  const stats = results.data;
  return <Card className="grid gap-4">
    <h3 className="font-semibold">{t("feedback.summary")}</h3>
    {stats && !results.error ? <>
      <dl className="grid gap-3 sm:grid-cols-3">
        {(["sent", "repliers", "meetings"] as const).map(key => (
          <div className="rounded-lg bg-slate-50 p-3" key={key}>
            <dt className="text-sm text-slate-600">{t(`feedback.${key}`)}</dt>
            <dd className="text-xl font-semibold tabular-nums">{stats[key]}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-slate-600">{t("feedback.metrics")}</p>
    </> : <Alert>{t("feedback.noResults")}</Alert>}
    {!active ? (notice === "stale" && <Alert>{t("feedback.stale")}</Alert>) :
      error ? <Alert>{t("feedback.error")}</Alert> :
    <form className="grid gap-3" key={data?.id ?? order} action={save.bind(null, org.id, order, data?.id ?? null)}>
      <fieldset className="grid gap-2">
        <legend className="mb-2 font-semibold">{t("feedback.title")}</legend>
        <p className="mb-1 text-sm text-slate-600">{t("feedback.help")}</p>
        {answers.map(value => (
          <label key={value} className="flex items-start gap-2 text-sm">
            <input className="mt-1" type="radio" name="answer" value={value} required defaultChecked={data?.answer === value} />
            {t(`feedback.${value}`)}
          </label>
        ))}
      </fieldset>
      <Button type="submit" className="justify-self-start">{t("feedback.save")}</Button>
      {notice && <p role="status" className="text-sm">{t(notice === "saved" && data ? "feedback.saved" : notice === "stale" ? "feedback.stale" : "feedback.error")}</p>}
    </form>}
  </Card>;
}
