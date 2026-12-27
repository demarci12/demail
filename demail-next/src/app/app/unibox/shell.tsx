import { LocalTime } from "@/components/ui/local-time";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { Archive, Inbox, Mail, MailOpen, PenSquare, RefreshCw } from "lucide-react";
import { getOrgContext } from "@/lib/org";
import { Alert } from "@/components/ui/card";
import { buttonClass } from "@/components/ui/button";
import { INTENTS, isIntent, type Intent } from "@/lib/ai/shared";
import { getLocale, getT } from "@/lib/i18n/server";
import { tLabel } from "@/lib/i18n";
import { decodeCursor, encodeCursor, isUuid, olderThreadFilter } from "@/lib/api/pagination";
import { syncNow } from "./actions";
import { deafMailboxes } from "@/lib/mail/reply-transport";
import { UniboxLive } from "./live";

const PAGE = 30;
export type UniboxSearch = { error?: string; mailbox?: string; status?: string; unread?: string; intent?: string; before?: string; cursor?: string; campaign?: string };

export const INTENT_DOT: Record<Intent, string> = {
  interested: "bg-emerald-500",
  meeting: "bg-sky-500",
  question: "bg-violet-500",
  not_interested: "bg-slate-400",
  unsubscribe: "bg-red-500",
  out_of_office: "bg-amber-500",
  referral: "bg-cyan-500",
  other: "bg-slate-300",
};

export function initials(text: string) {
  const parts = text.replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts[1]?.[0] ?? "")).toUpperCase();
}

