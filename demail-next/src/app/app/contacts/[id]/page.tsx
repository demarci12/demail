import { Permissions } from "./permissions";
import { contactOrigin } from "@/lib/contact-origin";
import { loadCustomFields } from "../../campaigns/email-fields";
import { Field, Input } from "@/components/ui/input";
import { CUSTOM_PREFIX, editableCustomFields } from "@/lib/custom-fields";
import { notFound, redirect } from "next/navigation";
import { getOrgContext } from "@/lib/org";
import { cleanText } from "@/lib/input";
import Link from "next/link";
import { Alert, Card, PageFrame, SectionLabel } from "@/components/ui/card";
import { ConfirmRemove } from "@/components/ui/confirm-remove";
import { Button, buttonClass } from "@/components/ui/button";
import { ContactFields } from "../fields";
import { findBlock } from "@/lib/suppress";
import { allowEmails, createLabel, deleteContact, setContactLabel, stopEnrollment, updateContact, verifyContacts } from "../actions";
import { ResearchCard } from "./research-card";
import { bulkContacts } from "../bulk-actions";
import { VerifyBadge } from "../verify-badge";
import { getLocale, getT } from "@/lib/i18n/server";
import { tLabel } from "@/lib/i18n";
import { money } from "@/lib/crm";
import { LocalTime } from "@/components/ui/local-time";
import { enrollmentProgress, type ProgressStep } from "@/lib/enrollment-progress";

// Research started here keeps running after the answer is sent.
export const maxDuration = 60;

