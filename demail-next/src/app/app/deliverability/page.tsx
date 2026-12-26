import { LocalTime, LocalTimeIn } from "@/components/ui/local-time";
import { TIME_MARK } from "@/lib/time-mark";
import { bandReason } from "@/lib/deliverability/band-reason";
import { CopyField } from "@/components/ui/copy-field";
import { readRows } from "@/lib/read-rows";
import { getOrgContext } from "@/lib/org";
import { recordsToPublish, type ProviderHint } from "@/lib/deliverability/dns";
import { Alert, Card, PageFrame } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { localDayStart } from "@/lib/send/schedule";
import { dailyTarget, placementFreezeUntil, type Band } from "@/lib/warmup/plan";
import { readPlacementSignals } from "@/lib/warmup/placement-signals";
import { readActiveCampaignMailboxes } from "@/lib/warmup/campaign-mailboxes";
import { Message } from "@/components/ui/message";
import { getT } from "@/lib/i18n/server";
import { tLabel } from "@/lib/i18n";
import { PlacementCard } from "./placement-card";
import { addDomain, checkDomainNow, removeDomain, resumeDnsblDomain, setDnsblAutoPause } from "./actions";

// Placement test emails are sent after the response, within this limit.
export const maxDuration = 60;

const BAND_STYLE: Record<string, string> = {
  healthy: "bg-emerald-100 text-emerald-800",
  watch: "bg-amber-100 text-amber-800",
  throttled: "bg-orange-100 text-orange-800",
  paused: "bg-red-100 text-red-800",
};
const STATUS_STYLE: Record<string, string> = {
  pass: "bg-emerald-100 text-emerald-800",
  fail: "bg-red-100 text-red-800",
  missing: "bg-amber-100 text-amber-800",
  unknown: "bg-slate-100 text-slate-700",
};

