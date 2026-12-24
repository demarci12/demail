import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/org";
import { getT } from "@/lib/i18n/server";
import { planInput, planMailboxes } from "@/lib/mail/plan";
import { PageFrame } from "@/components/ui/card";
import { Planner, type State } from "./planner";

async function preview(_: State, form: FormData): Promise<State> {
  "use server";
  const { supabase, canManage, org } = await getOrgContext();
  if (!canManage || form.get("workspace") !== org.id) redirect("/app/mailboxes");
  const input = planInput.safeParse({
    domain: form.get("domain"),
    names: String(form.get("names") ?? "").trim().split(/[,\s]+/),
    selector: String(form.get("selector") ?? "").trim() || undefined,
  });
  return input.success ? await planMailboxes(org.id, input.data,
    pattern => supabase.from("mailboxes").select("id").eq("organization_id", org.id).ilike("email", pattern).limit(1),
  ) : "invalid";
}

export default async function MailboxPlan() {
  const { canManage, org } = await getOrgContext();
  if (!canManage) redirect("/app/mailboxes");
  const t = await getT();
  return (
    <PageFrame label={t("plan.title")} back={{ href: "/app/mailboxes", text: t("nav.mailboxes") }}>
      <Planner key={org.id} workspace={org.id} action={preview} />
    </PageFrame>
  );
}
