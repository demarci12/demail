import { campaignSenderAvailable, healthPaused, supportsCampaigns } from "@/lib/send/provider-policy";
import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/org";
import { getLocale, getT } from "@/lib/i18n/server";
import { campaignTemplates } from "@/lib/campaign-templates";
import { PageStrip } from "@/components/ui/card";
import { createAdminClient } from "@/lib/supabase/admin";
import { AiError } from "@/lib/ai/provider";
import { resolveAi } from "@/lib/ai/run";
import { loadCustomFields } from "../email-fields";
import { GuidedWizard } from "./wizard";

export default async function GuidedCampaign({ searchParams }: { searchParams: Promise<{ error?: string; audience?: string }> }) {
  const { error, audience } = await searchParams;
  const { supabase, org, canWrite, canManage } = await getOrgContext();
  if (!canWrite) redirect("/app/campaigns");
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const [mailboxes, labels, segments, contacts, saved, customFields] = await Promise.all([
    supabase.from("mailboxes").select("id, email, from_name, status, provider, mailbox_servers(smtp_host), mailbox_health(band)").eq("organization_id", org.id).order("email"),
    supabase.from("labels").select("id, name").eq("organization_id", org.id).order("name"),
    supabase.from("segments").select("id, name").eq("organization_id", org.id).order("name"),
    supabase.from("contacts").select("id", { count: "exact", head: true }).eq("organization_id", org.id).eq("subscribed", true),
    supabase.from("email_templates").select("id, name, subject, body_plain").eq("organization_id", org.id).order("name").limit(200),
    loadCustomFields(),
  ]);
  // Only "off" and "no key" hide the AI writer; any other failure surfaces when it is used.
  const ai = await resolveAi(createAdminClient(), org.id).then(
    () => "ready" as const,
    (e) => (e instanceof AiError && (e.code === "off" || e.code === "no_key") ? ("setup" as const) : ("ready" as const)),
  );
  return (
    <div className="-mx-4 -my-6 flex flex-col sm:-mx-6 lg:-mx-8">
      <PageStrip label={t("gd.title")} back={{ href: "/app/campaigns", text: t("nav.campaigns") }}>
        {t("gd.meta")}
      </PageStrip>
      <GuidedWizard
        error={error ?? null}
        canManage={canManage}
        templates={campaignTemplates(locale)}
        mailboxes={(mailboxes.data ?? []).filter(supportsCampaigns).map((m) => ({ id: m.id, email: m.email, name: m.from_name, active: campaignSenderAvailable(m), paused: healthPaused(m.mailbox_health) }))}
        labels={labels.data ?? []}
        segments={segments.data ?? []}
        contactCount={contacts.count ?? 0}
        initialAudience={audience?.startsWith("label:") && (labels.data ?? []).some((l) => `label:${l.id}` === audience) ? audience : null}
        ai={ai}
        customFields={customFields}
        saved={(saved.data ?? []).map((x) => ({ id: x.id, name: x.name, subject: x.subject, body: x.body_plain }))}
      />
    </div>
  );
}
