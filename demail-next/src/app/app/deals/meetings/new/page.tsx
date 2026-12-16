import { redirect } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/org";
import { getT } from "@/lib/i18n/server";
import { ERROR_KEY } from "@/lib/meetings";
import { Alert, Card, PageFrame } from "@/components/ui/card";
import { MeetingForm } from "../meeting-form";
import { createMeeting } from "../actions";

const id = z.string().uuid();
// Opened from a deal, a contact or a Unibox reply, the form starts with that context filled in.
export default async function NewMeeting({ searchParams }: { searchParams: Promise<{ deal?: string; contact?: string; thread?: string; error?: string }> }) {
  const sp = await searchParams;
  const { supabase, org, canWrite } = await getOrgContext();
  if (!canWrite) redirect("/app/deals/meetings");
  const t = await getT();
  const ok = (v?: string) => (v && id.safeParse(v).success ? v : null);
  const [{ data: deal }, { data: thread }] = await Promise.all([
    ok(sp.deal) ? supabase.from("deals").select("id, name, contact_id, campaign_id, thread_id").eq("id", sp.deal!).eq("organization_id", org.id).maybeSingle() : Promise.resolve({ data: null }),
    ok(sp.thread) ? supabase.from("threads").select("id, contact_id, campaign_id, subject").eq("id", sp.thread!).eq("organization_id", org.id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const contactId = deal?.contact_id ?? thread?.contact_id ?? ok(sp.contact);
  const [{ data: deals }, { data: campaigns }, { data: contacts }, { data: contact }] = await Promise.all([
    supabase.from("deals").select("id, name").eq("organization_id", org.id).eq("status", "open").order("updated_at", { ascending: false }).limit(200),
    supabase.from("campaigns").select("id, name").eq("organization_id", org.id).order("created_at", { ascending: false }).limit(200),
    supabase.from("contacts").select("email").eq("organization_id", org.id).order("updated_at", { ascending: false }).limit(300),
    contactId ? supabase.from("contacts").select("email, first_name, last_name, company").eq("id", contactId).eq("organization_id", org.id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const person = contact ? [contact.first_name, contact.last_name].filter(Boolean).join(" ") : "";
  const dealList = deals ?? [];
  if (deal && !dealList.some((d) => d.id === deal.id)) dealList.unshift({ id: deal.id, name: deal.name });
  const back = `/app/deals/meetings/new?${new URLSearchParams(Object.entries({ deal: ok(sp.deal), contact: ok(sp.contact), thread: ok(sp.thread) }).filter((e): e is [string, string] => !!e[1]))}`;
  const backTo = deal ? { href: `/app/deals/${deal.id}`, text: deal.name } : { href: "/app/deals/meetings", text: t("mt.title") };
  return (
    <PageFrame label={t("mt.new")} back={backTo} className="max-w-2xl">
      {sp.error && ERROR_KEY[sp.error] && <Alert>{t(ERROR_KEY[sp.error])}</Alert>}
      <Card>
        <MeetingForm
          action={createMeeting}
          back={back}
          draft={{
            title: t("mt.defaultTitle", { name: person || contact?.company || deal?.name || "" }).replace(/[\s:–-]+$/, ""),
            startsAt: null, duration: 30, inviteeEmail: contact?.email ?? "", inviteeName: person,
            joinUrl: "", location: "", notes: "", dealId: deal?.id ?? null,
            campaignId: deal?.campaign_id ?? thread?.campaign_id ?? null, threadId: deal?.thread_id ?? thread?.id ?? null,
          }}
          deals={dealList}
          campaigns={campaigns ?? []}
          contactEmails={(contacts ?? []).map((c) => c.email)}
          canWrite
          submit={t("mt.create")}
        />
      </Card>
    </PageFrame>
  );
}
