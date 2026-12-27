import { ReplySnapshot } from "../reply-snapshot";
import { threadHistory } from "@/lib/thread-history";
import { LocalTime } from "@/components/ui/local-time";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getOrgContext } from "@/lib/org";
import { Archive, ArchiveRestore, ArrowLeft, Ban, CalendarPlus, Handshake, Reply, Sparkles } from "lucide-react";
import { Alert } from "@/components/ui/card";
import { Button, buttonClass } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { KeepForm } from "@/components/ui/keep-form";
import { SubmitButton } from "@/components/ui/submit-button";
import { getT } from "@/lib/i18n/server";
import { isIntent } from "@/lib/ai/shared";
import { tLabel } from "@/lib/i18n";
import { findBlock } from "@/lib/suppress";
import { ConfirmRemove } from "@/components/ui/confirm-remove";
import { blockPerson, discardReplyDraft, draftReplyWithAi, replyToThread, setThreadStatus } from "../actions";
import { INTENT_DOT, initials, UniboxShell, type UniboxSearch } from "../shell";
import { MarkRead } from "../mark-read";
export default async function ThreadPage({ params, searchParams }: { params: Promise<{ threadId: string }>; searchParams: Promise<UniboxSearch & { drafted?: string; history?: string }> }) {
  const { threadId } = await params;
  const { drafted, history, ...sp } = await searchParams;
  const error = sp.error;
  const t = await getT();
  const { supabase, org, canWrite: writer } = await getOrgContext();
  if (!/^[0-9a-f-]{36}$/i.test(threadId)) notFound();
  const { data: thread } = await supabase.from("threads").select("*").eq("id", threadId).eq("organization_id", org.id).maybeSingle();
  if (!thread) notFound();
  const archived = thread.status === "archived";
  const backQuery = new URLSearchParams(Object.entries(sp).filter((e): e is [string, string] => ["campaign", "status", "mailbox", "unread", "intent", "cursor", "before"].includes(e[0]) && typeof e[1] === "string")).toString();
  const inboxHref = backQuery ? `/app/unibox?${backQuery}` : archived ? "/app/unibox?status=archived" : "/app/unibox";
  const latestHref = `/app/unibox/${thread.id}${backQuery ? "?" + backQuery : ""}`;
  const canWrite = writer && history === undefined;
  const [page, { data: contact }, { data: campaign }, { data: mailbox }] = await Promise.all([
    threadHistory(supabase, org.id, thread.id, history),
    thread.contact_id ? supabase.from("contacts").select("id, email, first_name, last_name").eq("id", thread.contact_id).eq("organization_id", org.id).maybeSingle() : Promise.resolve({ data: null }),
    thread.campaign_id ? supabase.from("campaigns").select("id, name").eq("id", thread.campaign_id).eq("organization_id", org.id).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("mailboxes").select("email").eq("id", thread.mailbox_id).eq("organization_id", org.id).maybeSingle(),
  ]);
  if (!page || (history === undefined && page.list.at(-1)?.sent_at !== thread.last_message_at)) return (
    <UniboxShell sp={sp} selectedId={thread.id}>
      <div className="space-y-3 p-4">
        <Alert>{t("ub.historyFailed")}</Alert>
        <Link className="mr-4 text-sky-700 underline" href={inboxHref}>{t("ub.back")}</Link>
        <Link className="text-sky-700 underline" href={latestHref}>{t("ub.latestMessages")}</Link>
      </div>
    </UniboxShell>
  );
  const { list, older } = page;
  const [{ data: aiSettings }, { data: draft }, { data: intentRows }, { data: deal }, { count: sentCount }] = await Promise.all([
    canWrite ? supabase.from("ai_settings").select("enabled").eq("organization_id", org.id).maybeSingle() : { data: null },
    canWrite ? supabase.from("ai_drafts").select("id, body").eq("organization_id", org.id).eq("thread_id", thread.id).eq("kind", "reply").eq("status", "draft").order("created_at", { ascending: false }).limit(1).maybeSingle() : { data: null },
    supabase.from("reply_intents").select("thread_message_id, intent, summary").in("thread_message_id", list.map(m => m.id)).eq("thread_id", thread.id).eq("organization_id", org.id).eq("status", "done"),
    supabase.from("deals").select("id").eq("thread_id", thread.id).eq("organization_id", org.id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    // A sliding 50-message window must not reset an unsent draft when a reply arrives.
    canWrite && older ? supabase.from("thread_messages").select("id", { count: "exact", head: true })
      .eq("organization_id", org.id).eq("thread_id", thread.id).eq("direction", "out")
      : { count: list.filter(m => m.direction === "out").length },
  ]);
  const intents = new Map((intentRows ?? []).map((r) => [r.thread_message_id, r]));
  const person = contact?.email ?? list.findLast((m) => m.direction === "in" && m.kind === "reply")?.from_email ?? null;
  const block = person ? await findBlock(supabase, org.id, person) : null;
  const askedToStop = !block && thread.intent === "unsubscribe" && canWrite && !!person;
  const contactName = contact ? [contact.first_name, contact.last_name].filter(Boolean).join(" ") || contact.email : null;
  return (
    <UniboxShell sp={{ ...sp, error: undefined }} selectedId={thread.id}>
      {canWrite && thread.is_unread && <MarkRead threadId={thread.id} lastMessageAt={thread.last_message_at} />}
      <div className="sticky top-0 z-10 flex min-h-12 md:top-14 lg:top-0 shrink-0 items-center gap-3 border-b border-slate-200 bg-white px-4 py-2 sm:px-6">
        <Link href={inboxHref} className="grid size-7 shrink-0 place-items-center rounded-md text-slate-500 hover:bg-slate-100 lg:hidden" title={t("ub.back")}>
          <ArrowLeft aria-hidden="true" className="size-4" />
          <span className="sr-only">{t("ub.back")}</span>
        </Link>
        <span className="hidden text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase sm:inline">{t("ub.thread")}</span>
        <span aria-hidden="true" className="hidden h-4 w-px bg-slate-200 sm:inline" />
        <h1 className="min-w-0 flex-1 truncate text-[13px] font-medium text-slate-900">{thread.subject || t("ub.nosubject")}</h1>
        {deal ? (
          <Link href={`/app/deals/${deal.id}`} className={buttonClass("ghost")}><Handshake aria-hidden="true" className="size-4" /><span className="hidden sm:inline">{t("dc.openDeal")}</span></Link>
        ) : canWrite && (
          <Link href={`/app/deals/new?thread=${thread.id}`} className={buttonClass("ghost")}><Handshake aria-hidden="true" className="size-4" /><span className="hidden sm:inline">{t("dc.createDeal")}</span></Link>
        )}
        {canWrite && (
          <Link href={deal ? `/app/deals/meetings/new?deal=${deal.id}` : `/app/deals/meetings/new?thread=${thread.id}`} className={buttonClass("ghost")}><CalendarPlus aria-hidden="true" className="size-4" /><span className="hidden sm:inline">{t("mt.schedule")}</span></Link>
        )}
        {canWrite && person && !block && !askedToStop && (
          <ConfirmRemove action={blockPerson.bind(null, thread.id)} variant="ghost" floating warning={t("ub.blockSure", { email: person })} confirm={t("ub.blockYes")}
            label={<><Ban aria-hidden="true" className="size-4" /><span className="sr-only sm:not-sr-only">{t("ub.block")}</span></>} />
        )}
        {canWrite && (
          <form action={setThreadStatus.bind(null, thread.id, archived ? "open" : "archived")}>
            <button type="submit" className={buttonClass("ghost")}>
              {archived ? <ArchiveRestore aria-hidden="true" className="size-4" /> : <Archive aria-hidden="true" className="size-4" />}
              {archived ? t("ub.reopen") : t("ub.archive")}
            </button>
          </form>
        )}
      </div>
      <p className="flex flex-wrap gap-x-2 gap-y-1 border-b border-slate-100 bg-slate-50/60 px-4 py-2 text-[12px] text-slate-500 sm:px-6">
        <span>{t("ub.messages", { n: list.length })}</span>
        <span aria-hidden="true">·</span>
        <span>{t("ub.mailboxLine", { email: mailbox?.email ?? t("ub.removed") })}</span>
        {contact && contactName && (
          <>
            <span aria-hidden="true">·</span>
            <Link href={`/app/contacts/${contact.id}`} className="hover:text-sky-700 hover:underline">{t("ub.contactLine", { name: contactName, email: contact.email })}</Link>
          </>
        )}
        {campaign && (
          <>
            <span aria-hidden="true">·</span>
            <span>{t("ub.campaignWord")} <Link href={`/app/campaigns/${campaign.id}`} className="text-sky-700 hover:underline">{campaign.name}</Link></span>
          </>
        )}
      </p>
      {error && <div className="px-4 pt-3 sm:px-6"><Alert>{error}</Alert></div>}
      {block && (
        <div className="px-4 pt-3 sm:px-6">
          <Alert tone="info">
            {t("ub.blocked", { email: person ?? "" })}{" "}
            <Link href={contact ? `/app/contacts/${contact.id}` : "/app/suppression"} className="font-medium underline">{t(contact ? "sp.openContact" : "cd.openBlocks")}</Link>
          </Alert>
        </div>
      )}
      {askedToStop && (
        <form action={blockPerson.bind(null, thread.id)} className="mx-4 mt-3 flex flex-wrap items-center gap-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 sm:mx-6">
          <p className="min-w-0 flex-1 basis-60 text-[13px] text-amber-900">{t("ub.askedToStop")}</p>
          <Button type="submit">{t("ub.blockYes")}</Button>
        </form>
      )}
      {(older || history) && <nav className="flex gap-4 px-4 py-2 text-sm text-sky-700 sm:px-6">
        {older && <Link className="underline" target={history ? undefined : "_blank"} rel="noopener noreferrer"
          href={`${latestHref}${backQuery ? "&" : "?"}history=${older}`}>{t("ub.olderMessages")}</Link>}
        {history && <Link className="underline" href={latestHref}>{t("ub.latestMessages")}</Link>}
      </nav>}
      <ol className="flex-1">
        {list.map((m) => {
          const verdict = m.direction === "in" && m.kind === "reply" ? intents.get(m.id) : undefined;
          const out = m.direction === "out";
          const name = out ? t("ub.you") : m.from_name || m.from_email || t("ub.unknown");
          return (
            <li key={m.id} className="flex gap-3 border-b border-slate-100 px-4 py-4 sm:px-6">
              <span aria-hidden="true" className={`grid size-8 shrink-0 place-items-center rounded-full text-[11px] font-semibold ${out ? "bg-slate-100 text-slate-600" : "bg-sky-50 text-sky-700"}`}>
                {out ? "ME" : initials(name)}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-[13px] font-medium text-slate-900">{name}</span>
                  {!out && m.from_name && <span className="text-[12px] text-slate-500">{m.from_email}</span>}
                  {m.kind !== "sent" && m.kind !== "reply" && <span className="rounded bg-slate-100 px-1.5 text-[11px] text-slate-600">{tLabel(t, "ub.kind", m.kind)}</span>}
                  <span className="ml-auto text-[11px] text-slate-500"><LocalTime iso={m.sent_at} /></span>
                </div>
                <pre className="mt-2 font-sans text-[13.5px] leading-relaxed whitespace-pre-wrap text-slate-800 [overflow-wrap:anywhere]">{m.body_text}</pre>
                {verdict?.intent && (
                  <p className="mt-2 flex flex-wrap items-center gap-2 text-[12px] text-slate-500">
                    <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-2 py-0.5 text-slate-600">
                      {isIntent(verdict.intent) && <span aria-hidden="true" className={`size-1.5 rounded-full ${INTENT_DOT[verdict.intent]}`} />}
                      {tLabel(t, "in", verdict.intent)}
                    </span>
                    {verdict.summary && <span>{t("ub.aiSummary", { text: verdict.summary })}</span>}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {canWrite && (
        <div className="sticky bottom-0 border-t border-slate-200 bg-white px-4 py-3 sm:px-6">
          {draft && <div className="mb-2"><Alert tone="info">{t("ub.aiDraft")}</Alert></div>}
          <KeepForm key={sentCount} keep={`reply:${thread.id}`} action={replyToThread.bind(null, thread.id)} className="flex flex-col gap-2">
            <ReplySnapshot key={thread.id} latest={list[list.length - 1].id} count={page.count} warning={t("ub.changedReply")} accept={t("ub.acceptChanges")} />
            <label className="sr-only" htmlFor="body">{t("ub.reply")}</label>
            <textarea
              key={draft?.id ?? "empty"}
              id="body"
              name="body"
              required
              maxLength={20000}
              rows={4}
              placeholder={t("ub.reply")}
              defaultValue={draft?.body ?? ""}
              autoFocus={!!drafted && !!draft}
              className="w-full resize-y rounded-md border border-slate-200 p-3 text-[13px] shadow-xs placeholder:text-slate-500 focus:border-sky-400 focus:ring-2 focus:ring-sky-100 focus:outline-none"
            />
            {draft && <input type="hidden" name="draft_id" value={draft.id} />}
            <div className="flex flex-wrap items-center gap-2">
              <SubmitButton className={buttonClass("primary")}>
                <Reply aria-hidden="true" className="size-3.5" />
                {t("ub.sendReply")}
              </SubmitButton>
              {draft && (
                <button type="submit" formAction={discardReplyDraft.bind(null, thread.id, draft.id)} formNoValidate className={buttonClass("ghost")}>
                  {t("ub.discardDraft")}
                </button>
              )}
            </div>
          </KeepForm>
          {aiSettings?.enabled && (
            <form action={draftReplyWithAi.bind(null, thread.id)} className="mt-2 flex flex-wrap items-center gap-2">
              <Sparkles aria-hidden="true" className="size-4 text-violet-500" />
              <Input name="instruction" maxLength={1000} placeholder={t("ub.instruction")} className="min-w-0 flex-1" aria-label={t("ub.instructionLabel")} />
              <Button type="submit" variant="secondary">{t("ub.draftReply")}</Button>
            </form>
          )}
        </div>
      )}
    </UniboxShell>
  );
}
