import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { CheckCircle2, MessageSquare, User, UserX, Video, XCircle, RotateCcw, Handshake } from "lucide-react";
import { getOrgContext } from "@/lib/org";
import { getLocale, getT } from "@/lib/i18n/server";
import { ERROR_KEY, STATUS_KEY, STATUS_TONE, isOpen } from "@/lib/meetings";
import { Alert, Card, PageFrame, SectionLabel } from "@/components/ui/card";
import { ConfirmRemove } from "@/components/ui/confirm-remove";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LocalTime } from "@/components/ui/local-time";
import { MeetingForm } from "../meeting-form";
import { deleteMeeting, setMeetingStatus, updateMeeting } from "../actions";

const MSG = { created: "mt.created", saved: "mt.saved", status: "mt.statusSaved" } as const;

export default async function MeetingPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ msg?: string; error?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!z.string().uuid().safeParse(id).success) notFound();
  const { supabase, org, canWrite } = await getOrgContext();
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const { data: m } = await supabase.from("meetings").select("*").eq("id", id).eq("organization_id", org.id).maybeSingle();
  if (!m) notFound();
  const [{ data: deals }, { data: campaigns }, { data: contacts }] = await Promise.all([
    supabase.from("deals").select("id, name").eq("organization_id", org.id).order("updated_at", { ascending: false }).limit(200),
    supabase.from("campaigns").select("id, name").eq("organization_id", org.id).order("created_at", { ascending: false }).limit(200),
    supabase.from("contacts").select("email").eq("organization_id", org.id).order("updated_at", { ascending: false }).limit(300),
  ]);
  const deal = (deals ?? []).find((d) => d.id === m.deal_id);
  const minutes = m.ends_at ? Math.round((new Date(m.ends_at).getTime() - new Date(m.starts_at).getTime()) / 60000) : 30;
  const past = m.starts_at < new Date().toISOString();
  const outcome = (status: "completed" | "no_show" | "booked", label: string, Icon: typeof CheckCircle2, variant: "secondary" | "ghost" = "secondary") => (
    <form action={setMeetingStatus.bind(null, id, status)}><Button type="submit" variant={variant}><Icon aria-hidden="true" className="size-3.5" />{label}</Button></form>
  );
  return (
    <PageFrame
      label={m.title}
      back={{ href: "/app/deals/meetings", text: t("mt.title") }}
      meta={
        <span className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_TONE[m.status]}`}>{t(STATUS_KEY[m.status])}</span>
          <span className="font-mono text-slate-600"><LocalTime iso={m.starts_at} locale={locale} /></span>
        </span>
      }
      className="max-w-5xl"
    >
      {sp.msg && sp.msg in MSG && <Alert tone="info">{t(MSG[sp.msg as keyof typeof MSG])}</Alert>}
      {sp.error && ERROR_KEY[sp.error] && <Alert>{t(ERROR_KEY[sp.error])}</Alert>}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <Card>
          <MeetingForm
            action={updateMeeting.bind(null, id)}
            draft={{
              title: m.title, startsAt: m.starts_at, duration: minutes, inviteeEmail: m.invitee_email ?? "", inviteeName: m.invitee_name ?? "",
              joinUrl: m.join_url ?? "", location: m.location ?? "", notes: m.notes ?? "", dealId: m.deal_id, campaignId: m.campaign_id,
            }}
            deals={deals ?? []}
            campaigns={campaigns ?? []}
            contactEmails={(contacts ?? []).map((c) => c.email)}
            canWrite={canWrite}
            submit={t("mt.save")}
          />
        </Card>
        <div className="flex flex-col gap-4">
          {m.join_url && isOpen(m.status) && (
            <a href={m.join_url} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center justify-center gap-2 rounded-md bg-accent px-3 text-[13px] font-medium text-on-accent hover:bg-accent-hover">
              <Video aria-hidden="true" className="size-4" />{t("mt.joinCall")}
            </a>
          )}
          {canWrite && (
            <Card className="flex flex-col gap-2">
              <SectionLabel>{t("mt.outcome")}</SectionLabel>
              {isOpen(m.status) ? (
                <>
                  {!past && <p className="text-[12px] text-slate-500">{t("mt.outcomeLater")}</p>}
                  <div className="flex flex-wrap gap-2">
                    {outcome("completed", t("mt.markHeld"), CheckCircle2)}
                    {outcome("no_show", t("mt.markNoShow"), UserX)}
                  </div>
                  <form action={setMeetingStatus.bind(null, id, "canceled")} className="flex flex-col gap-2 border-t border-slate-100 pt-2">
                    <Input name="reason" maxLength={500} placeholder={t("mt.cancelReason")} />
                    <div><Button type="submit" variant="ghost"><XCircle aria-hidden="true" className="size-3.5" />{t("mt.cancel")}</Button></div>
                  </form>
                </>
              ) : (
                <>
                  {m.status === "canceled" && m.canceled_reason && <p className="text-[12px] text-slate-600">{t("mt.canceledBecause", { reason: m.canceled_reason })}</p>}
                  <div>{outcome("booked", t("mt.reopen"), RotateCcw, "ghost")}</div>
                </>
              )}
            </Card>
          )}
          <Card className="flex flex-col gap-2 text-[12.5px]">
            <SectionLabel>{t("dc.related")}</SectionLabel>
            {deal && <Link href={`/app/deals/${deal.id}`} className="flex items-center gap-2 text-sky-700 hover:underline"><Handshake aria-hidden="true" className="size-3.5" />{deal.name}</Link>}
            {m.contact_id && <Link href={`/app/contacts/${m.contact_id}`} className="flex items-center gap-2 text-sky-700 hover:underline"><User aria-hidden="true" className="size-3.5" />{m.invitee_name || m.invitee_email}</Link>}
            {m.thread_id && <Link href={`/app/unibox/${m.thread_id}`} className="flex items-center gap-2 text-sky-700 hover:underline"><MessageSquare aria-hidden="true" className="size-3.5" />{t("dc.openReply")}</Link>}
            {!deal && !m.contact_id && !m.thread_id && <p className="text-slate-500">{t("dc.noRelated")}</p>}
          </Card>
          {canWrite && (
            <Card className="flex flex-col gap-3">
              <h2 className="text-[10px] font-medium tracking-[0.14em] text-red-600 uppercase">{t("mt.deleteTitle")}</h2>
              <ConfirmRemove action={deleteMeeting.bind(null, id)} label={t("mt.delete")} warning={t("mt.deleteHint")} confirm={t("mt.deleteYes")} />
            </Card>
          )}
        </div>
      </div>
    </PageFrame>
  );
}