function Badge({ label, style }: { label: string; style: string }) {
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${style}`}>{label}</span>;
}

async function RecordBlock({ title, host, value, note }: { title: string; host: string; value: string | null; note: string }) {
  const t = await getT();
  return (
    <div className="flex flex-col gap-1">
      <div className="text-xs font-medium text-slate-600">{title}</div>
      <CopyField label={t("dl.name")} value={host} />
      {value && <CopyField label={t("dl.value")} value={value} />}
      <div className="text-xs text-slate-500">{note}</div>
    </div>
  );
}
function countAndRate(count: number | null | undefined, sent: number) {
  if (count == null) return "—";
  return `${count} (${(100 * count / Math.max(sent, 20)).toFixed(3).replace(/\.?0+$/, "")}%)`;
}

export default async function DeliverabilityPage({ searchParams }: { searchParams: Promise<{ error?: string; message?: string }> }) {
  const { error, message } = await searchParams;
  const t = await getT();
  const { supabase, org, user, canManage } = await getOrgContext();
  const now = new Date();
  const [{ data: mailboxes }, { data: health }, { data: events }, { data: domains }, { data: warm }, { data: dnsbl }, { data: dnsblSettings }, { data: dnsblPauses }] = await Promise.all([
    supabase.from("mailboxes").select("id, email, provider, timezone, warmup_enabled, warmup_started_at").eq("organization_id", org.id).order("email"),
    supabase.from("mailbox_health").select("*").eq("organization_id", org.id),
    supabase.from("mailbox_health_events").select("mailbox_id, to_band, created_at").eq("organization_id", org.id).order("created_at", { ascending: false }).limit(200),
    supabase.from("sending_domains").select("*").eq("organization_id", org.id).order("domain"),
    readRows((a, b, options) => supabase
      .from("warmup_messages")
      .select("sender_mailbox_id, turn, placement, sent_at", options)
      .eq("organization_id", org.id)
      .gte("sent_at", new Date(now.getTime() - 7 * 86_400_000).toISOString())
      .order("id")
      .range(a, b)),
    supabase.from("dnsbl_results").select("domain, kind, list, status, answer, checked_at").eq("organization_id", org.id).order("domain").order("list").limit(500),
    supabase.from("dnsbl_settings").select("auto_pause").eq("organization_id", org.id).maybeSingle(),
    supabase.from("dnsbl_pauses").select("domain, active, reason, paused_at").eq("organization_id", org.id).eq("active", true),
  ]);
  const autoPause = dnsblSettings?.auto_pause ?? false;
  const pausedDomains = new Map((dnsblPauses ?? []).map((p) => [p.domain, p]));
  const byDomain = new Map<string, { kind: string; rows: NonNullable<typeof dnsbl> }>();
  for (const r of dnsbl ?? []) {
    const cur = byDomain.get(r.domain) ?? { kind: r.kind, rows: [] };
    cur.rows.push(r);
    byDomain.set(r.domain, cur);
  }
  const listedDomains = [...byDomain].filter(([, v]) => v.rows.some((r) => r.status === "listed"));
  const healthById = new Map((health ?? []).map((h) => [h.mailbox_id, h]));
  const warming = (mailboxes ?? []).filter((m) => m.warmup_enabled);
  const warmupIds = warming.map((m) => m.id);
  const [signals, campaignMailboxes] = await Promise.all([
    readPlacementSignals(supabase, org.id, warmupIds, now),
    readActiveCampaignMailboxes(supabase, org.id, warmupIds),
  ]);
  const bySender = new Map<string, NonNullable<typeof warm>>();
  for (const row of warm ?? []) {
    const messages = bySender.get(row.sender_mailbox_id) ?? [];
    messages.push(row);
    bySender.set(row.sender_mailbox_id, messages);
  }
  const warmRows = warming.map((m) => {
    const h = healthById.get(m.id);
    const placement = signals.get(m.id);
    const dayStart = localDayStart(now, m.timezone).getTime();
    const mine = bySender.get(m.id) ?? [];
    const checked = mine.filter((w) => w.placement === "inbox" || w.placement === "spam" || w.placement === "other");
    return {
      id: m.id,
      email: m.email,
      target: dailyTarget(m.warmup_started_at, now, m.timezone, (h?.band ?? "healthy") as Band, h?.band_changed_at, placement, campaignMailboxes.has(m.id)),
      frozenUntil: placementFreezeUntil(placement, now),
      sent: mine.filter((w) => new Date(w.sent_at).getTime() >= dayStart).length,
      replies: mine.filter((w) => w.turn > 1).length,
      checked: checked.length,
      spam: checked.filter((w) => w.placement === "spam").length,
    };
  });
  const lastChange = new Map<string, string>();
  for (const e of events ?? []) if (!lastChange.has(e.mailbox_id)) lastChange.set(e.mailbox_id, e.created_at);
  return (
    <PageFrame label={t("nav.deliverability")} className="max-w-5xl">
      <p className="text-sm text-slate-600">
        {t("dl.intro")}
      </p>
      {error && <Alert>{error}</Alert>}
      {message && <p className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-800"><Message text={message} /></p>}
      <Card className="p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 text-left text-xs text-slate-500">
              <tr>
                <th className="p-3">{t("cm.mailbox")}</th>
                <th className="p-3">{t("dl.band")}</th>
                <th className="p-3">{t("dl.sent7")}</th>
                <th className="p-3">{t("dl.bounce")}</th>
                <th className="p-3">{t("dl.hard")}</th>
                <th className="p-3">{t("dl.complaint")}</th>
                <th className="p-3">{t("sp.reason")}</th>
                <th className="p-3">{t("dl.lastChange")}</th>
              </tr>
            </thead>
            <tbody>
              {(mailboxes ?? []).map((m) => {
                const h = healthById.get(m.id);
                const band = h?.band ?? "healthy";
                const changed = lastChange.get(m.id);
                return (
                  <tr key={m.id} className="border-b border-slate-100 last:border-0">
                    <td className="p-3">{m.email}</td>
                    <td className="p-3">
                      {h ? <Badge label={tLabel(t, "hb", band)} style={BAND_STYLE[band]} /> : t("dl.noData")}
                    </td>
                    <td className="p-3">{h?.sent_7d ?? "—"}</td>
                    <td className="p-3">{h ? countAndRate(h.bounces_7d, h.sent_7d) : "—"}</td>
                    <td className="p-3">{h ? countAndRate(h.hard_bounces_7d, h.sent_7d) : "—"}</td>
                    <td className="p-3">{h?.complaints_7d ? countAndRate(h.complaints_7d, h.sent_7d) : "—"}</td>
                    <td className="p-3 text-slate-600">{h?.reason ? bandReason(h.reason, t) : t("dl.none")}</td>
                    <td className="p-3 text-slate-500">{changed ? <LocalTime iso={new Date(changed).toISOString()} /> : t("dl.none")}</td>
                  </tr>
                );
              })}
              {(mailboxes ?? []).length === 0 && (
                <tr>
                  <td className="p-3 text-slate-500" colSpan={8}>
                    {t("dl.addMailbox")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
      <Card>
        <details>
          <summary className="cursor-pointer font-medium">{t("dl.bandsHow")}</summary>
          <p className="mt-2 text-sm text-slate-600">
            {t("dl.bandsText")}
          </p>
        </details>
      </Card>
      <Card className="p-0">
        <div className="p-3">
          <h2 className="font-medium">{t("dl.warmup")}</h2>
          <p className="text-sm text-slate-600">
            {t("dl.warmupText")}
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-y border-slate-200 text-left text-xs text-slate-500">
              <tr>
                <th className="p-3">{t("cm.mailbox")}</th>
                <th className="p-3">{t("dl.target")}</th>
                <th className="p-3">{t("dl.sentToday")}</th>
                <th className="p-3">{t("dl.replies7")}</th>
                <th className="p-3">{t("dl.spam7")}</th>
              </tr>
            </thead>
            <tbody>
              {warmRows.map((w) => (
                <tr key={w.id} className="border-b border-slate-100 last:border-0">
                  <td className="p-3">{w.email}</td>
                  <td className="p-3">
                    {w.target}
                    {w.frozenUntil && <span className="block text-xs text-slate-500"><LocalTimeIn text={t("dl.warmupHold", { date: TIME_MARK })} iso={w.frozenUntil.toISOString()} /></span>}
                  </td>
                  {!warm ? (
                    <td colSpan={3} className="p-3 text-amber-800">{t("report.incomplete")}</td>
                  ) : (
                    <>
                      <td className="p-3">{w.sent}</td>
                      <td className="p-3">{w.replies}</td>
                      <td className="p-3">{w.checked >= 10 ? t("dl.spamPct", { pct: Math.round((w.spam / w.checked) * 100), n: w.checked }) : t("dl.spamOf", { spam: w.spam, n: w.checked })}</td>
                    </>
                  )}
                </tr>
              ))}
              {warmRows.length === 0 && (
                <tr>
                  <td className="p-3 text-slate-500" colSpan={5}>
                    {t("dl.warmupNone")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
      <PlacementCard />
      <h2 className="mt-2 text-lg font-semibold">{t("dl.blocklists")}</h2>
      <p className="text-sm text-slate-600">
        {t("dl.blocklistsText")}
      </p>
      {listedDomains.map(([domain, v]) => {
        const lists = v.rows.filter((r) => r.status === "listed").map((r) => r.list).join(", ");
        const paused = pausedDomains.has(domain);
        return (
          <div key={domain} id={`listed-${domain}`}>
          <Card className="flex flex-wrap items-center gap-3 border-red-200 bg-red-50">
            <div className="text-sm text-red-900">
              <span className="font-medium">{domain}</span> {t("dl.listedOn", { lists })}{" "}
              {paused ? t("dl.pausedNow") : v.kind !== "sending" ? t("dl.portal") : autoPause ? t("dl.pauseNext") : t("dl.pauseOff")} {t("dl.askOperator")}
            </div>
            {paused && canManage && (
              <form action={resumeDnsblDomain.bind(null, domain)} className="ml-auto">
                <Button type="submit" variant="secondary">
                  {t("dl.resume")}
                </Button>
              </form>
            )}
          </Card>
          </div>
        );
      })}
      {[...pausedDomains.keys()].filter((d) => !listedDomains.some(([x]) => x === d)).map((domain) => (
        <Card key={domain} className="flex flex-wrap items-center gap-3 border-amber-200 bg-amber-50">
          <div className="text-sm text-amber-900">
            {t("dl.pausedFor")} <span className="font-medium">{domain}</span> ({pausedDomains.get(domain)?.reason ?? t("dl.listed")}). {t("dl.noListing")}
          </div>
          {canManage && (
            <form action={resumeDnsblDomain.bind(null, domain)} className="ml-auto">
              <Button type="submit" variant="secondary">
                {t("dl.resume")}
              </Button>
            </form>
          )}
        </Card>
      ))}
      <Card className="p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 text-left text-xs text-slate-500">
              <tr>
                <th className="p-3">{t("dl.domain")}</th>
                <th className="p-3">{t("dl.usedFor")}</th>
                <th className="p-3">{t("dl.lists")}</th>
                <th className="p-3">{t("dl.lastChecked")}</th>
              </tr>
            </thead>
            <tbody>
              {[...byDomain].map(([domain, v]) => (
                <tr key={domain} className="border-b border-slate-100 last:border-0">
                  <td className="p-3">{domain}</td>
                  <td className="p-3 text-slate-600">{v.kind === "sending" ? t("dl.kindSending") : t("dl.kindPortal")}</td>
                  <td className="flex flex-wrap gap-1 p-3">
                    {v.rows.map((r) => (
                      <Badge key={r.list} label={`${r.list}: ${tLabel(t, "ds", r.status)}`} style={r.status === "listed" ? "bg-red-100 text-red-800" : r.status === "clean" ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-700"} />
                    ))}
                  </td>
                  <td className="p-3 text-slate-500"><LocalTime iso={new Date(Math.max(...v.rows.map((r) => new Date(r.checked_at).getTime()))).toISOString()} /></td>
                </tr>
              ))}
              {byDomain.size === 0 && (
                <tr>
                  <td className="p-3 text-slate-500" colSpan={4}>
                    {t("dl.noResults")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
      {canManage && (
        <Card>
          <form action={setDnsblAutoPause} className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="auto_pause" defaultChecked={autoPause} />
              {t("dl.autoPause")}
            </label>
            <Button type="submit" variant="secondary">
              {t("cd.save")}
            </Button>
            <p className="w-full text-xs text-slate-500">{t("dl.autoPauseHint")}</p>
          </form>
        </Card>
      )}
      <h2 className="mt-2 text-lg font-semibold">{t("dl.sendingDomains")}</h2>
      {(domains ?? []).length === 0 && <p className="text-sm text-slate-500">{t("dl.noDomains")}</p>}
      {(domains ?? []).map((d) => {
        const hint = d.provider_hint as ProviderHint;
        const rec = recordsToPublish(d.domain, hint, user.email ?? "postmaster@" + d.domain, d.spf_record, d.dkim_selector);
        return (
          <div key={d.id} id={`domain-${d.domain}`}>
          <Card className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-medium">{d.domain}</span>
              <span className="text-xs text-slate-500">{d.provider_hint === "google" ? "Google Workspace" : d.provider_hint === "microsoft" ? "Microsoft 365" : d.provider_hint === "resend" ? "Resend" : t("in.other")}</span>
              <span className="flex items-center gap-1 text-xs">
                SPF <Badge label={tLabel(t, "ds", d.spf_status)} style={STATUS_STYLE[d.spf_status]} />
              </span>
              <span className="flex items-center gap-1 text-xs">
                DKIM <Badge label={tLabel(t, "ds", d.dkim_status)} style={STATUS_STYLE[d.dkim_status]} />
              </span>
              <span className="flex items-center gap-1 text-xs">
                DMARC <Badge label={tLabel(t, "ds", d.dmarc_status)} style={STATUS_STYLE[d.dmarc_status]} />
              </span>
              <span className="text-xs text-slate-500">{d.last_checked_at ? <LocalTimeIn text={t("vb.checked", { date: TIME_MARK })} iso={new Date(d.last_checked_at).toISOString()} /> : t("dl.notChecked")}</span>
              {canManage && (
                <div className="ml-auto flex gap-2">
                  <form action={checkDomainNow.bind(null, d.id)}>
                    <Button type="submit" variant="secondary">
                      {t("dl.checkNow")}
                    </Button>
                  </form>
                  <form action={removeDomain.bind(null, d.id)}>
                    <Button type="submit" variant="danger">
                      {t("fm.remove")}
                    </Button>
                  </form>
                </div>
              )}
            </div>
            {d.dkim_status === "unknown" && (
              <p className="text-xs text-slate-500">{t("dl.dkimUnknown")}</p>
            )}
            {/* Once every record passes, the setup instructions stay one click away instead of filling the card. */}
            <details open={!(d.spf_status === "pass" && d.dkim_status === "pass" && d.dmarc_status === "pass")}>
              <summary className="cursor-pointer text-[13px] text-slate-600">{t("dl.records")}</summary>
              <div className="mt-3 grid gap-3 md:grid-cols-3">
                <RecordBlock title="SPF (TXT)" host={rec.spf.host} value={rec.spf.value} note={t(rec.spf.note)} />
                <RecordBlock title="DKIM" host={rec.dkim.host} value={null} note={t(rec.dkim.note)} />
                <RecordBlock title="DMARC (TXT)" host={rec.dmarc.host} value={rec.dmarc.value} note={t("dl.dmarcNote")} />
              </div>
            </details>
          </Card>
          </div>
        );
      })}
      {canManage && (
        <Card>
          <h2 className="mb-3 font-medium">{t("dl.addDomain")}</h2>
          <form action={addDomain} className="grid grid-cols-2 gap-3">
            <Field label={t("dl.domain")}>
              <Input name="domain" placeholder="example.com" required maxLength={253} pattern="([a-zA-Z0-9]([a-zA-Z0-9\-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}" />
            </Field>
            <Field label={t("mb.provider")}>
              <Select name="provider_hint" defaultValue="google">
                <option value="google">Google Workspace</option>
                <option value="microsoft">Microsoft 365</option>
                <option value="resend">Resend</option>
                <option value="other">{t("in.other")}</option>
              </Select>
            </Field>
            <Field label={t("dl.selector")}>
              <Input name="dkim_selector" maxLength={63} placeholder="google" />
            </Field>
            <div className="flex items-end">
              <Button type="submit">{t("dl.addDomain")}</Button>
            </div>
          </form>
        </Card>
      )}
    </PageFrame>
  );
}