// Filter rail and conversation list shared by the unibox and an open conversation; children fill the right pane.
export async function UniboxShell({ sp, selectedId, children }: { sp: UniboxSearch; selectedId?: string; children: ReactNode }) {
  const { supabase, org, canWrite } = await getOrgContext();
  const tr = await getT();
  const locale = await getLocale();
  const campaignId = sp.campaign && isUuid(sp.campaign) ? sp.campaign : null;
  if (sp.campaign) {
    if (!campaignId) notFound();
    const { data: campaign, error } = await supabase.from("campaigns").select("id")
      .eq("organization_id", org.id).eq("id", campaignId).maybeSingle();
    if (error) throw new Error("Could not load campaign");
    if (!campaign) notFound();
  }
  const status = sp.status === "archived" ? "archived" : sp.status === "open" || sp.unread === "1" || !campaignId ? "open" : "all";
  const [{ data: boxes }, { data: servers }] = await Promise.all([
    supabase.from("mailboxes").select("id, email, provider, status, reply_to, last_synced_at").eq("organization_id", org.id).order("email"),
    supabase.from("mailbox_servers").select("mailbox_id, smtp_host, imap_host").eq("organization_id", org.id),
  ]);
  const mailboxes = boxes ?? [];
  // Active mailboxes whose replies never reach Demail, so the unibox can say why it stays empty.
  const serverOf = new Map((servers ?? []).map((x) => [x.mailbox_id, x]));
  const deaf = deafMailboxes(mailboxes.map((m) => ({ ...m, mailbox_servers: serverOf.get(m.id) ?? null })));
  const unheard = mailboxes.filter((m) => m.status === "active" && deaf.has(m.id));
  const inboxMailboxes = mailboxes.filter((m) => m.provider !== "resend");
  const mailboxId = sp.mailbox && mailboxes.some((m) => m.id === sp.mailbox) ? sp.mailbox : undefined;
  const intent = sp.intent === "unclassified" || isIntent(sp.intent) ? sp.intent : undefined;
  const unread = sp.unread === "1";
  const before = sp.before && !Number.isNaN(Date.parse(sp.before)) ? sp.before : null;
  let cursor: ReturnType<typeof decodeCursor> | null = null;
  if (sp.cursor) {
    try {
      cursor = decodeCursor(sp.cursor);
    } catch {
      // Stale or malformed links open the newest page.
    }
  }
  let q = supabase.from("threads").select("*").eq("organization_id", org.id)
    .order("last_message_at", { ascending: false }).order("id", { ascending: false }).limit(PAGE + 1);
  if (status !== "all") q = q.eq("status", status);
  let badge = supabase.from("threads").select("id", { count: "exact", head: true }).eq("organization_id", org.id)
    .eq("status", "open").eq("is_unread", true);
  if (campaignId) {
    q = q.eq("campaign_id", campaignId);
    badge = badge.eq("campaign_id", campaignId);
  }
  if (mailboxId) {
    q = q.eq("mailbox_id", mailboxId);
    badge = badge.eq("mailbox_id", mailboxId);
  }
  if (unread) q = q.eq("is_unread", true);
  if (intent === "unclassified") {
    q = q.is("intent", null);
    badge = badge.is("intent", null);
  } else if (intent) {
    q = q.eq("intent", intent);
    badge = badge.eq("intent", intent);
  }
  if (cursor) q = q.or(olderThreadFilter(cursor));
  else if (before) q = q.lt("last_message_at", before);
  const [{ data, error: threadsError }, { count: unreadCount }] = await Promise.all([q, badge]);
  const rows = data ?? [];
  const threads = rows.slice(0, PAGE);
  const contactIds = [...new Set(threads.map((t) => t.contact_id).filter((v): v is string => !!v))];
  const { data: contactRows } = contactIds.length ? await supabase.from("contacts").select("id, email, first_name, last_name").eq("organization_id", org.id).in("id", contactIds) : { data: [] };
  const contacts = new Map((contactRows ?? []).map((c) => [c.id, c]));

  const filters = { campaign: campaignId ?? undefined, status: status !== "all" && (campaignId || status === "archived") ? status : undefined, mailbox: mailboxId, unread: unread ? "1" : undefined, intent };
  const query = (over: Partial<typeof filters> & { cursor?: string } = {}) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...filters, ...over })) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `?${s}` : "";
  };
  const listHref = (over: Partial<typeof filters> & { cursor?: string } = {}) => `/app/unibox${query(over)}`;
  const last = threads[threads.length - 1];
  const position = cursor ? { cursor: sp.cursor } : before ? { before } : {};
  const nextHref = rows.length > PAGE ? listHref({ cursor: encodeCursor({ t: last.last_message_at, id: last.id }) }) : null;

  const railItem = (active: boolean, href: string, icon: ReactNode, label: string, count?: number | null) => (
    <Link key={href} href={href} aria-current={active ? "page" : undefined}
      className={`flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] transition-colors ${active ? "bg-sky-50 font-medium text-sky-800" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"}`}>
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {!!count && <span className="text-[11px] text-slate-500 tabular-nums">{count}</span>}
    </Link>
  );
  const railLabel = (text: string) => <h2 className="mt-4 mb-1 px-2.5 text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase first:mt-0">{text}</h2>;

  return (
    <div className="-mx-4 -my-6 flex flex-col sm:-mx-6 lg:-mx-8 lg:h-[calc(100dvh-3.5rem)]">
      <UniboxLive organizationId={org.id} />
      <div className="flex min-h-12 shrink-0 flex-wrap items-center gap-3 border-b border-slate-200 px-4 py-2 sm:px-6 lg:px-8">
        <h1 className="text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">{tr(campaignId ? "ub.campaignReplies" : "ub.inbox")}</h1>
        <span aria-hidden="true" className="h-4 w-px bg-slate-200" />
        <span className="text-[13px] text-slate-700"><span className="font-medium text-slate-900 tabular-nums">{unreadCount ?? "—"}</span> {tr("ub.unread").toLowerCase()}</span>
        {campaignId && <Link href={`/app/campaigns/${campaignId}`} className="text-[13px] text-sky-700 hover:underline">{tr("ub.campaignWord")}</Link>}
        {canWrite && (
          <div className="ml-auto flex items-center gap-2">
            <form action={syncNow}>
              <button type="submit" className={buttonClass("secondary")}>
                <RefreshCw aria-hidden="true" className="size-3.5" />
                {tr("ub.sync")}
              </button>
            </form>
            <Link href="/app/unibox/compose" className={buttonClass("primary")}>
              <PenSquare aria-hidden="true" className="size-3.5" />
              {tr("ub.compose")}
            </Link>
          </div>
        )}
      </div>
      {sp.error && <div className="px-4 pt-3 sm:px-6 lg:px-8"><Alert>{sp.error}</Alert></div>}

      <div className="grid min-h-0 flex-1 lg:grid-cols-[13rem_22rem_minmax(0,1fr)]">
        <nav aria-label={tr("nav.unibox")} className="hidden min-h-0 overflow-y-auto border-r border-slate-200 bg-[var(--sidebar)] p-2 lg:block">
          {railLabel(tr("ub.inbox"))}
          {railItem(status === (campaignId ? "all" : "open") && !unread, listHref({ status: undefined, unread: undefined }), <Inbox aria-hidden="true" className="size-4 shrink-0" strokeWidth={1.75} />, tr("ub.all"))}
          {campaignId && railItem(status === "open" && !unread, listHref({ status: "open", unread: undefined }), <MailOpen aria-hidden="true" className="size-4 shrink-0" strokeWidth={1.75} />, tr("ub.open"))}
          {railItem(status === "open" && unread, listHref({ status: "open", unread: "1" }), <Mail aria-hidden="true" className="size-4 shrink-0" strokeWidth={1.75} />, tr("ub.unread"), unreadCount)}
          {railItem(status === "archived", listHref({ status: "archived", unread: undefined }), <Archive aria-hidden="true" className="size-4 shrink-0" strokeWidth={1.75} />, tr("ub.archived"))}
          {inboxMailboxes.length > 0 && (
            <>
              {railLabel(tr("ub.mailboxes"))}
              {railItem(!mailboxId, listHref({ mailbox: undefined }), <MailOpen aria-hidden="true" className="size-4 shrink-0" strokeWidth={1.75} />, tr("ub.allMailboxes"))}
              {inboxMailboxes.map((m) => railItem(mailboxId === m.id, listHref({ mailbox: m.id }),
                <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${m.status === "active" ? "bg-emerald-500" : "bg-slate-300"}`} />, m.email))}
            </>
          )}
          {railLabel(tr("ub.categories"))}
          {railItem(intent === "unclassified", listHref({ intent: intent === "unclassified" ? undefined : "unclassified" }),
            <span aria-hidden="true" className="size-2 shrink-0 rounded-full border border-slate-400" />, tr("ub.unclassified"))}
          {INTENTS.map((i) => railItem(intent === i, listHref({ intent: intent === i ? undefined : i }),
            <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${INTENT_DOT[i]}`} />, tLabel(tr, "in", i)))}
        </nav>

        <section aria-label={tr("ub.inbox")} className={`min-h-0 flex-col overflow-y-auto border-r border-slate-200 ${selectedId ? "hidden lg:flex" : "flex"}`}>
          <div className="flex gap-1.5 overflow-x-auto border-b border-slate-200 px-4 py-2 lg:hidden">
            {[
              { label: tr("ub.all"), active: status === (campaignId ? "all" : "open") && !unread, href: listHref({ status: undefined, unread: undefined }) },
              ...(campaignId ? [{ label: tr("ub.open"), active: status === "open" && !unread, href: listHref({ status: "open", unread: undefined }) }] : []),
              { label: tr("ub.unread"), active: status === "open" && unread, href: listHref({ status: "open", unread: "1" }) },
              { label: tr("ub.archived"), active: status === "archived", href: listHref({ status: "archived", unread: undefined }) },
              { label: tr("ub.unclassified"), active: intent === "unclassified", href: listHref({ intent: intent === "unclassified" ? undefined : "unclassified" }) },
            ].map((chip) => (
              <Link key={chip.label} href={chip.href} aria-current={chip.active ? "page" : undefined}
                className={`shrink-0 rounded-full border px-3 py-1 text-[12px] ${chip.active ? "border-sky-200 bg-sky-50 text-sky-800" : "border-slate-200 text-slate-600"}`}>
                {chip.label}
              </Link>
            ))}
          </div>
          {unheard.length > 0 && (
            <p className="border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-[12px] break-words text-amber-900">
              {tr("ub.deaf", { emails: unheard.map((m) => m.email).join(", ") })}{" "}
              {unheard.map((m, i) => (
                <span key={m.id}>
                  {i > 0 && " · "}
                  <Link href={m.provider === "smtp" ? `/app/mailboxes/inbox/${m.id}` : "/app/mailboxes"} className="font-medium underline">
                    {(() => { const fix = tr(serverOf.get(m.id)?.smtp_host === "smtp.resend.com" ? "ub.deafFixResend" : "ub.deafFix"); return unheard.length > 1 ? `${fix}: ${m.email}` : fix; })()}
                  </Link>
                </span>
              ))}
            </p>
          )}
          {threadsError ? <div className="p-4"><Alert>{tr("ub.loadError")}</Alert></div> : (
            <ul>
              {threads.map((t) => {
                const c = t.contact_id ? contacts.get(t.contact_id) : undefined;
                const who = c ? [c.first_name, c.last_name].filter(Boolean).join(" ") || c.email : tr("ub.unknown");
                const selected = t.id === selectedId;
                return (
                  <li key={t.id} className="border-b border-slate-100">
                    <Link href={`/app/unibox/${t.id}${query(position)}`} aria-current={selected ? "page" : undefined}
                      className={`flex gap-3 border-l-2 px-4 py-3 transition-colors ${selected ? "border-sky-500 bg-sky-50/70" : "border-transparent hover:bg-slate-50"}`}>
                      <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-sky-50 text-[11px] font-semibold text-sky-700">{initials(who)}</span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className={`min-w-0 truncate text-[13px] ${t.is_unread ? "font-semibold text-slate-900" : "font-medium text-slate-800"}`}>{who}</span>
                          {t.is_unread && <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-sky-500" />}
                          <span className="ml-auto shrink-0 text-[11px] text-slate-500"><LocalTime iso={t.last_message_at} locale={locale} style="short" /></span>
                        </span>
                        <span className={`block truncate text-[12.5px] ${t.is_unread ? "text-slate-900" : "text-slate-700"}`}>{t.subject || tr("ub.nosubject")}</span>
                        {t.snippet && <span className="block truncate text-[12px] text-slate-500">{t.snippet}</span>}
                        {t.intent && isIntent(t.intent) && (
                          <span className="mt-1 inline-flex items-center gap-1 text-[11px] text-slate-500">
                            <span aria-hidden="true" className={`size-1.5 rounded-full ${INTENT_DOT[t.intent]}`} />
                            {tLabel(tr, "in", t.intent)}
                          </span>
                        )}
                      </span>
                    </Link>
                  </li>
                );
              })}
              {threads.length === 0 && (
                <li className="p-5 text-[13px] text-slate-500">
                  {campaignId ? tr("ub.noCampaignReplies") : inboxMailboxes.length === 0 ? (
                    <>
                      {tr("ub.noMailbox")} <Link href="/app/mailboxes" className="text-sky-700 hover:underline">{tr("ub.connectOne")}</Link>
                    </>
                  ) : tr("ub.empty")}
                </li>
              )}
            </ul>
          )}
          {(cursor || before) && <Link href={listHref()} className="mx-4 mt-4 self-start text-[13px] text-sky-700 hover:underline">{tr("ub.newestThreads")}</Link>}
          {nextHref && <Link href={nextHref} className="m-4 self-start text-[13px] text-sky-700 hover:underline">{tr("ub.older")}</Link>}
        </section>

        <section className={`min-h-0 min-w-0 flex-col overflow-y-auto ${selectedId ? "flex" : "hidden lg:flex"}`}>
          {children}
        </section>
      </div>
    </div>
  );
}

export function UniboxPlaceholder({ text }: { text: string }) {
  return (
    <div className="grid flex-1 place-items-center p-8 text-center">
      <div className="flex flex-col items-center gap-2 text-[13px] text-slate-500">
        <Inbox aria-hidden="true" className="size-8 text-slate-300" strokeWidth={1.5} />
        {text}
      </div>
    </div>
  );
}
