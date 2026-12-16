import { redirect } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/org";
import { getLocale, getT } from "@/lib/i18n/server";
import { defaultPipeline } from "@/lib/crm";
import { Alert, Card, PageFrame } from "@/components/ui/card";
import { DealForm } from "../deal-form";
import { createDeal } from "../actions";

const id = z.string().uuid();
// Opened from a contact, a campaign or a unibox reply, the form starts with that context filled in.
export default async function NewDeal({ searchParams }: { searchParams: Promise<{ contact?: string; campaign?: string; thread?: string; error?: string }> }) {
  const sp = await searchParams;
  const { supabase, org, canWrite } = await getOrgContext();
  if (!canWrite) redirect("/app/deals");
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const d = defaultPipeline(locale);
  const { data: pipelineId } = await supabase.rpc("ensure_default_pipeline", { p_org: org.id, p_name: d.name, p_stages: d.stages });
  if (!pipelineId) redirect("/app/deals");

  const threadId = sp.thread && id.safeParse(sp.thread).success ? sp.thread : null;
  const { data: thread } = threadId
    ? await supabase.from("threads").select("id, contact_id, campaign_id, subject").eq("id", threadId).eq("organization_id", org.id).maybeSingle()
    : { data: null };
  const contactId = thread?.contact_id ?? (sp.contact && id.safeParse(sp.contact).success ? sp.contact : null);
  const campaignId = thread?.campaign_id ?? (sp.campaign && id.safeParse(sp.campaign).success ? sp.campaign : null);

  const [{ data: stages }, { data: campaigns }, { data: contacts }, { data: contact }] = await Promise.all([
    supabase.from("pipeline_stages").select("id, name").eq("pipeline_id", pipelineId).eq("organization_id", org.id).order("position").order("created_at"),
    supabase.from("campaigns").select("id, name").eq("organization_id", org.id).order("created_at", { ascending: false }).limit(200),
    supabase.from("contacts").select("email").eq("organization_id", org.id).order("updated_at", { ascending: false }).limit(300),
    contactId ? supabase.from("contacts").select("email, first_name, last_name, company").eq("id", contactId).eq("organization_id", org.id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const who = contact ? contact.company || [contact.first_name, contact.last_name].filter(Boolean).join(" ") || contact.email : "";
  return (
    <PageFrame label={t("dc.new")} back={{ href: "/app/deals", text: t("dc.title") }} className="max-w-2xl">
      {sp.error && <Alert>{sp.error}</Alert>}
      <Card>
        <DealForm
          action={createDeal}
          draft={{ name: who, contactEmail: contact?.email ?? "", value: null, currency: locale === "hu" ? "HUF" : "EUR", expectedClose: null, campaignId: campaigns?.some((c) => c.id === campaignId) ? campaignId : null, notes: null, threadId: thread?.id ?? null }}
          stages={stages ?? []}
          campaigns={campaigns ?? []}
          contactEmails={(contacts ?? []).map((c) => c.email)}
          canWrite
          submit={t("dc.create")}
        />
      </Card>
    </PageFrame>
  );
}
