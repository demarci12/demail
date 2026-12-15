import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/org";
import { getLocale, getT } from "@/lib/i18n/server";
import { campaignTemplates } from "@/lib/campaign-templates";
import { PageStrip } from "@/components/ui/card";
import { GuidedWizard } from "./wizard";

export default async function GuidedCampaign({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const { supabase, org, canWrite, canManage } = await getOrgContext();
  if (!canWrite) redirect("/app/campaigns");
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const [mailboxes, labels, segments, contacts] = await Promise.all([
    supabase.from("mailboxes").select("id, email, from_name, status").eq("organization_id", org.id).order("email"),
    supabase.from("labels").select("id, name").eq("organization_id", org.id).order("name"),
    supabase.from("segments").select("id, name").eq("organization_id", org.id).order("name"),
    supabase.from("contacts").select("id", { count: "exact", head: true }).eq("organization_id", org.id).eq("subscribed", true),
  ]);
  return (
    <div className="-mx-4 -my-6 flex flex-col sm:-mx-6 lg:-mx-8">
      <PageStrip label={t("gd.title")} back={{ href: "/app/campaigns", text: t("nav.campaigns") }}>
        {t("gd.meta")}
      </PageStrip>
      <GuidedWizard
        error={error ?? null}
        canManage={canManage}
        templates={campaignTemplates(locale)}
        mailboxes={(mailboxes.data ?? []).map((m) => ({ id: m.id, email: m.email, name: m.from_name, active: m.status === "active" }))}
        labels={labels.data ?? []}
        segments={segments.data ?? []}
        contactCount={contacts.count ?? 0}
      />
    </div>
  );
}
