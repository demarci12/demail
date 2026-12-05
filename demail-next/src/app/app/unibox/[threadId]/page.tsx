import Link from "next/link";
import { notFound } from "next/navigation";
import { getOrgContext } from "@/lib/org";
import { Alert, Card, PageHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getT } from "@/lib/i18n/server";
import { tLabel } from "@/lib/i18n";
import { discardReplyDraft, draftReplyWithAi, replyToThread, setThreadStatus } from "../actions";
import { UniboxLive } from "../live";
import { MarkRead } from "../mark-read";
export default async function ThreadPage({ params, searchParams }: { params: Promise<{ threadId: string }>; searchParams: Promise<{ error?: string; drafted?: string }> }) {
  const { threadId } = await params;
  const { error, drafted } = await searchParams;
  const t = await getT();
  const { supabase, org, canWrite } = await getOrgContext();
  if (!/^[0-9a-f-]{36}$/i.test(threadId)) notFound();
  const { data: thread } = await supabase.from("threads").select("*").eq("id", threadId).eq("organization_id", org.id).maybeSingle();
  if (!thread) notFound();
  const [{ data: messages }, { data: contact }, { data: campaign }, { data: mailbox }, { data: recentThreads }] = await Promise.all([
    supabase.from("thread_messages").select("*").eq("thread_id", thread.id).eq("organization_id", org.id).order("sent_at", { ascending: true }),
    thread.contact_id ? supabase.from("contacts").select("id, email, first_name, last_name").eq("id", thread.contact_id).eq("organization_id", org.id).maybeSingle() : Promise.resolve({ data: null }),
    thread.campaign_id ? supabase.from("campaigns").select("id, name").eq("id", thread.campaign_id).eq("organization_id", org.id).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("mailboxes").select("email").eq("id", thread.mailbox_id).eq("organization_id", org.id).maybeSingle(),
    supabase.from("threads").select("id, subject, snippet, is_unread").eq("organization_id", org.id).eq("status", thread.status)
      .neq("id", thread.id).order("last_message_at", { ascending: false }).order("id").limit(15),
  ]);
  const [{ data: aiSettings }, { data: draft }, { data: intentRows }] = await Promise.all([
    supabase.from("ai_settings").select("enabled").eq("organization_id", org.id).maybeSingle(),
    supabase.from("ai_drafts").select("id, body").eq("organization_id", org.id).eq("thread_id", thread.id).eq("kind", "reply").eq("status", "draft").order("created_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("reply_intents").select("thread_message_id, intent, summary").eq("thread_id", thread.id).eq("organization_id", org.id).eq("status", "done"),
  ]);
  const intents = new Map((intentRows ?? []).map((r) => [r.thread_message_id, r]));
  const archived = thread.status === "archived";
  const inboxHref = archived ? "/app/unibox?status=archived" : "/app/unibox";
  const conversations = [thread, ...(recentThreads ?? [])];
  return (
    <div className="grid max-w-6xl items-start gap-5 xl:grid-cols-[17rem_minmax(0,1fr)]">
      <aside className="hidden min-w-0 overflow-hidden rounded-xl border border-slate-200 xl:sticky xl:top-6 xl:block">
        <Link href={inboxHref} className="block border-b border-slate-200 bg-slate-50 px-3 py-3 text-sm font-semibold text-slate-800">
          {archived ? t("ub.archived") : t("nav.unibox")}
        </Link>
        <nav aria-label={t("nav.unibox")} className="max-h-[calc(100dvh-8rem)] overflow-y-auto">
          <ul className="divide-y divide-slate-100">
            {conversations.map((conversation) => {
              const selected = conversation.id === thread.id;
              return (
                <li key={conversation.id}>
                  <Link href={`/app/unibox/${conversation.id}`} aria-current={selected ? "page" : undefined}
                    className={`block px-3 py-2.5 text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-teal-700 ${selected ? "bg-teal-50 font-semibold text-teal-950" : "hover:bg-slate-50"}`}>
                    <span className={`block truncate ${conversation.is_unread ? "font-semibold" : ""}`}>{conversation.subject || t("ub.nosubject")}</span>
                    {conversation.snippet && <span className="block truncate text-xs font-normal text-slate-600">{conversation.snippet}</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </aside>
      <div className="flex min-w-0 flex-col gap-4">
        <UniboxLive organizationId={org.id} />
        {canWrite && thread.is_unread && <MarkRead threadId={thread.id} />}
        <Link href={inboxHref} className="text-sm text-slate-600 underline xl:hidden">
          {t("ub.back")}
        </Link>
        <PageHeader
          title={thread.subject || t("ub.nosubject")}
          actions={canWrite && (
            <form action={setThreadStatus.bind(null, thread.id, archived ? "open" : "archived")}>
              <Button type="submit" variant="secondary">
                {archived ? t("ub.reopen") : t("ub.archive")}
              </Button>
            </form>
          )}
        />
        <p className="text-sm text-slate-600">
          {t("ub.mailboxLine", { email: mailbox?.email ?? t("ub.removed") })}
          {contact && <> · {t("ub.contactLine", { name: [contact.first_name, contact.last_name].filter(Boolean).join(" ") || contact.email, email: contact.email })}</>}
          {campaign && (
            <>
              {" "}· {t("ub.campaignWord")} <Link href={`/app/campaigns/${campaign.id}`} className="underline">{campaign.name}</Link>
              {" "}· <Link href={`/app/unibox?campaign=${campaign.id}`} className="underline">{t("ub.campaignReplies")}</Link>
            </>
          )}
        </p>
        {error && <Alert>{error}</Alert>}
        <div className="flex flex-col gap-3">
          {(messages ?? []).map((m) => {
            const verdict = m.direction === "in" && m.kind === "reply" ? intents.get(m.id) : undefined;
            return (
              <Card key={m.id} className={m.direction === "out" ? "bg-slate-50" : ""}>
                <div className="mb-2 flex flex-wrap justify-between gap-2 text-xs text-slate-500">
                  <span>
                    {m.direction === "out" ? t("ub.you") : m.from_name || m.from_email}
                    {m.kind !== "sent" && m.kind !== "reply" && <span className="ml-2 rounded bg-slate-200 px-1.5 py-0.5">{tLabel(t, "ub.kind", m.kind)}</span>}
                  </span>
                  <time dateTime={m.sent_at}>{new Date(m.sent_at).toLocaleString()}</time>
                </div>
                <pre className="whitespace-pre-wrap [overflow-wrap:anywhere] font-sans text-sm">{m.body_text}</pre>
                {verdict?.intent && (
                  <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="rounded bg-slate-100 px-1.5 text-slate-600">{tLabel(t, "in", verdict.intent)}</span>
                    {verdict.summary && <span>{t("ub.aiSummary", { text: verdict.summary })}</span>}
                  </p>
                )}
              </Card>
            );
          })}
        </div>
        {canWrite && <Card>
          {draft && (
            <div className="mb-3">
              <Alert tone="info">{t("ub.aiDraft")}</Alert>
            </div>
          )}
          <form action={replyToThread.bind(null, thread.id)} className="flex flex-col gap-2">
            <label className="text-xs font-medium text-slate-600" htmlFor="body">
              {t("ub.reply")}
            </label>
            <textarea
              key={draft?.id ?? "empty"}
              id="body"
              name="body"
              required
              maxLength={20000}
              rows={6}
              defaultValue={draft?.body ?? ""}
              autoFocus={!!drafted && !!draft}
              className="w-full rounded-md border border-slate-300 p-3 text-sm focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-100"
            />
            {draft && <input type="hidden" name="draft_id" value={draft.id} />}
            <div>
              <Button type="submit">{t("ub.sendReply")}</Button>
            </div>
          </form>
          {draft && (
            <form action={discardReplyDraft.bind(null, thread.id, draft.id)} className="mt-2">
              <Button type="submit" variant="secondary">
                {t("ub.discardDraft")}
              </Button>
            </form>
          )}
          {aiSettings?.enabled && (
            <form action={draftReplyWithAi.bind(null, thread.id)} className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3">
              <Input name="instruction" maxLength={1000} placeholder={t("ub.instruction")} className="min-w-0 flex-1" aria-label={t("ub.instructionLabel")} />
              <Button type="submit" variant="secondary">
                {t("ub.draftReply")}
              </Button>
            </form>
          )}
        </Card>}
      </div>
    </div>
  );
}
