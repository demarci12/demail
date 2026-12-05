import Link from "next/link";
import { notFound } from "next/navigation";
import { getOrgContext } from "@/lib/org";
import { Alert, Card, PageHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { INTENTS, isIntent } from "@/lib/ai/shared";
import { getT } from "@/lib/i18n/server";
import { tLabel } from "@/lib/i18n";
import { decodeCursor, encodeCursor, isUuid, olderThreadFilter } from "@/lib/api/pagination";
import { syncNow } from "./actions";
import { UniboxLive } from "./live";
const PAGE = 30;
type Search = { error?: string; mailbox?: string; status?: string; unread?: string; intent?: string; before?: string; cursor?: string; campaign?: string };
export default async function UniboxPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const { supabase, org, canWrite } = await getOrgContext();
  const tr = await getT();
  const campaignId = sp.campaign && isUuid(sp.campaign) ? sp.campaign : null;
  if (sp.campaign) {
    if (!campaignId) notFound();
    const { data: campaign, error } = await supabase.from("campaigns").select("id")
      .eq("organization_id", org.id).eq("id", campaignId).maybeSingle();
    if (error) throw new Error("Could not load campaign");
    if (!campaign) notFound();
  }
  const status = sp.status === "archived" ? "archived" : sp.status === "open" || !campaignId ? "open" : "all";
  const { data: boxes } = await supabase.from("mailboxes").select("id, email, provider, status").eq("organization_id", org.id).order("email");
  const mailboxes = boxes ?? [];
  const inboxMailboxes = mailboxes.filter((m) => m.provider !== "resend");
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
  if (campaignId) q = q.eq("campaign_id", campaignId);
  if (sp.mailbox && mailboxes.some((m) => m.id === sp.mailbox)) q = q.eq("mailbox_id", sp.mailbox);
  if (sp.unread === "1") q = q.eq("is_unread", true);
  if (isIntent(sp.intent)) q = q.eq("intent", sp.intent);
  if (cursor) {
    q = q.or(olderThreadFilter(cursor));
  } else if (before) {
    q = q.lt("last_message_at", before);
  }
  const { data, error: threadsError } = await q;
  const rows = data ?? [];
  const threads = rows.slice(0, PAGE);
  const contactIds = [...new Set(threads.map((t) => t.contact_id).filter((v): v is string => !!v))];
  const { data: contactRows } = contactIds.length ? await supabase.from("contacts").select("id, email, first_name, last_name").eq("organization_id", org.id).in("id", contactIds) : { data: [] };
  const contacts = new Map((contactRows ?? []).map((c) => [c.id, c]));
  const boxEmail = new Map(mailboxes.map((m) => [m.id, m.email]));
  const params = new URLSearchParams();
  if (campaignId) params.set("campaign", campaignId);
  if (status !== "all" && (campaignId || status === "archived")) params.set("status", status);
  if (sp.mailbox) params.set("mailbox", sp.mailbox);
  if (sp.unread === "1") params.set("unread", "1");
  if (isIntent(sp.intent)) params.set("intent", sp.intent);
  const nextParams = new URLSearchParams(params);
  if (rows.length > PAGE) {
    const last = threads[threads.length - 1];
    nextParams.set("cursor", encodeCursor({ t: last.last_message_at, id: last.id }));
  }
  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <UniboxLive organizationId={org.id} />
      <PageHeader
        title={tr(campaignId ? "ub.campaignReplies" : "nav.unibox")}
        actions={
          <>
            {canWrite && (
              <>
                <form action={syncNow}>
                  <Button type="submit" variant="secondary">
                    {tr("ub.sync")}
                  </Button>
                </form>
                <Link href="/app/unibox/compose" className="inline-flex h-9 items-center rounded-md bg-sky-600 px-3 text-sm font-medium text-white hover:bg-sky-700">
                  {tr("ub.compose")}
                </Link>
              </>
            )}
          </>
        }
      />
      {sp.error && <Alert>{sp.error}</Alert>}
      {campaignId && (
        <div className="flex flex-wrap gap-4 text-sm">
          <Link href={`/app/campaigns/${campaignId}`} className="text-sky-700 underline">{tr("ub.campaignWord")}</Link>
          <Link href="/app/unibox" className="text-sky-700 underline">{tr("ub.back")}</Link>
        </div>
      )}
      <form className="flex flex-wrap items-center gap-2 text-sm" method="get">
        {campaignId && <input type="hidden" name="campaign" value={campaignId} />}
        <Select name="status" defaultValue={status} className="w-32" aria-label={tr("ub.status")}>
          {campaignId && <option value="all">{tr("ub.allStatuses")}</option>}
          <option value="open">{tr("ub.open")}</option>
          <option value="archived">{tr("ub.archived")}</option>
        </Select>
        <Select name="mailbox" defaultValue={sp.mailbox ?? ""} className="w-56" aria-label={tr("cm.mailbox")}>
          <option value="">{tr("ub.allMailboxes")}</option>
          {inboxMailboxes.map((m) => (
            <option key={m.id} value={m.id}>
              {m.email}
            </option>
          ))}
        </Select>
        <Select name="intent" defaultValue={isIntent(sp.intent) ? sp.intent : ""} className="w-44" aria-label={tr("ub.intent")}>
          <option value="">{tr("ub.anyIntent")}</option>
          {INTENTS.map((i) => (
            <option key={i} value={i}>
              {tLabel(tr, "in", i)}
            </option>
          ))}
        </Select>
        <label className="flex items-center gap-1">
          <input type="checkbox" name="unread" value="1" defaultChecked={sp.unread === "1"} /> {tr("ub.unreadOnly")}
        </label>
        <Button type="submit" variant="secondary">
          {tr("contacts.filter")}
        </Button>
      </form>
      {threadsError ? <Alert>{tr("ub.loadError")}</Alert> : <Card className="p-0">
        <ul>
          {threads.map((t) => {
            const c = t.contact_id ? contacts.get(t.contact_id) : undefined;
            const who = c ? [c.first_name, c.last_name].filter(Boolean).join(" ") || c.email : tr("ub.unknown");
            return (
              <li key={t.id} className="border-b border-slate-100 last:border-0">
                <Link href={`/app/unibox/${t.id}`} className="flex items-start gap-3 p-3 hover:bg-slate-50">
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${t.is_unread ? "bg-sky-600" : "bg-transparent"}`} />
                  <span className="min-w-0 flex-1">
                    <span className={`flex min-w-0 flex-col gap-0.5 text-sm sm:flex-row sm:items-baseline sm:gap-2 ${t.is_unread ? "font-semibold" : ""}`}>
                      <span className="truncate sm:max-w-[45%]">{who}</span>
                      <span className="truncate">{t.subject || tr("ub.nosubject")}</span>
                      {t.intent && <span className="shrink-0 rounded bg-slate-100 px-1.5 text-xs font-normal text-slate-600">{tLabel(tr, "in", t.intent)}</span>}
                    </span>
                    <span className="block truncate text-xs text-slate-500">{t.snippet}</span>
                    <span className="block text-xs text-slate-400">{boxEmail.get(t.mailbox_id)}</span>
                  </span>
                  <time className="max-w-24 shrink-0 text-right text-xs text-slate-500 sm:max-w-none" dateTime={t.last_message_at}>
                    {new Date(t.last_message_at).toLocaleString()}
                  </time>
                </Link>
              </li>
            );
          })}
          {threads.length === 0 && (
            <li className="p-4 text-sm text-slate-500">
              {campaignId ? tr("ub.noCampaignReplies") : inboxMailboxes.length === 0 ? (
                <>
                  {tr("ub.noMailbox")} <Link href="/app/mailboxes" className="underline">{tr("ub.connectOne")}</Link>
                </>
              ) : (
                tr("ub.empty")
              )}
            </li>
          )}
        </ul>
      </Card>}
      {rows.length > PAGE && (
        <Link href={`/app/unibox?${nextParams.toString()}`} className="self-start text-sm text-sky-700 underline">
          {tr("ub.older")}
        </Link>
      )}
    </div>
  );
}
