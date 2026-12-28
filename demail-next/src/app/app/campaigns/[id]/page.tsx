import { campaignSenderAvailable, healthPaused, supportsCampaigns } from "@/lib/send/provider-policy";
import Link from "next/link";
import { placeholders } from "@/lib/copy-check";
import { notFound } from "next/navigation";
import { readRows } from "@/lib/read-rows";
import { getOrgContext } from "@/lib/org";
import { ArrowLeft, Clock, GitBranch, Inbox, Mail, Pause, Rocket, Share2 } from "lucide-react";
import { Alert, SectionLabel } from "@/components/ui/card";
import { KeepForm } from "@/components/ui/keep-form";
import { Button, buttonClass } from "@/components/ui/button";
import { ConfirmRemove } from "@/components/ui/confirm-remove";
import { Field, Input, Select } from "@/components/ui/input";
import { SAMPLE_CONTACT, contactData, renderEmailPreview, type MergeData } from "@/lib/merge";
import { cleanText } from "@/lib/input";
import type { Database } from "@/lib/database.types";
import { getT } from "@/lib/i18n/server";
import { tLabel, type MessageKey, type Translate } from "@/lib/i18n";
import { parsePromotion, type PromotionState } from "@/lib/send/rules";
import { PromotionPanel } from "./promotion";
import { RulesCard, type RuleTarget } from "./rules";
import { ReportsSection } from "./reports";
import { listCampaignReportLinks } from "@/lib/client-reports";
import { CampaignFields } from "../settings-fields";
import { InsertFields } from "../email-fields";
import { TemplatePicker, type PickableTemplate } from "../template-picker";
import { addBranch, addStep, addVariant, applyAiDraftAsStep, deleteStep, deleteVariant, discardAiDraft, draftStepWithAi, enrollContacts, moveStep, pauseCampaign, saveSenders, sendTestStep, updateBranch, updateCampaign, updateStep, updateVariant } from "../actions";
type StepRow = Database["public"]["Tables"]["campaign_steps"]["Row"];
type Tracker = { id: string; name: string };
const CONDITION_OPTIONS = ["opened", "clicked", "replied", "visited_site"] as const;
function typeName(s: StepRow, t: Translate) {
  return s.type === "branch" ? (s.branch_condition === "always" ? t("cm.endPath") : t("cm.condition")) : tLabel(t, "cm.type", s.type);
}
function stepLabel(s: StepRow, n: number, t: Translate) {
  return t("cm.stepLabel", { n, name: cleanText(s.name, 60) || cleanText(s.subject, 60) || typeName(s, t) });
}
function targetText(steps: StepRow[], action: string | null, stepId: string | null, t: Translate) {
  if (action === "next") return t("cm.t.next");
  if (action === "step") {
    const i = steps.findIndex((x) => x.id === stepId);
    return i >= 0 ? t("cm.t.goto", { n: i + 1 }) : t("cm.t.gone");
  }
  return t("cm.t.end");
}
function conditionText(s: StepRow, trackers: Tracker[], t: Translate) {
  switch (s.branch_condition) {
    case "opened":
      return t("cm.c.opened");
    case "clicked":
      return t("cm.c.clicked");
    case "replied":
      return t("cm.c.replied");
    case "visited_site": {
      const tracker = trackers.find((x) => x.id === s.branch_tracker_id);
      const where = tracker ? cleanText(tracker.name, 100) || t("cm.yoursite") : t("cm.yoursite");
      return s.branch_path ? t("cm.c.visitedPath", { where, path: cleanText(s.branch_path, 300) }) : t("cm.c.visited", { where });
    }
    default:
      return t("cm.c.holds");
  }
}
async function ConditionFields({ condition, trackerId, path, trackers }: { condition?: string | null; trackerId?: string | null; path?: string | null; trackers: Tracker[] }) {
  const t = await getT();
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      <Field label={t("cm.condition.label")}>
        <Select name="condition" defaultValue={condition ?? "opened"}>
          {CONDITION_OPTIONS.map((c) => (
            <option key={c} value={c}>
              {t(`cm.cond.${c}` as MessageKey)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t("cm.tracker")}>
        <Select name="tracker" defaultValue={trackerId ?? ""}>
          <option value="">{t("cm.anyTracker")}</option>
          {trackers.map((t) => (
            <option key={t.id} value={t.id}>
              {cleanText(t.name, 100)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t("cm.pathPrefix")}>
        <Input name="path" maxLength={300} placeholder="/pricing" defaultValue={path ?? ""} />
      </Field>
    </div>
  );
}
async function TargetFields({ prefix, label, action, stepId, later }: { prefix: "yes" | "no"; label: string; action?: string | null; stepId?: string | null; later: { id: string; label: string }[] | null }) {
  const t = await getT();
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      <Field label={label}>
        <Select name={`${prefix}_action`} defaultValue={action ?? "next"}>
          <option value="next">{t("cm.tf.next")}</option>
          <option value="end">{t("cm.tf.end")}</option>
          {later && <option value="step">{t("cm.tf.step")}</option>}
        </Select>
      </Field>
      {later && (
        <Field label={t("cm.tf.later")}>
          <Select name={`${prefix}_step`} defaultValue={stepId ?? ""}>
            <option value="">{later.length ? t("cm.tf.pick") : t("cm.tf.none")}</option>
            {later.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </Select>
        </Field>
      )}
    </div>
  );
}
function waitParts(seconds: number | null) {
  const s = seconds ?? 86400;
  if (s % 86400 === 0) return { amount: s / 86400, unit: "days" };
  if (s % 3600 === 0) return { amount: s / 3600, unit: "hours" };
  return { amount: Math.max(1, Math.round(s / 60)), unit: "minutes" };
}
async function WaitFields({ seconds }: { seconds: number | null }) {
  const t = await getT();
  const w = waitParts(seconds);
  return (
    <div className="flex items-end gap-2">
      <Field label={t("cm.wait")}>
        <Input name="amount" type="number" min={1} max={365} defaultValue={w.amount} required />
      </Field>
      <Select name="unit" defaultValue={w.unit} aria-label={t("cm.unit")}>
        <option value="minutes">{t("cm.minutes")}</option>
        <option value="hours">{t("cm.hours")}</option>
        <option value="days">{t("cm.days")}</option>
      </Select>
    </div>
  );
}
async function EmailFields({ subject, body, name, withName = true }: { subject?: string | null; body?: string | null; name?: string | null; withName?: boolean }) {
  const t = await getT();
  return (
    <>
      {withName && (
        <Field label={t("cm.stepName")}>
          <Input name="name" maxLength={200} defaultValue={name ?? ""} />
        </Field>
      )}
      <Field label={t("cm.subject")}>
        <Input name="subject" required maxLength={500} defaultValue={subject ?? ""} data-merge-target="" />
      </Field>
      <Field label={t("cm.body")}>
        <textarea
          name="body_plain"
          required
          rows={6}
          defaultValue={body ?? ""}
          data-merge-target=""
          className="w-full rounded-md border border-slate-200 bg-white p-3 text-[13px] shadow-xs focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-100"
        />
      </Field>
      <InsertFields />
    </>
  );
}
async function Preview({ subject: subjectTemplate, body: bodyTemplate, html, data, to }: { subject: string; body: string; html?: string | null; data: MergeData; to: string }) {
  const t = await getT();
  const { subject, body, missing } = renderEmailPreview(subjectTemplate, bodyTemplate, data, html);
  return (
    <div className="mt-3 rounded-md border border-slate-200 bg-slate-50/70 p-3 text-[13px] [overflow-wrap:anywhere]">
      <p className="mb-1 text-[10px] font-medium tracking-[0.14em] uppercase text-slate-500">{t("cm.previewFor", { to })}</p>
      {missing.length === 0 ? (
        <>
          <p className="font-medium">{subject}</p>
          <p className="whitespace-pre-wrap">{body}</p>
        </>
      ) : (
        <p className="text-red-700">{t("cm.missingField", { fields: missing.join(", "), example: "{{first_name|there}}" })}</p>
      )}
    </div>
  );
}
type Stat = { sent: number; opened: number; clicked: number; replied: number; bounced: number };
type StatLine = { key: string; label: string; sub?: boolean; stat: Stat };
const zeroStat = (): Stat => ({ sent: 0, opened: 0, clicked: 0, replied: 0, bounced: 0 });
function addStat(into: Stat, r: Stat) {
  into.sent += Number(r.sent);
  into.opened += Number(r.opened);
  into.clicked += Number(r.clicked);
  into.replied += Number(r.replied);
  into.bounced += Number(r.bounced);
}
function countPct(n: number, sent: number) {
  return `${n} (${sent > 0 ? Math.round((n / sent) * 100) : 0}%)`;
}
async function StatsTable({ title, first, lines }: { title: string; first: string; lines: StatLine[] }) {
  const t = await getT();
  const columns = [
    { label: t("cm.sent"), value: (stat: Stat) => stat.sent },
    { label: t("cm.opened"), value: (stat: Stat) => countPct(stat.opened, stat.sent) },
    { label: t("cm.clicked"), value: (stat: Stat) => countPct(stat.clicked, stat.sent) },
    { label: t("cm.replied"), value: (stat: Stat) => countPct(stat.replied, stat.sent) },
    { label: t("cm.bounced"), value: (stat: Stat) => stat.bounced },
  ];
  return (
    <div className="mt-4">
      <h3 className="mb-2 text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">{title}</h3>
      <div className="overflow-x-auto">
        <table role="table" aria-label={title} className="block w-full border-collapse text-[13px] lg:table">
          <thead role="rowgroup" className="sr-only lg:not-sr-only lg:table-header-group">
            <tr role="row" className="border-b border-slate-200 text-left text-slate-500">
              <th scope="col" className="py-1.5 pr-3 font-normal">{first}</th>
              {columns.map(({ label }) => <th key={label} scope="col" className="py-1.5 pr-3 text-right font-normal">{label}</th>)}
            </tr>
          </thead>
          <tbody role="rowgroup" className="grid gap-2 lg:table-row-group">
            {lines.map((l) => (
              <tr key={l.key} role="row" className={`grid grid-cols-2 gap-x-3 rounded-lg border border-slate-200 px-3 py-2 sm:grid-cols-3 lg:table-row lg:rounded-none lg:border-x-0 lg:border-t-0 lg:p-0 ${l.sub ? "ml-3 text-slate-600" : ""}`}>
                <th scope="row" className={`col-span-full min-w-0 break-words py-1.5 text-left lg:pr-3 ${l.sub ? "font-normal lg:pl-4" : "font-medium"}`}>{l.label}</th>
                {columns.map(({ label, value }) => (
                  <td key={label} role="cell" className="py-1.5 tabular-nums lg:pr-3 lg:text-right">
                    <span aria-hidden="true" className="mr-2 block text-xs text-slate-500 lg:hidden">{label}</span>
                    {value(l.stat)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
// Placeholder text such as xxx or [first name]; the campaign cannot start while any is left.
async function BlankNote({ texts }: { texts: (string | null)[] }) {
  const found = placeholders(...texts);
  if (!found.length) return null;
  const t = await getT();
  return <p className="mb-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12.5px] text-amber-900">{t("cc.placeholder", { found: found.slice(0, 5).join(", ") })}</p>;
}

export default async function CampaignPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; msg?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const t = await getT();
  const { supabase, org, user, canWrite } = await getOrgContext();
  const { data: campaign } = await supabase.from("campaigns").select("*").eq("id", id).eq("organization_id", org.id).maybeSingle();
  if (!campaign) notFound();
  const [{ data: steps }, { data: mailboxes }, { data: selected }, { data: labels }, enrollments, { data: sample }, { data: engagement, error: engagementError }, { data: messageStats, error: statsError }, { data: aiSettings }, { data: aiDrafts }, { data: trackerRows }, { data: branchRows }, { data: templateRows }, { data: zoneRows }] = await Promise.all([
    supabase.from("campaign_steps").select("*").eq("campaign_id", id).eq("organization_id", org.id).order("position"),
    readRows((a, b, options) => supabase.from("mailboxes").select("id, email, from_name, status, provider, mailbox_servers(smtp_host), mailbox_health(band)", options)
      .eq("organization_id", org.id).order("email").order("id").range(a, b)),
    readRows((a, b, options) => supabase.from("campaign_mailboxes").select("mailbox_id", options)
      .eq("campaign_id", id).eq("organization_id", org.id).order("mailbox_id").range(a, b)),
    supabase.from("labels").select("id, name").eq("organization_id", org.id).order("name"),
    Promise.all((["active", "completed", "stopped", "failed"] as const).map(async (status) => {
      const { count } = await supabase.from("campaign_contacts").select("id", { count: "exact", head: true }).eq("campaign_id", id).eq("organization_id", org.id).eq("status", status);
      return { status, n: count };
    })),
    supabase.from("contacts").select("*").eq("organization_id", org.id).order("created_at").limit(1).maybeSingle(),
    supabase.rpc("campaign_engagement", { p_campaign: id }),
    supabase.rpc("campaign_message_stats", { p_campaign: id }),
    supabase.from("ai_settings").select("enabled").eq("organization_id", org.id).maybeSingle(),
    supabase.from("ai_drafts").select("id, subject, body").eq("organization_id", org.id).eq("campaign_id", id).eq("kind", "step").eq("status", "draft").order("created_at", { ascending: false }).limit(3),
    supabase.from("site_trackers").select("id, name").eq("organization_id", org.id).order("name"),
    readRows((a, b, options) => supabase.from("campaign_branch_results").select("step_id, outcome", options).eq("campaign_id", id).eq("organization_id", org.id).order("enrollment_id").order("step_id").range(a, b)),
    supabase.from("email_templates").select("id, name, subject, body_plain").eq("organization_id", org.id).order("name").limit(200),
    supabase.rpc("campaign_lead_timezones", { p_org: org.id, p_campaign: id }),
  ]);
  const zones = zoneRows?.[0];
  // Empty when the templates migration has not run yet, so the picker simply hides.
  const templates: PickableTemplate[] = (templateRows ?? []).map((x) => ({ id: x.id, name: x.name, subject: x.subject, body: x.body_plain }));
  const trackers: Tracker[] = trackerRows ?? [];
  const branchCounts = new Map<string, { yes: number; no: number }>();
  for (const r of branchRows ?? []) {
    const c = branchCounts.get(r.step_id) ?? { yes: 0, no: 0 };
    if (r.outcome) c.yes++;
    else c.no++;
    branchCounts.set(r.step_id, c);
  }
  const stepIds = (steps ?? []).map((s) => s.id);
  const { data: variantRows } = stepIds.length
    ? await supabase.from("campaign_step_variants").select("*").eq("organization_id", org.id).in("step_id", stepIds).order("label")
    : { data: [] };
  const variantsByStep = new Map<string, NonNullable<typeof variantRows>>();
  for (const v of variantRows ?? []) variantsByStep.set(v.step_id, [...(variantsByStep.get(v.step_id) ?? []), v]);
  const [{ data: ruleRows }, { data: moveRows }, { data: otherCampaigns }, reportLinks] = await Promise.all([
    supabase.from("campaign_rules").select("*").eq("campaign_id", id).eq("organization_id", org.id).order("created_at"),
    readRows((a, b, options) => supabase.from("campaign_rule_moves").select("rule_id, outcome", options).eq("from_campaign_id", id).eq("organization_id", org.id).order("id").range(a, b)),
    supabase.from("campaigns").select("id, name, status").eq("organization_id", org.id).neq("id", id).neq("status", "completed").order("name").limit(200),
    listCampaignReportLinks(supabase, org.id, id),
  ]);
  const moveCounts = new Map<string, Record<string, number>>();
  for (const m of moveRows ?? []) {
    const c = moveCounts.get(m.rule_id) ?? {};
    c[m.outcome] = (c[m.outcome] ?? 0) + 1;
    moveCounts.set(m.rule_id, c);
  }
  const ruleTargets: RuleTarget[] = [
    ...(otherCampaigns ?? []).map((c) => {
      // Campaigns sharing a name are told apart by their status.
      const shared = (otherCampaigns ?? []).filter((o) => o.name === c.name).length > 1;
      const name = cleanText(c.name, 100) + (shared ? ` (${tLabel(t, "st", c.status)})` : "");
      return { value: `campaign:${c.id}`, label: t("cm.targetCampaign", { name }) };
    }),
    ...(steps ?? []).filter((s) => s.type !== "branch").map((s) => ({ value: `step:${s.id}`, label: t("cm.targetStep", { step: stepLabel(s, (steps ?? []).indexOf(s) + 1, t) }) })),
  ];
  // The live state of every promotion test; a failed lookup shows no verdict instead of breaking the page.
  const promotion = new Map<string, PromotionState | null>();
  for (const s of steps ?? []) {
    if (s.type !== "email" || !(variantsByStep.get(s.id) ?? []).some((v) => v.active)) continue;
    const { data } = await supabase.rpc("evaluate_step_promotion", { p_step: s.id });
    promotion.set(s.id, parsePromotion(data));
  }
  const stats = engagement?.[0];
  const sentCount = Number(stats?.sent ?? 0);
  const openedCount = Number(stats?.opened ?? 0);
  const clickedCount = Number(stats?.clicked ?? 0);
  const rate = (count: number, enabled: boolean) => enabled || count > 0
    ? sentCount > 0 ? `${Math.round((count / sentCount) * 100)}%` : "—"
    : t("cm.off");
  const statRows = messageStats ?? [];
  const stepLines: StatLine[] = [];
  const mailboxLines: StatLine[] = [];
  if (statRows.some((r) => Number(r.sent) > 0)) {
    const stepIndex = new Map((steps ?? []).map((s, i) => [s.id, i]));
    (steps ?? []).forEach((s, i) => {
      if (s.type !== "email") return;
      const rows = statRows.filter((r) => r.step_id === s.id);
      const total = zeroStat();
      for (const r of rows) addStat(total, r);
      const label = s.name?.trim() || (s.subject ?? "").slice(0, 60) || t("cm.email");
      stepLines.push({ key: s.id, label: `${i + 1}. ${label}`, stat: total });
      const known = variantsByStep.get(s.id) ?? [];
      if (known.length === 0 && rows.every((r) => r.variant_id === null)) return;
      const variantStat = (vid: string | null) => {
        const st = zeroStat();
        for (const r of rows) if (r.variant_id === vid) addStat(st, r);
        return st;
      };
      stepLines.push({ key: `${s.id}:A`, label: t("cm.variantA"), sub: true, stat: variantStat(null) });
      for (const v of known) stepLines.push({ key: v.id, label: v.active ? t("cm.variant", { label: v.label }) : t("cm.variantArchived", { label: v.label }), sub: true, stat: variantStat(v.id) });
      const knownIds = new Set(known.map((v) => v.id));
      const other = zeroStat();
      for (const r of rows) if (r.variant_id !== null && !knownIds.has(r.variant_id)) addStat(other, r);
      if (other.sent > 0) stepLines.push({ key: `${s.id}:removed`, label: t("cm.removedVariant"), sub: true, stat: other });
    });
    const removedStep = zeroStat();
    for (const r of statRows) if (r.step_id === null || !stepIndex.has(r.step_id)) addStat(removedStep, r);
    if (removedStep.sent > 0) stepLines.push({ key: "removed-step", label: t("cm.removedStep"), stat: removedStep });
    const byMailbox = new Map<string, Stat>();
    for (const r of statRows) {
      const key = r.mailbox_id !== null && (mailboxes ?? []).some((m) => m.id === r.mailbox_id) ? r.mailbox_id : "removed";
      const st = byMailbox.get(key) ?? zeroStat();
      addStat(st, r);
      byMailbox.set(key, st);
    }
    for (const m of mailboxes ?? []) {
      const st = byMailbox.get(m.id);
      if (st) mailboxLines.push({ key: m.id, label: m.email, stat: st });
    }
    const removedMailbox = byMailbox.get("removed");
    if (removedMailbox) mailboxLines.push({ key: "removed-mailbox", label: t("cm.removedMailbox"), stat: removedMailbox });
  }
  const chosen = new Set((selected ?? []).map((s) => s.mailbox_id));
  const knownMailboxes = new Set(mailboxes?.map(m => m.id));
  const completeSenders = mailboxes && selected && knownMailboxes.size === mailboxes.length &&
    chosen.size === selected.length && selected.every(row => knownMailboxes.has(row.mailbox_id));
  const senderLocked = campaign.status !== "draft" && campaign.status !== "paused";
  const counts = Object.fromEntries(enrollments.filter((e) => e.n).map((e) => [e.status, e.n]));
  // A failed count is null and never claims that sending is over.
  const nothingLeft = campaign.status === "active" && enrollments.some((e) => e.status === "active" && e.n === 0);
  const sampleData = sample ? contactData(sample) : SAMPLE_CONTACT;
  const locked = campaign.status === "active" || !canWrite;
  const candidates = (mailboxes ?? []).filter(supportsCampaigns);
  const testMailboxes = candidates.filter(campaignSenderAvailable).sort((a, b) => Number(chosen.has(b.id)) - Number(chosen.has(a.id)));
  const SECTION = "scroll-mt-24 border-b border-slate-200 px-4 py-6 sm:px-6 lg:px-8";
  const statusTone: Record<string, string> = { active: "text-emerald-700 bg-emerald-50 border-emerald-200", paused: "text-amber-700 bg-amber-50 border-amber-200", draft: "text-slate-600 bg-slate-50 border-slate-200", completed: "text-sky-700 bg-sky-50 border-sky-200" };
  const metrics = [
    { label: t("cm.sent"), value: sentCount, count: undefined as number | undefined, enabled: true },
    { label: t("cm.opened"), value: rate(openedCount, campaign.track_opens), count: openedCount, enabled: campaign.track_opens },
    { label: t("cm.clicked"), value: rate(clickedCount, campaign.track_clicks), count: clickedCount, enabled: campaign.track_clicks },
    { label: t("cm.replied"), value: Number(stats?.replied ?? 0), count: undefined, enabled: true },
    { label: t("cm.bounced"), value: Number(stats?.bounced ?? 0), count: undefined, enabled: true },
  ];
  // A draft that has sent nothing leads with its setup; empty results wait at the bottom.
  const resultsLast = campaign.status === "draft" && sentCount === 0;
  const resultsBlock = (
    <>
      <section aria-labelledby="campaign-results" className={SECTION}>
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <SectionLabel><span id="campaign-results" tabIndex={-1}>{t("cm.results")}</span></SectionLabel>
          <span className="text-[11px] text-slate-500">{t("cm.resultsAllTime")}</span>
        </div>
        {engagementError ? <Alert>{t("cm.resultsUnavailable")}</Alert> : (
          <div className="grid grid-cols-2 overflow-hidden rounded-lg border border-slate-200 sm:grid-cols-3 lg:grid-cols-5">
            {metrics.map((metric) => (
              <div key={metric.label} className="border-slate-200 px-4 py-3 not-last:border-r max-lg:border-b">
                <div className="text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">{metric.label}</div>
                <div className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">{metric.value}</div>
                {metric.count !== undefined && sentCount > 0 && (metric.enabled || metric.count > 0) && (
                  <div className="font-mono text-[11px] text-slate-500">{t("cm.resultsCount", { count: metric.count, sent: sentCount })}</div>
                )}
              </div>
            ))}
          </div>
        )}
        {statsError && <div className="mt-3"><Alert>{t("cm.breakdownUnavailable")}</Alert></div>}
        {stepLines.length > 0 && <StatsTable title={t("cm.byStep")} first={t("cm.step")} lines={stepLines} />}
        {mailboxLines.length > 0 && <StatsTable title={t("cm.byMailbox")} first={t("cm.mailbox")} lines={mailboxLines} />}
        <p className="mt-3 text-[11px] text-slate-500">{t("cm.opensNote")}</p>
      </section>
      <ReportsSection campaignId={id} links={reportLinks} canWrite={canWrite} t={t} className={SECTION} />
    </>
  );
  return (
    <div className="-mx-4 -my-6 flex flex-col pb-10 sm:-mx-6 lg:-mx-8">
      <div className="flex min-h-12 flex-wrap items-center gap-3 border-b border-slate-200 px-4 py-2 sm:px-6 lg:px-8">
        <Link href="/app/campaigns" className="inline-flex items-center gap-1 text-[12px] text-slate-500 hover:text-slate-900">
          <ArrowLeft aria-hidden="true" className="size-3.5" />
          {t("nav.campaigns")}
        </Link>
        <span aria-hidden="true" className="h-4 w-px bg-slate-200" />
        <h1 className="min-w-0 truncate text-[14px] font-semibold text-slate-900">{campaign.name}</h1>
        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium tracking-[0.1em] uppercase ${statusTone[campaign.status] ?? statusTone.draft}`}>{tLabel(t, "st", campaign.status)}</span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <a href="#campaign-reports" className={buttonClass("ghost")}>
            <Share2 aria-hidden="true" className="size-3.5" />
            {t("rp.shareReport")}
          </a>
          <Link href={`/app/unibox?campaign=${id}`} className={buttonClass("ghost")}>
            <Inbox aria-hidden="true" className="size-3.5" />
            {t("ub.campaignReplies")}
          </Link>
          {canWrite && campaign.status === "active" && (
            <form action={pauseCampaign.bind(null, id)}>
              <Button type="submit" variant="secondary">
                <Pause aria-hidden="true" className="size-3.5" />
                {t("cm.pause")}
              </Button>
            </form>
          )}
          <Link href={`/app/campaigns/${id}/review`} className={buttonClass(canWrite && campaign.status !== "active" ? "primary" : "secondary")}>
            <Rocket aria-hidden="true" className="size-3.5" />
            {t("cm.review")}
          </Link>
        </div>
      </div>
      <nav aria-label={t("nav.campaigns")} className="sticky top-0 z-10 flex gap-1 md:top-14 overflow-x-auto border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6 lg:px-8">
        {(() => {
          const setup = [["campaign-steps", "cm.steps"], ["campaign-senders", "cm.senders"], ["campaign-contacts", "nav.contacts"], ["campaign-settings", "cm.settings"]] as const;
          const results = [["campaign-results", "cm.results"], ["campaign-reports", "rp.section"]] as const;
          return resultsLast ? [...setup, ...results] : [...results, ...setup];
        })().map(([section, label]) => (
          <a key={section} href={`#${section}`} className="inline-flex h-10 shrink-0 items-center px-2.5 text-[12.5px] text-slate-600 hover:text-slate-900">{t(label)}</a>
        ))}
      </nav>
      {(sp.error || sp.msg || nothingLeft) && (
        <div className="flex flex-col gap-2 px-4 pt-3 sm:px-6 lg:px-8">
          {sp.error && <Alert>{sp.error}</Alert>}
          {sp.msg && <Alert tone="info">{sp.msg}</Alert>}
          {nothingLeft && <Alert tone="info">{t("cm.nothingLeft")}</Alert>}
        </div>
      )}
      {!resultsLast && resultsBlock}
      <section className={SECTION}>
        <SectionLabel className="mb-4"><span id="campaign-steps" tabIndex={-1}>{t("cm.steps")}</span></SectionLabel>
        {locked && <p className="mb-3 text-sm text-slate-500">{t("cm.pauseToChange")}</p>}
        <div className="flex flex-col gap-4">
          {(steps ?? []).map((s, i) => {
            const stepVariants = s.type === "email" ? (variantsByStep.get(s.id) ?? []) : [];
            const previewTo = sample?.email ?? t("cm.sampleContact");
            const followUp = (steps ?? []).slice(0, i).some((p) => p.type === "email");
            const threadHint = t("cm.threadHint");
            return (
              <div key={s.id} className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">
                    <span className="grid size-6 place-items-center rounded-full bg-sky-50 font-mono text-[11px] tracking-normal text-sky-700">{i + 1}</span>
                    {s.type === "email" ? <Mail aria-hidden="true" className="size-3.5" /> : s.type === "wait" ? <Clock aria-hidden="true" className="size-3.5" /> : <GitBranch aria-hidden="true" className="size-3.5" />}
                    {typeName(s, t)}
                  </span>
                  <span className="flex flex-wrap gap-1">
                    <form action={moveStep.bind(null, id, s.id, "up")}>
                      <Button type="submit" variant="secondary" className="h-7 px-2" disabled={locked || i === 0}>
                        {t("cm.up")}
                      </Button>
                    </form>
                    <form action={moveStep.bind(null, id, s.id, "down")}>
                      <Button type="submit" variant="secondary" className="h-7 px-2" disabled={locked || i === (steps ?? []).length - 1}>
                        {t("cm.down")}
                      </Button>
                    </form>
                    {s.type === "email" && !locked ? (
                      <ConfirmRemove action={deleteStep.bind(null, id, s.id)} label={t("cm.delete")}
                        warning={t(stepVariants.length ? "cm.stepSureVariants" : "cm.stepSure")} confirm={t("cm.stepYes")} />
                    ) : (
                      <form action={deleteStep.bind(null, id, s.id)}>
                        <Button type="submit" variant="danger" className="h-7 px-2" disabled={locked}>
                          {t("cm.delete")}
                        </Button>
                      </form>
                    )}
                  </span>
                </div>
                {stepVariants.length > 0 && <p className="mb-2 text-sm font-medium">{t("cm.variantA")}</p>}
                {s.type === "branch" ? (
                  (() => {
                    const all = steps ?? [];
                    const later = all.slice(i + 1).map((x, k) => ({ id: x.id, label: stepLabel(x, i + k + 2, t) }));
                    const always = s.branch_condition === "always";
                    const c = branchCounts.get(s.id) ?? { yes: 0, no: 0 };
                    return (
                      <>
                        <p className="text-sm">
                          {always
                            ? t("cm.b.always", { target: targetText(all, s.yes_action, s.yes_step_id, t) })
                            : t("cm.b.cond", { cond: conditionText(s, trackers, t), yes: targetText(all, s.yes_action, s.yes_step_id, t), no: targetText(all, s.no_action, s.no_step_id, t) })}
                        </p>
                        <p className="mb-2 text-xs text-slate-500">{!branchRows ? t("report.incomplete") : always ? t("cm.b.passed", { n: c.yes + c.no }) : t("cm.b.counts", { yes: c.yes, no: c.no })}</p>
                        <form action={updateBranch.bind(null, id, s.id)} className="flex flex-col gap-3">
                          {always ? (
                            <input type="hidden" name="condition" value="always" />
                          ) : (
                            <ConditionFields condition={s.branch_condition} trackerId={s.branch_tracker_id} path={s.branch_path} trackers={trackers} />
                          )}
                          <TargetFields prefix="yes" label={always ? t("cm.then") : t("cm.ifYes")} action={s.yes_action} stepId={s.yes_step_id} later={later} />
                          {!always && <TargetFields prefix="no" label={t("cm.ifNo")} action={s.no_action} stepId={s.no_step_id} later={later} />}
                          <Button type="submit" variant="secondary" disabled={locked}>
                            {t("cm.saveStep")}
                          </Button>
                        </form>
                      </>
                    );
                  })()
                ) : (
                  <>
                  {s.type === "email" && <BlankNote texts={[s.subject, s.body_plain]} />}
                  <KeepForm keep={`step:${s.id}`} action={updateStep.bind(null, id, s.id, s.type)} className="flex flex-col gap-3">
                    {s.type === "email" ? <EmailFields subject={s.subject} body={s.body_plain} name={s.name} /> : <WaitFields seconds={s.wait_seconds} />}
                    <Button type="submit" variant="secondary" disabled={locked}>
                      {t("cm.saveStep")}
                    </Button>
                  </KeepForm>
                  </>
                )}
                {s.type === "email" && <Preview subject={s.subject ?? ""} body={s.body_plain ?? ""} html={s.body_html} data={sampleData} to={previewTo} />}
                {stepVariants
                  .filter((v) => v.active)
                  .map((v) => (
                    <div key={v.id} className="mt-4 border-t border-slate-200 pt-3">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-medium">{t("cm.variant", { label: v.label })}</p>
                        {locked ? (
                          <Button type="button" variant="danger" className="h-7 px-2" disabled>{t("cm.delete")}</Button>
                        ) : (
                          <ConfirmRemove action={deleteVariant.bind(null, id, v.id)} label={t("cm.delete")} warning={t("cm.variantSure")} confirm={t("cm.variantYes")} />
                        )}
                      </div>
                      {followUp && <p className="mb-2 text-xs text-slate-500">{threadHint}</p>}
                      <BlankNote texts={[v.subject, v.body_plain]} />
                      <KeepForm keep={`variant:${v.id}`} action={updateVariant.bind(null, id, v.id)} className="flex flex-col gap-3">
                        <EmailFields subject={v.subject} body={v.body_plain} withName={false} />
                        <Button type="submit" variant="secondary" disabled={locked}>
                          {t("cm.saveVariant")}
                        </Button>
                      </KeepForm>
                      <Preview subject={v.subject} body={v.body_plain} data={sampleData} to={previewTo} />
                    </div>
                  ))}
                {stepVariants
                  .filter((v) => !v.active)
                  .map((v) => (
                    <p key={v.id} className="mt-2 text-sm text-slate-500">
                      {t("cm.variantArchived", { label: v.label })}
                    </p>
                  ))}
                {canWrite && s.type === "email" && (
                  <KeepForm keep={`test:${s.id}`} action={sendTestStep.bind(null, id, s.id)} className="mt-4 flex flex-wrap items-end gap-2 border-t border-slate-200 pt-3">
                    {stepVariants.some((v) => v.active) && (
                      <Field label={t("cm.variantWord")}>
                        <Select name="variant" defaultValue="a">
                          <option value="a">A</option>
                          {stepVariants
                            .filter((v) => v.active)
                            .map((v) => (
                              <option key={v.id} value={v.id}>
                                {v.label}
                              </option>
                            ))}
                        </Select>
                      </Field>
                    )}
                    <Field label={t("cm.sendFrom")}>
                      <Select name="mailbox" required defaultValue={testMailboxes[0]?.id ?? ""}>
                        {testMailboxes.length === 0 && <option value="">{t("cm.noActiveMailbox")}</option>}
                        {testMailboxes.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.email}
                            {chosen.has(m.id) ? ` (${t("cm.sender")})` : ""}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Button type="submit" variant="secondary">
                      {t("cm.sendTest", { email: user.email ?? t("cm.you") })}
                    </Button>
                  </KeepForm>
                )}
                {s.type === "email" && stepVariants.some((v) => v.active) && (
                  <PromotionPanel campaignId={id} step={s} state={promotion.get(s.id) ?? null} decided={parsePromotion(s.promotion_decision)} />
                )}
                {s.type === "email" && (
                  <KeepForm key={`v${stepVariants.length}`} keep={`add-variant:${s.id}`} action={addVariant.bind(null, id, s.id)} className="mt-4 flex flex-col gap-3 border-t border-slate-200 pt-3">
                    <h3 className="text-[13px] font-medium text-slate-900">{t("cm.addVariant")}</h3>
                    <p className="text-xs text-slate-500">{t("cm.variantHint")}</p>
                    {followUp && <p className="text-xs text-slate-500">{threadHint}</p>}
                    <EmailFields withName={false} />
                    <Button type="submit" variant="secondary" disabled={locked}>
                      {t("cm.addVariant")}
                    </Button>
                  </KeepForm>
                )}
              </div>
            );
          })}
          {(steps ?? []).length === 0 && <p className="text-sm text-slate-500">{t("cm.nosteps")}</p>}
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 md:grid-cols-2">
          <KeepForm key={`e${(steps ?? []).length}`} keep={`add-email:${id}`} action={addStep.bind(null, id, "email")} className="flex flex-col gap-3">
            <h3 className="text-[13px] font-medium text-slate-900">{t("cm.addEmailStep")}</h3>
            <TemplatePicker templates={templates} />
            <EmailFields />
            <Button type="submit" disabled={locked}>
              {t("cm.addEmail")}
            </Button>
          </KeepForm>
          <KeepForm key={`w${(steps ?? []).length}`} keep={`add-wait:${id}`} action={addStep.bind(null, id, "wait")} className="flex flex-col gap-3">
            <h3 className="text-[13px] font-medium text-slate-900">{t("cm.addWaitStep")}</h3>
            <WaitFields seconds={null} />
            <Button type="submit" disabled={locked}>
              {t("cm.addWait")}
            </Button>
          </KeepForm>
        </div>
        <div className="mt-4 flex flex-col gap-3 border-t border-slate-200 pt-4">
          <form action={addBranch.bind(null, id, "condition")} className="flex flex-col gap-3">
            <h3 className="text-[13px] font-medium text-slate-900">{t("cm.addCondition")}</h3>
            <p className="text-xs text-slate-500">
              {t("cm.conditionHint")}
            </p>
            <ConditionFields trackers={trackers} />
            <TargetFields prefix="yes" label={t("cm.ifYes")} later={null} />
            <TargetFields prefix="no" label={t("cm.ifNo")} later={null} />
            <Button type="submit" disabled={locked}>
              {t("cm.addCondition")}
            </Button>
          </form>
          <form action={addBranch.bind(null, id, "end")} className="flex flex-col gap-2">
            <p className="text-xs text-slate-500">{t("cm.pathsHint")}</p>
            <Button type="submit" variant="secondary" className="self-start" disabled={locked}>
              {t("cm.addEndPath")}
            </Button>
          </form>
          <ul className="list-disc pl-5 text-xs text-slate-500">
            <li>{t("cm.need.opened")}</li>
            <li>{t("cm.need.clicked")}</li>
            <li>{t("cm.need.replied")}</li>
            <li>{t("cm.need.visited")}</li>
          </ul>
        </div>
        <div className="mt-4 flex flex-col gap-3 border-t border-slate-200 pt-4">
          <h3 className="text-[13px] font-medium text-slate-900">{t("cm.ai")}</h3>
          {!aiSettings?.enabled ? (
            <p className="text-sm text-slate-500">
              {t("cm.aiOff")}{" "}
              <Link href="/app/settings/ai" className="text-sky-700">
                {t("cm.aiLink")}
              </Link>
              .
            </p>
          ) : (
            !locked && (
              <KeepForm keep={`ai:${id}`} action={draftStepWithAi.bind(null, id)} className="flex flex-col gap-3">
                <Field label={t("cm.brief")}>
                  <textarea
                    name="brief"
                    required
                    minLength={10}
                    maxLength={2000}
                    rows={3}
                    placeholder={t("cm.briefHint")}
                    className="w-full rounded-md border border-slate-200 bg-white p-3 text-[13px] shadow-xs focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-100"
                  />
                </Field>
                <div className="flex flex-wrap items-end gap-2">
                  <Field label={t("cm.tone")}>
                    <Select name="tone" defaultValue="friendly">
                      <option value="friendly">{t("cm.tone.friendly")}</option>
                      <option value="direct">{t("cm.tone.direct")}</option>
                      <option value="formal">{t("cm.tone.formal")}</option>
                    </Select>
                  </Field>
                  <Field label={t("cm.position")}>
                    <Select name="position" defaultValue={(steps ?? []).some((s) => s.type === "email") ? "follow_up" : "first"}>
                      <option value="first">{t("cm.pos.first")}</option>
                      <option value="follow_up">{t("cm.pos.follow")}</option>
                    </Select>
                  </Field>
                  <Button type="submit" variant="secondary">
                    {t("cm.draft")}
                  </Button>
                </div>
                <p className="text-xs text-slate-500">{t("cm.draftHint")}</p>
              </KeepForm>
            )
          )}
          {(aiDrafts ?? []).map((d) => (
            <div key={d.id} className="rounded-md border border-slate-200 p-3">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-xs font-medium uppercase text-slate-500">{t("cm.aiDraft")}</p>
                <form action={discardAiDraft.bind(null, id, d.id)}>
                  <Button type="submit" variant="secondary" className="h-7 px-2">
                    {t("cm.discard")}
                  </Button>
                </form>
              </div>
              <KeepForm keep={`draft:${d.id}`} action={applyAiDraftAsStep.bind(null, id, d.id)} className="flex flex-col gap-3">
                <EmailFields subject={d.subject} body={d.body} />
                <Button type="submit" disabled={locked}>
                  {t("cm.addAsStep")}
                </Button>
              </KeepForm>
              <Preview subject={d.subject ?? ""} body={d.body} data={sampleData} to={sample?.email ?? t("cm.sampleContact")} />
            </div>
          ))}
        </div>
      </section>
      {/* View-only members see these settings but cannot change them. */}
      <fieldset disabled={!canWrite} className="contents">
      <section className={SECTION}>
        <SectionLabel className="mb-4"><span id="campaign-senders" tabIndex={-1}>{t("cm.senders")}</span></SectionLabel>
        {!completeSenders ? <Alert>{t("cm.senderReload")}</Alert> : (
          <form action={saveSenders.bind(null, id)}>
            <input type="hidden" name="previousSenders" value={JSON.stringify([...chosen])} />
            {senderLocked && <Alert tone="info">{t("cm.senderLocked")}</Alert>}
            <fieldset disabled={senderLocked} className="flex max-w-2xl flex-col gap-2 text-[13px]">
              {(mailboxes ?? []).some((m) => chosen.has(m.id) && !supportsCampaigns(m)) && (
                <p className="text-amber-800">{t("cm.removeUnsupported")}</p>
              )}
              {chosen.size === 0 && candidates.length > 0 && <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">{t("cm.pickSender")}</p>}
              {candidates.map((m) => (
                <label key={m.id} className="flex cursor-pointer items-center gap-2.5 rounded-md border border-slate-200 px-3 py-2 hover:bg-slate-50 has-checked:border-sky-200 has-checked:bg-sky-50/60">
                  <input type="checkbox" name="mailbox" value={m.id} defaultChecked={chosen.has(m.id)} className="wb-check" />
                  {m.from_name ? `${m.from_name} ` : ""}
                  <span className="text-slate-500">{m.email}</span>
                  {m.status === "active" && healthPaused(m.mailbox_health) && <span className="text-xs text-amber-700">{t("hb.paused")}</span>}
                  {m.status !== "active" && <span className="text-xs text-amber-700">({tLabel(t, "st", m.status)})</span>}
                </label>
              ))}
              {candidates.some(m => healthPaused(m.mailbox_health)) && <Link className="text-amber-800 underline" href="/app/deliverability">{t("cp.sender.health_paused")}</Link>}
              {candidates.length === 0 && (
                <p className="text-slate-500">
                  {t("cm.noSenders")} <Link href="/app/mailboxes" className="text-sky-700">{t("cm.addOne")}</Link>.
                </p>
              )}
              {chosen.size > 0 && !senderLocked && canWrite && (
                <label className="flex items-center gap-2 text-slate-600">
                  <input type="checkbox" className="wb-check" name="confirmEmpty" value="1" />
                  {t("cm.confirmEmpty")}
                </label>
              )}
              {!senderLocked && canWrite && <div className="flex flex-wrap gap-2">
                <Button type="submit" variant="secondary">{t("cm.saveSenders")}</Button>
                <Button type="submit" name="review" value="1">{t("cm.senderReview")}</Button>
              </div>}
            </fieldset>
          </form>
        )}
      </section>
      <section className={SECTION}>
        <SectionLabel className="mb-4"><span id="campaign-contacts" tabIndex={-1}>{t("nav.contacts")}</span></SectionLabel>
        <p className="mb-3 text-sm text-slate-600">
          {Object.keys(counts).length === 0 ? t("cm.noEnrolled") : Object.entries(counts).map(([k, v]) => `${v} ${tLabel(t, "st", k)}`).join(", ")}
        </p>
        <form action={enrollContacts.bind(null, id)} className="flex items-end gap-2">
          <Field label={t("sg.enroll")}>
            <Select name="label" defaultValue="all">
              <option value="all">{t("cm.allSubscribed")}</option>
              {(labels ?? []).map((l) => (
                <option key={l.id} value={l.id}>
                  {t("cm.labelOption", { name: l.name })}
                </option>
              ))}
            </Select>
          </Field>
          <Button type="submit">{t("sg.enroll")}</Button>
        </form>
      </section>
      {!moveRows && !!ruleRows?.length && <Alert>{t("report.incomplete")}</Alert>}
      <RulesCard campaignId={id} rules={ruleRows ?? []} targets={ruleTargets} moveCounts={moveCounts} aiOn={aiSettings?.enabled === true} />
      <section className={SECTION}>
        <SectionLabel className="mb-4"><span id="campaign-settings" tabIndex={-1}>{t("cm.settings")}</span></SectionLabel>
        <KeepForm keep={`campaign:${id}`} action={updateCampaign.bind(null, id)} className="flex flex-col gap-3">
          <CampaignFields values={campaign} />
          {zones && zones.known + zones.guessed + zones.missing > 0 && (
            <p className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
              {t("cm.zones", { known: zones.known, guessed: zones.guessed, missing: zones.missing, tz: campaign.timezone })}
            </p>
          )}
          <Button type="submit" variant="secondary" className="self-start">
            {t("cm.saveSettings")}
          </Button>
        </KeepForm>
      </section>
      </fieldset>
      {resultsLast && resultsBlock}
    </div>
  );
}