export default async function ContactPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ verification?: string; error?: string; saved?: string; allowed?: string; msg?: string; rs_error?: string; permission?: string; rs_msg?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const t = await getT();
  const { supabase, org, canManage, canWrite } = await getOrgContext();
  const locale = await getLocale();
  const { data: contact } = await supabase.from("contacts").select("*").eq("id", id).eq("organization_id", org.id).maybeSingle();
  if (!contact) notFound();
  const origin = contactOrigin.safeParse(contact.import_origin).data;
  const blockQuery = findBlock(supabase, org.id, contact.email);
  const [{ data: labels }, { data: links }, { data: sentMessages }, { data: events }, { data: threadRows }, { data: crmLink }, { data: crmConn }, { data: visitorRows }, { data: deals }, { data: openCampaigns }, { data: enrolled }] = await Promise.all([
    supabase.from("labels").select("id, name").eq("organization_id", org.id).order("name"),
    supabase.from("contact_labels").select("label_id").eq("contact_id", id).eq("organization_id", org.id),
    supabase.from("messages").select("id, subject, sent_at").eq("contact_id", id).eq("organization_id", org.id).eq("status", "sent").order("sent_at", { ascending: false }).limit(50),
    supabase.from("tracking_events").select("id, type, url, message_id, created_at").eq("contact_id", id).eq("organization_id", org.id).eq("counted", true).order("created_at", { ascending: false }).limit(50),
    supabase.from("threads").select("id").eq("contact_id", id).eq("organization_id", org.id).limit(100),
    supabase.from("crm_contact_links").select("external_id").eq("contact_id", id).eq("organization_id", org.id).eq("provider", "hubspot").maybeSingle(),
    supabase.from("crm_connections").select("portal_id").eq("organization_id", org.id).eq("provider", "hubspot").maybeSingle(),
    supabase.from("site_visitors").select("id").eq("contact_id", id).eq("organization_id", org.id).limit(100),
    supabase.from("deals").select("id, name, status, value, currency").eq("contact_id", id).eq("organization_id", org.id).order("created_at", { ascending: false }).limit(20),
    supabase.from("campaigns").select("id, name").eq("organization_id", org.id).neq("status", "completed").order("created_at", { ascending: false }).limit(100),
    supabase.from("campaign_contacts").select("id, campaign_id, status, current_step, next_send_at, stopped_reason")
      .eq("contact_id", id).eq("organization_id", org.id).order("created_at", { ascending: false }).limit(20),
  ]);
  const block = await blockQuery;
  const joinable = (openCampaigns ?? []).filter((c) => !(enrolled ?? []).some((e) => e.campaign_id === c.id));
  const campaignIds = [...new Set((enrolled ?? []).map((e) => e.campaign_id))];
  const [{ data: stepRows }, { data: campaignRows }] = campaignIds.length
    ? await Promise.all([
        supabase.from("campaign_steps").select("campaign_id, position, type").eq("organization_id", org.id).in("campaign_id", campaignIds),
        supabase.from("campaigns").select("id, name, status").eq("organization_id", org.id).in("id", campaignIds),
      ])
    : [{ data: [] as (ProgressStep & { campaign_id: string })[] }, { data: [] as { id: string; name: string; status: string }[] }];
  const journeys = (enrolled ?? []).map((e) => {
    const campaign = (campaignRows ?? []).find((c) => c.id === e.campaign_id);
    const p = enrollmentProgress(e, campaign?.status ?? "draft", (stepRows ?? []).filter((s) => s.campaign_id === e.campaign_id));
    const text =
      p.kind === "next" ? t("cd.j.next", { n: p.email, total: p.emails }) :
      p.kind === "done" ? t("cd.j.done", { total: p.emails }) :
      p.kind === "failed" ? t("cd.j.failed") :
      t(p.reason ? `cd.j.${p.reason}` : "cd.j.stopped");
    const when = p.kind !== "next" ? null : p.held ? t(p.held === "draft" ? "cd.j.draft" : "cd.j.paused") : p.at ? null : t("cd.j.soon");
    return { id: e.id, campaignId: e.campaign_id, name: campaign?.name ?? "", status: campaign?.status ?? "draft", text, at: p.kind === "next" && !p.held ? p.at : null, when, stoppable: p.kind === "next" };
  });
  // Campaigns sharing a name are told apart by their status.
  const sharedNames = new Set(journeys.map((j) => j.name).filter((n, i, all) => all.indexOf(n) !== i));
  const threadIds = (threadRows ?? []).map((t) => t.id);
  const { data: inbound } = threadIds.length
    ? await supabase.from("thread_messages").select("id, thread_id, kind, subject, sent_at").in("thread_id", threadIds).eq("organization_id", org.id).eq("direction", "in").order("sent_at", { ascending: false }).limit(50)
    : { data: [] as { id: string; thread_id: string; kind: string; subject: string | null; sent_at: string }[] };
  const visitorIds = (visitorRows ?? []).map((v) => v.id);
  const { data: visits } = visitorIds.length
    ? await supabase.from("site_page_views").select("id, host, path, created_at").in("visitor_id", visitorIds).eq("organization_id", org.id).order("created_at", { ascending: false }).limit(50)
    : { data: [] as { id: string; host: string; path: string; created_at: string }[] };
  const host = (url: string | null) => {
    try {
      return url ? new URL(url).host : t("cd.alink");
    } catch {
      return t("cd.alink");
    }
  };
  const activity = [
    ...(sentMessages ?? []).map((m) => ({ key: `m${m.id}`, at: m.sent_at ?? "", text: `${t("cd.sent")}${m.subject ? `: ${m.subject}` : ""}`, href: null as string | null })),
    ...(events ?? []).map((e) => {
      const subject = (sentMessages ?? []).find((m) => m.id === e.message_id)?.subject;
      return { key: `e${e.id}`, at: e.created_at, text: e.type === "open" ? (subject ? t("cd.openedSubject", { subject }) : t("cd.opened")) : t("cd.clicked", { host: host(e.url) }), href: null };
    }),
    ...(visits ?? []).map((v) => ({ key: `v${v.id}`, at: v.created_at, text: t("cd.visited", { page: cleanText(`${v.host}${v.path}`, 300) }), href: null })),
    ...(inbound ?? []).map((m) => ({ key: `t${m.id}`, at: m.sent_at, text: `${m.kind === "reply" ? t("cd.replied") : m.kind === "bounce" ? t("cd.bounced") : t("cd.auto")}${m.subject ? `: ${m.subject}` : ""}`, href: `/app/unibox/${m.thread_id}` })),
  ]
    .filter((a) => a.at)
    .sort((a, b) => b.at.localeCompare(a.at))
    // The same thing again within half an hour, often a mail client reloading images, reads as one line with a count.
    .reduce<{ key: string; at: string; text: string; href: string | null; n: number }[]>((out, a) => {
      const last = out[out.length - 1];
      if (last && last.text === a.text && last.href === a.href && Date.parse(last.at) - Date.parse(a.at) <= 30 * 60_000) last.n++;
      else out.push({ ...a, n: 1 });
      return out;
    }, [])
    .slice(0, 50);
  // Each source is read up to 50 rows, so the merged list may leave older entries out.
  const cut = [sentMessages, events, visits, inbound].some((list) => (list?.length ?? 0) >= 50);
  const assigned = new Set((links ?? []).map((l) => l.label_id));
  const custom = contact.custom_fields && typeof contact.custom_fields === "object" && !Array.isArray(contact.custom_fields) ? Object.entries(contact.custom_fields).filter(([, v]) => typeof v !== "string") : [];
  const extra = editableCustomFields(contact.custom_fields, await loadCustomFields());

  return (
    <PageFrame label={t("nav.contacts")} back={{ href: "/app/contacts", text: t("nav.contacts") }} meta={<span className="font-medium text-slate-900">{contact.email}</span>} className="max-w-xl">
      {sp.verification === "retry" && <Alert>{t("cd.retryVerification")}</Alert>}
      {sp.error && <Alert>{sp.error}</Alert>}
      {sp.saved && <Alert tone="info">{t("cd.saved")}</Alert>}
      {sp.allowed && contact.subscribed && <Alert tone="info">{t("cd.allowed")}</Alert>}
      {sp.msg && <Alert tone="info">{sp.msg}</Alert>}
      <Card className="flex items-center justify-between gap-3">
        <VerifyBadge status={contact.verify_status} reason={contact.verify_reason} suggestion={contact.verify_suggestion} flags={contact.verify_flags} verifiedAt={contact.verified_at} />
        {canWrite && <form
          action={async () => {
            "use server";
            const result = await verifyContacts([id]);
            if (result.error || result.checked === 0) redirect(`/app/contacts/${id}?verification=retry`);
          }}
        >
          <Button type="submit" variant="secondary">
            {contact.verify_status ? t("cd.verifyAgain") : t("cd.verifyNow")}
          </Button>
        </form>}
      </Card>
      {(!contact.subscribed || block) && (
        <Card className="flex flex-col items-start gap-3">
          <p className="text-[13px] text-slate-700">
            {block?.kind === "domain" ? t("cd.blockDomain", { domain: block.domain }) : block ? `${t("cd.blocked")} ${tLabel(t, "sp.src", block.source)}.` : t("cd.unsub")}
          </p>
          {canManage && (block?.kind === "domain" ? (
            <Link href="/app/suppression" className={buttonClass("secondary")}>{t("cd.openBlocks")}</Link>
          ) : (
            <ConfirmRemove action={allowEmails.bind(null, id)} variant="secondary" className="flex flex-col items-start" label={t("cd.allow")}
              warning={t(block?.source === "bounce" ? "cd.allowBounce" : "cd.allowSure")} confirm={t("sp.sureYes")} />
          ))}
        </Card>
      )}
      {origin && (
        <Card className="space-y-2 text-sm">
          <h2 className="font-semibold">{t("origin.title")}</h2>
          <dl className="grid gap-x-4 gap-y-1 break-words sm:grid-cols-[auto_1fr]">
            <dt>{t("origin.source")}</dt><dd>{origin.source}</dd>
            {origin.collected_on && <><dt>{t("origin.day")}</dt><dd>{origin.collected_on}</dd></>}
            {origin.country && <><dt>{t("origin.country")}</dt><dd>{origin.country}</dd></>}
            <dt>{t("origin.permission")}</dt><dd>{t(`origin.${origin.permission}`)}</dd>
            {origin.reference && <><dt>{t("origin.reference")}</dt><dd>{origin.reference}</dd></>}
          </dl>
          <p className="text-xs text-slate-600">{t("origin.history")}</p>
        </Card>
      )}
      <Permissions id={id} email={contact.email} notice={sp.permission} />
      <ResearchCard id={id} custom={contact.custom_fields} error={sp.rs_error} message={sp.rs_msg} />
      {(canWrite || (deals ?? []).length > 0) && (
        <Card className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <SectionLabel>{t("dc.title")}</SectionLabel>
            {canWrite && <Link href={`/app/deals/new?contact=${id}`} className={buttonClass("secondary")}>{t("dc.createDeal")}</Link>}
          </div>
          {(deals ?? []).length === 0 ? (
            <p className="text-[12.5px] text-slate-500">{t("dc.contactNoDeals")}</p>
          ) : (
            <ul className="flex flex-col divide-y divide-slate-100 text-[12.5px]">
              {(deals ?? []).map((d) => (
                <li key={d.id}>
                  <Link href={`/app/deals/${d.id}`} className="flex items-center gap-2 py-1.5 hover:text-sky-700">
                    <span className="min-w-0 flex-1 truncate font-medium">{d.name}</span>
                    {d.value != null && <span className="font-mono text-slate-600">{money(Number(d.value), d.currency, locale)}</span>}
                    <span className="text-[11px] text-slate-500">{t(d.status === "won" ? "dc.statusWon" : d.status === "lost" ? "dc.statusLost" : "dc.statusOpen")}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
      {crmLink && (
        <p className="text-sm text-slate-600">
          {t("cd.hubspot")}
          {crmConn?.portal_id && (
            <>
              {" "}
              <a
                href={`https://app.hubspot.com/contacts/${encodeURIComponent(crmConn.portal_id)}/record/0-1/${encodeURIComponent(crmLink.external_id)}`}
                target="_blank"
                rel="noreferrer"
                className="text-sky-700"
              >
                {t("cd.hubspotOpen")}
              </a>
            </>
          )}
        </p>
      )}
      <Card>
        <form action={updateContact.bind(null, id)} className="flex flex-col gap-3">
          <fieldset disabled={!canWrite} className="flex min-w-0 flex-col gap-3">
            <ContactFields values={contact} />
            {extra.length > 0 && (
              <>
                <SectionLabel className="mt-1">{t("cd.custom")}</SectionLabel>
                {extra.map((f) => (
                  <Field key={f.name} label={f.name}>
                    <Input name={CUSTOM_PREFIX + f.name} maxLength={1000} defaultValue={f.value} />
                  </Field>
                ))}
              </>
            )}
            <Button type="submit">{t("cd.save")}</Button>
          </fieldset>
        </form>
      </Card>
      <Card className="flex flex-col gap-3">
        <h2 className="font-medium">{t("cd.labels")}</h2>
        <div className="flex flex-wrap gap-2">
          {(labels ?? []).map((l) => (
            <form key={l.id} action={setContactLabel.bind(null, id, l.id, !assigned.has(l.id))}>
              <button
                type="submit"
                className={`rounded-full border px-3 py-1 text-xs ${assigned.has(l.id) ? "border-sky-400 bg-sky-50 text-sky-700" : "border-slate-300 text-slate-600"}`}
              >
                {l.name}
              </button>
            </form>
          ))}
          {(labels ?? []).length === 0 && <span className="text-sm text-slate-500">{t("cd.nolabels")}</span>}
        </div>
        <form action={createLabel.bind(null, `/app/contacts/${id}`)} className="flex gap-2">
          <input name="name" required maxLength={60} placeholder={t("contacts.newLabel")} className="h-9 flex-1 rounded-md border border-slate-300 px-3 text-sm" />
          <Button type="submit" variant="secondary">
            {t("contacts.addLabel")}
          </Button>
        </form>
      </Card>
      {(journeys.length > 0 || (canWrite && joinable.length > 0)) && (
        <Card>
          <h2 className="mb-2 font-medium">{t("cd.j.title")}</h2>
          <ul className="flex flex-col gap-2 text-sm">
            {journeys.map((j) => (
              <li key={j.id} className="flex flex-wrap items-baseline justify-between gap-x-3">
                <Link href={`/app/campaigns/${j.campaignId}`} className="min-w-0 truncate font-medium text-sky-700 hover:underline">{cleanText(j.name, 120)}{sharedNames.has(j.name) && <span className="ml-1.5 text-xs font-normal text-slate-500">({tLabel(t, "st", j.status)})</span>}</Link>
                <span className="text-slate-600">
                  {j.text}
                  {j.at && <>{" "}{t("cd.j.at")} <LocalTime iso={j.at} locale={locale} /></>}
                  {j.when && <>{" "}{j.when}</>}
                </span>
                {canWrite && j.stoppable && (
                  <details className="text-xs">
                    <summary className="cursor-pointer text-slate-500 hover:text-slate-700">{t("cd.j.stop")}</summary>
                    <form action={stopEnrollment.bind(null, id, j.id)} className="mt-1 flex items-center gap-2">
                      <span className="text-slate-600">{t("cd.j.stopSure")}</span>
                      <Button type="submit" variant="danger" className="h-7 px-2 text-xs">{t("cd.j.stopYes")}</Button>
                    </form>
                  </details>
                )}
              </li>
            ))}
          </ul>
          {canWrite && joinable.length > 0 && (
            <form action={bulkContacts} className={`flex flex-wrap items-center gap-2 ${journeys.length ? "mt-3 border-t border-slate-100 pt-3" : ""}`}>
              <input type="hidden" name="op" value="enroll" />
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="return" value={`/app/contacts/${id}`} />
              <select name="campaign" required aria-label={t("cd.j.addTo")} defaultValue="" className="h-8 min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 text-sm">
                <option value="" disabled>{t("cd.j.addTo")}</option>
                {joinable.map((c) => <option key={c.id} value={c.id}>{cleanText(c.name, 120)}</option>)}
              </select>
              <Button type="submit" variant="secondary">{t("cd.j.add")}</Button>
            </form>
          )}
        </Card>
      )}
      <Card>
        <h2 className="mb-2 font-medium">{t("cd.activity")}</h2>
        {activity.length === 0 ? (
          <p className="text-sm text-slate-500">{t("cd.noactivity")}</p>
        ) : (
          <ul className="flex flex-col gap-1 text-sm">
            {activity.map((a) => (
              <li key={a.key} className="flex justify-between gap-3">
                {a.href ? <Link href={a.href} className="truncate text-sky-700 hover:underline">{a.text}</Link> : <span className="truncate">{a.text}</span>}
                {a.n > 1 && <span className="shrink-0 text-xs text-slate-500">{t("cd.times", { n: a.n })}</span>}
                <time dateTime={a.at} className="shrink-0 text-xs text-slate-500">
                  <LocalTime iso={a.at} locale={locale} />
                </time>
              </li>
            ))}
          </ul>
        )}
        {cut && <p className="mt-2 text-xs text-slate-500">{t("cd.cut")}</p>}
      </Card>
      {custom.length > 0 && (
        <Card>
          <h2 className="mb-2 font-medium">{t("cd.custom")}</h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            {custom.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-slate-500">{k}</dt>
                <dd>{String(v)}</dd>
              </div>
            ))}
          </dl>
        </Card>
      )}
      {canManage && (
        <ConfirmRemove action={deleteContact.bind(null, id)} label={t("cd.delete")} warning={t("cd.deleteSure")} confirm={t("cd.deleteYes")} />
      )}
    </PageFrame>
  );
}
