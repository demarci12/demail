import Link from "next/link";
import { CheckCheck, Handshake, Megaphone, MessageSquare, ServerCrash, ClipboardList } from "lucide-react";
import { getOrgContext } from "@/lib/org";
import { getLocale, getT } from "@/lib/i18n/server";
import { NOTIFICATION_CATEGORIES, renderNotification } from "@/lib/notifications";
import { Alert, Card, EmptyState, PageFrame, SectionLabel } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { clearRead, markAllRead, openNotification, saveNotificationSettings } from "./actions";

const ICON = { reply: MessageSquare, mailbox: ServerCrash, campaign: Megaphone, deal: Handshake, form: ClipboardList } as const;
const CAT = {
  reply: ["nt.cat_reply", "nt.catHint_reply"],
  mailbox: ["nt.cat_mailbox", "nt.catHint_mailbox"],
  campaign: ["nt.cat_campaign", "nt.catHint_campaign"],
  deal: ["nt.cat_deal", "nt.catHint_deal"],
  form: ["nt.cat_form", "nt.catHint_form"],
} as const;
const MSG = { cleared: "nt.cleared", settingsSaved: "nt.settingsSaved" } as const;

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ filter?: string; msg?: string }> }) {
  const sp = await searchParams;
  const unreadOnly = sp.filter === "unread";
  const { supabase, org, user } = await getOrgContext();
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  let query = supabase.from("notifications").select("id, category, params, link, count, read_at, created_at").eq("user_id", user.id).eq("organization_id", org.id);
  if (unreadOnly) query = query.is("read_at", null);
  const [{ data: rows, error }, { data: settings }] = await Promise.all([
    query.order("created_at", { ascending: false }).limit(100),
    supabase.from("notification_settings").select("muted").eq("user_id", user.id).maybeSingle(),
  ]);
  const missing = error?.code === "42P01" || error?.code === "PGRST205";
  const list = rows ?? [];
  const unread = list.filter((n) => !n.read_at).length;
  const muted = new Set(settings?.muted ?? []);
  const when = new Intl.DateTimeFormat(locale === "hu" ? "hu-HU" : "en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  const chip = (active: boolean) => `rounded-full border px-2.5 py-0.5 text-[12px] ${active ? "border-slate-900 text-slate-900" : "border-slate-200 text-slate-500 hover:border-slate-300"}`;
  const notice = sp.msg && sp.msg in MSG ? t(MSG[sp.msg as keyof typeof MSG]) : null;

  return (
    <PageFrame
      label={t("nt.title")}
      meta={unread > 0 ? t("nt.unreadN", { n: unread }) : undefined}
      actions={unread > 0 ? <form action={markAllRead}><Button type="submit" variant="secondary"><CheckCheck aria-hidden="true" className="size-3.5" />{t("nt.markAll")}</Button></form> : undefined}
      className="max-w-3xl"
    >
      {notice && <Alert tone="info">{notice}</Alert>}
      {sp.msg === "settingsError" && <Alert>{t("nt.settingsError")}</Alert>}
      {missing && <Alert tone="info">{t("nt.migration")}</Alert>}
      {!missing && (
        <>
          <div className="flex items-center gap-1" role="group" aria-label={t("nt.title")}>
            <Link href="/app/notifications" className={chip(!unreadOnly)} aria-current={!unreadOnly ? "true" : undefined}>{t("nt.all")}</Link>
            <Link href="/app/notifications?filter=unread" className={chip(unreadOnly)} aria-current={unreadOnly ? "true" : undefined}>{t("nt.unread")}</Link>
          </div>
          {list.length === 0 ? (
            <EmptyState title={t(unreadOnly ? "nt.emptyUnread" : "nt.empty")}>{t("nt.emptyBody")}</EmptyState>
          ) : (
            <ul className="divide-y divide-slate-100 overflow-hidden rounded-md border border-slate-200 bg-white">
              {list.map((n) => {
                const Icon = ICON[n.category as keyof typeof ICON] ?? MessageSquare;
                const text = renderNotification(t, locale, n);
                return (
                  <li key={n.id}>
                    <form action={openNotification.bind(null, n.id)}>
                      <button type="submit" className={`flex w-full items-start gap-3 px-4 py-3 text-left text-[12.5px] hover:bg-slate-50 ${n.read_at ? "" : "bg-sky-50/40"}`}>
                        <Icon aria-hidden="true" className={`mt-0.5 size-4 shrink-0 ${n.read_at ? "text-slate-400" : "text-sky-600"}`} />
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className={`[overflow-wrap:anywhere] ${n.read_at ? "text-slate-700" : "font-medium text-slate-900"}`}>{text.title}</span>
                          {text.body && <span className="truncate text-slate-500">{text.body}</span>}
                        </span>
                        <time dateTime={n.created_at} className="shrink-0 font-mono text-[11px] text-slate-400">{when.format(new Date(n.created_at))}</time>
                        {!n.read_at && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-sky-600"><span className="sr-only">{t("nt.unread")}</span></span>}
                      </button>
                    </form>
                  </li>
                );
              })}
            </ul>
          )}
          {list.some((n) => n.read_at) && (
            <form action={clearRead}><Button type="submit" variant="ghost">{t("nt.clearRead")}</Button></form>
          )}
          <Card className="flex flex-col gap-3">
            <SectionLabel>{t("nt.settings")}</SectionLabel>
            <p className="text-[12.5px] text-slate-600">{t("nt.settingsLead")}</p>
            <form action={saveNotificationSettings} className="flex flex-col gap-2">
              {NOTIFICATION_CATEGORIES.map((c) => {
                const Icon = ICON[c];
                return (
                  <label key={c} className="flex items-start gap-2.5 text-[12.5px]">
                    <input type="checkbox" name="on" value={c} defaultChecked={!muted.has(c)} className="mt-0.5 size-4 rounded border-slate-300 accent-sky-600" />
                    <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-slate-400" />
                    <span className="flex flex-col">
                      <span className="font-medium text-slate-800">{t(CAT[c][0])}</span>
                      <span className="text-slate-500">{t(CAT[c][1])}</span>
                    </span>
                  </label>
                );
              })}
              <div><Button type="submit">{t("nt.saveSettings")}</Button></div>
            </form>
          </Card>
        </>
      )}
    </PageFrame>
  );
}
