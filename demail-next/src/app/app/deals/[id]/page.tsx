import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { CalendarPlus, CheckCircle2, Circle, MessageSquare, Megaphone, Trash2, User } from "lucide-react";
import { getOrgContext } from "@/lib/org";
import { getLocale, getT } from "@/lib/i18n/server";
import { money } from "@/lib/crm";
import { Alert, Card, PageFrame, SectionLabel } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { DealForm } from "../deal-form";
import { LocalTime } from "@/components/ui/local-time";
import { STATUS_KEY as MEETING_KEY, STATUS_TONE as MEETING_TONE } from "@/lib/meetings";
import { buttonClass } from "@/components/ui/button";
import { addTask, deleteDeal, deleteTask, moveDealForm, setDealOutcome, toggleTask, updateDeal } from "../actions";

const STATUS_TONE = { open: "bg-sky-50 text-sky-700", won: "bg-emerald-50 text-emerald-700", lost: "bg-slate-100 text-slate-600" } as const;

export default async function DealPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ msg?: string; error?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!z.string().uuid().safeParse(id).success) notFound();
  const { supabase, org, canWrite } = await getOrgContext();
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const { data: deal } = await supabase
    .from("deals")
    .select("id, pipeline_id, stage_id, contact_id, campaign_id, thread_id, name, value, currency, status, expected_close_date, won_at, lost_at, lost_reason, notes, created_at")
    .eq("id", id).eq("organization_id", org.id).maybeSingle();
  if (!deal) notFound();
  const [{ data: stages }, { data: campaigns }, { data: contacts }, { data: tasks }, { data: c }, { data: meetings }] = await Promise.all([
    supabase.from("pipeline_stages").select("id, name, color").eq("pipeline_id", deal.pipeline_id).eq("organization_id", org.id).order("position").order("created_at"),
    supabase.from("campaigns").select("id, name").eq("organization_id", org.id).order("created_at", { ascending: false }).limit(200),
    supabase.from("contacts").select("email").eq("organization_id", org.id).order("updated_at", { ascending: false }).limit(300),
    supabase.from("deal_tasks").select("id, title, due_at, done_at").eq("deal_id", id).eq("organization_id", org.id).order("done_at", { ascending: true, nullsFirst: true }).order("due_at", { ascending: true, nullsFirst: false }).limit(200),
    deal.contact_id ? supabase.from("contacts").select("email, first_name, last_name").eq("id", deal.contact_id).eq("organization_id", org.id).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("meetings").select("id, title, starts_at, status").eq("deal_id", id).eq("organization_id", org.id).order("starts_at", { ascending: false }).limit(50),
  ]);
  const campaignName = (campaigns ?? []).find((x) => x.id === deal.campaign_id)?.name ?? null;
  const stage = (stages ?? []).find((s) => s.id === deal.stage_id);
  const contactLabel = c ? [c.first_name, c.last_name].filter(Boolean).join(" ") || c.email : null;
  const dateFmt = new Intl.DateTimeFormat(locale === "hu" ? "hu-HU" : "en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
  const now = new Date().toISOString();
  const statusLabel = t(deal.status === "won" ? "dc.statusWon" : deal.status === "lost" ? "dc.statusLost" : "dc.statusOpen");
  const back = `/app/deals/${id}`;

  return (
    <PageFrame
      label={deal.name}
      back={{ href: deal.status === "open" ? "/app/deals" : `/app/deals?view=${deal.status}`, text: t("dc.title") }}
      meta={
        <span className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_TONE[deal.status]}`}>{statusLabel}</span>
          {stage && <span className="flex items-center gap-1 text-slate-600"><span aria-hidden="true" className="size-2 rounded-full" style={{ background: stage.color }} />{stage.name}</span>}
          {deal.value != null && <span className="font-mono text-slate-900">{money(Number(deal.value), deal.currency, locale)}</span>}
        </span>
      }
      className="max-w-5xl"
    >
      {sp.msg && <Alert tone="info">{sp.msg}</Alert>}
      {sp.error && <Alert>{sp.error}</Alert>}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-4">
          <Card>
            <DealForm
              action={updateDeal.bind(null, id)}
              draft={{ name: deal.name, contactEmail: c?.email ?? "", value: deal.value == null ? null : Number(deal.value), currency: deal.currency, expectedClose: deal.expected_close_date, campaignId: deal.campaign_id, notes: deal.notes }}
              campaigns={campaigns ?? []}
              contactEmails={(contacts ?? []).map((x) => x.email)}
              canWrite={canWrite}
              submit={t("dc.save")}
            />
          </Card>
          <Card className="flex flex-col gap-3">
            <SectionLabel>{t("dc.tasks")}</SectionLabel>
            {(tasks ?? []).length === 0 && <p className="text-[12.5px] text-slate-500">{t("dc.noTasks")}</p>}
            <ul className="flex flex-col divide-y divide-slate-100">
              {(tasks ?? []).map((task) => (
                <li key={task.id} className="flex items-center gap-2 py-1.5 text-[12.5px]">
                  <form action={toggleTask.bind(null, task.id, back)}>
                    <button type="submit" disabled={!canWrite} title={task.done_at ? t("dc.taskReopen") : t("dc.taskDone")} className="grid size-7 place-items-center rounded-md text-slate-400 hover:bg-slate-50 hover:text-emerald-600 disabled:pointer-events-none">
                      {task.done_at ? <CheckCircle2 aria-hidden="true" className="size-4 text-emerald-600" /> : <Circle aria-hidden="true" className="size-4" />}
                      <span className="sr-only">{task.done_at ? t("dc.taskReopen") : t("dc.taskDone")}</span>
                    </button>
                  </form>
                  <span className={`min-w-0 flex-1 [overflow-wrap:anywhere] ${task.done_at ? "text-slate-400 line-through" : "text-slate-800"}`}>{task.title}</span>
                  {task.due_at && <time dateTime={task.due_at} className={`font-mono text-[11px] ${!task.done_at && task.due_at < now ? "text-red-700" : "text-slate-500"}`}>{dateFmt.format(new Date(task.due_at))}</time>}
                  {canWrite && (
                    <form action={deleteTask.bind(null, task.id, id)}>
                      <button type="submit" title={t("dc.taskDelete")} className="grid size-7 place-items-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600">
                        <Trash2 aria-hidden="true" className="size-3.5" /><span className="sr-only">{t("dc.taskDelete")}</span>
                      </button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
            {canWrite && (
              <form action={addTask.bind(null, id)} className="flex flex-wrap items-end gap-2">
                <div className="min-w-48 flex-1"><Field label={t("dc.taskTitle")}><Input name="title" required maxLength={200} placeholder={t("dc.taskPh")} /></Field></div>
                <Field label={t("dc.taskDue")}><Input name="due" type="date" className="w-auto!" /></Field>
                <Button type="submit" variant="secondary">{t("dc.taskAdd")}</Button>
              </form>
            )}
          </Card>
        </div>

        <aside className="flex flex-col gap-4">
          <Card className="flex flex-col gap-3">
            <SectionLabel>{t("dc.outcome")}</SectionLabel>
            {deal.status === "open" ? (
              canWrite ? (
                <>
                  <form action={moveDealForm.bind(null, id)} className="flex items-end gap-2">
                    <div className="flex-1"><Field label={t("dc.stage")}>
                      <Select name="stage_id" defaultValue={deal.stage_id}>{(stages ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
                    </Field></div>
                    <Button type="submit" variant="secondary">{t("dc.move")}</Button>
                  </form>
                  <form action={setDealOutcome.bind(null, id, "won")}><Button type="submit" className="w-full">{t("dc.markWon")}</Button></form>
                  <form action={setDealOutcome.bind(null, id, "lost")} className="flex flex-col gap-2">
                    <Field label={t("dc.lostReason")}><Input name="lost_reason" maxLength={500} placeholder={t("dc.lostReasonPh")} /></Field>
                    <Button type="submit" variant="secondary">{t("dc.markLost")}</Button>
                  </form>
                </>
              ) : <p className="text-[12.5px] text-slate-600">{statusLabel}</p>
            ) : (
              <>
                <p className="text-[12.5px] text-slate-700">
                  {t(deal.status === "won" ? "dc.wonOn" : "dc.lostOn", { date: dateFmt.format(new Date((deal.status === "won" ? deal.won_at : deal.lost_at) ?? deal.created_at)) })}
                </p>
                {deal.status === "lost" && deal.lost_reason && <p className="text-[12.5px] text-slate-600 [overflow-wrap:anywhere]">{deal.lost_reason}</p>}
                {canWrite && <form action={setDealOutcome.bind(null, id, "open")}><Button type="submit" variant="secondary">{t("dc.reopen")}</Button></form>}
              </>
            )}
          </Card>
          <Card className="flex flex-col gap-2 text-[12.5px]">
            <div className="flex items-center justify-between gap-2">
              <SectionLabel>{t("mt.title")}</SectionLabel>
              {canWrite && <Link href={`/app/deals/meetings/new?deal=${id}`} className={buttonClass("ghost")}><CalendarPlus aria-hidden="true" className="size-3.5" />{t("mt.schedule")}</Link>}
            </div>
            {(meetings ?? []).length === 0 ? <p className="text-slate-500">{t("mt.noneForDeal")}</p> : (meetings ?? []).map((m) => (
              <Link key={m.id} href={`/app/deals/meetings/${m.id}`} className="flex items-center justify-between gap-2 hover:underline">
                <span className="min-w-0 truncate text-slate-800"><span className="font-mono text-[11.5px] text-slate-500"><LocalTime iso={m.starts_at} locale={locale} style="date" /></span> {m.title}</span>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-medium ${MEETING_TONE[m.status]}`}>{t(MEETING_KEY[m.status])}</span>
              </Link>
            ))}
          </Card>
          <Card className="flex flex-col gap-2 text-[12.5px]">
            <SectionLabel>{t("dc.related")}</SectionLabel>
            {deal.contact_id && contactLabel && <Link href={`/app/contacts/${deal.contact_id}`} className="flex items-center gap-2 text-sky-700 hover:underline"><User aria-hidden="true" className="size-3.5" />{contactLabel}</Link>}
            {deal.campaign_id && campaignName && <Link href={`/app/campaigns/${deal.campaign_id}`} className="flex items-center gap-2 text-sky-700 hover:underline"><Megaphone aria-hidden="true" className="size-3.5" />{campaignName}</Link>}
            {deal.thread_id && <Link href={`/app/unibox/${deal.thread_id}`} className="flex items-center gap-2 text-sky-700 hover:underline"><MessageSquare aria-hidden="true" className="size-3.5" />{t("dc.openReply")}</Link>}
            {!deal.contact_id && !deal.campaign_id && !deal.thread_id && <p className="text-slate-500">{t("dc.noRelated")}</p>}
            <p className="text-[11.5px] text-slate-400">{t("dc.createdOn", { date: dateFmt.format(new Date(deal.created_at)) })}</p>
          </Card>
          {canWrite && (
            <Card className="flex flex-col gap-3">
              <h2 className="text-[10px] font-medium tracking-[0.14em] text-red-600 uppercase">{t("dc.deleteTitle")}</h2>
              <p className="text-[12px] text-slate-600">{t("dc.deleteHint")}</p>
              <form action={deleteDeal.bind(null, id)}><Button type="submit" variant="danger">{t("dc.delete")}</Button></form>
            </Card>
          )}
        </aside>
      </div>
    </PageFrame>
  );
}
