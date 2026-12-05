import Link from "next/link";
import { notFound } from "next/navigation";
import { getOrgContext } from "@/lib/org";
import { Alert, Card, PageHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { SAMPLE_CONTACT, contactData, renderEmailPreview, type MergeData } from "@/lib/merge";
import { cleanText } from "@/lib/input";
import type { Database } from "@/lib/database.types";
import { getT } from "@/lib/i18n/server";
import { tLabel, type MessageKey, type Translate } from "@/lib/i18n";
import { parsePromotion, type PromotionState } from "@/lib/send/rules";
import { PromotionPanel } from "./promotion";
import { RulesCard, type RuleTarget } from "./rules";
import { CampaignFields } from "../settings-fields";
import { MergeInsert } from "../merge-insert";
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
          className="w-full rounded-md border border-slate-300 bg-white p-3 text-sm focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-100"
        />
      </Field>
      <MergeInsert />
    </>
  );
}
async function Preview({ subject: subjectTemplate, body: bodyTemplate, html, data, to }: { subject: string; body: string; html?: string | null; data: MergeData; to: string }) {
  const t = await getT();
  const { subject, body, missing } = renderEmailPreview(subjectTemplate, bodyTemplate, data, html);
  return (
    <div className="mt-3 rounded-md bg-slate-50 p-3 text-sm [overflow-wrap:anywhere]">
      <p className="mb-1 text-xs font-medium uppercase text-slate-500">{t("cm.previewFor", { to })}</p>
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
      <h3 className="mb-2 text-sm font-medium">{title}</h3>
      <div className="overflow-x-auto">
        <table role="table" aria-label={title} className="block w-full border-collapse text-sm lg:table">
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
  const [{ data: steps }, { data: mailboxes }, { data: selected }, { data: labels }, { data: enrollments }, { data: sample }, { data: engagement, error: engagementError }, { data: messageStats, error: statsError }, { data: aiSettings }, { data: aiDrafts }, { data: trackerRows }, { data: branchRows }] = await Promise.all([
    supabase.from("campaign_steps").select("*").eq("campaign_id", id).eq("organization_id", org.id).order("position"),
    supabase.from("mailboxes").select("id, email, from_name, status").eq("organization_id", org.id).order("email"),
    supabase.from("campaign_mailboxes").select("mailbox_id").eq("campaign_id", id).eq("organization_id", org.id),
    supabase.from("labels").select("id, name").eq("organization_id", org.id).order("name"),
    supabase.from("campaign_contacts").select("status").eq("campaign_id", id).eq("organization_id", org.id).limit(10000),
    supabase.from("contacts").select("*").eq("organization_id", org.id).order("created_at").limit(1).maybeSingle(),
    supabase.rpc("campaign_engagement", { p_campaign: id }),
    supabase.rpc("campaign_message_stats", { p_campaign: id }),
    supabase.from("ai_settings").select("enabled").eq("organization_id", org.id).maybeSingle(),
    supabase.from("ai_drafts").select("id, subject, body").eq("organization_id", org.id).eq("campaign_id", id).eq("kind", "step").eq("status", "draft").order("created_at", { ascending: false }).limit(3),
    supabase.from("site_trackers").select("id, name").eq("organization_id", org.id).order("name"),
    supabase.from("campaign_branch_results").select("step_id, outcome").eq("campaign_id", id).eq("organization_id", org.id).limit(10000),
  ]);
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
  const [{ data: ruleRows }, { data: moveRows }, { data: otherCampaigns }] = await Promise.all([
    supabase.from("campaign_rules").select("*").eq("campaign_id", id).eq("organization_id", org.id).order("created_at"),
    supabase.from("campaign_rule_moves").select("rule_id, outcome").eq("from_campaign_id", id).eq("organization_id", org.id).limit(10000),
    supabase.from("campaigns").select("id, name, status").eq("organization_id", org.id).neq("id", id).neq("status", "completed").order("name").limit(200),
  ]);
  const moveCounts = new Map<string, Record<string, number>>();
  for (const m of moveRows ?? []) {
    const c = moveCounts.get(m.rule_id) ?? {};
    c[m.outcome] = (c[m.outcome] ?? 0) + 1;
    moveCounts.set(m.rule_id, c);
  }
  const ruleTargets: RuleTarget[] = [
    ...(otherCampaigns ?? []).map((c) => ({ value: `campaign:${c.id}`, label: t("cm.targetCampaign", { name: cleanText(c.name, 100) }) })),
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
  const counts: Record<string, number> = {};
  for (const e of enrollments ?? []) counts[e.status] = (counts[e.status] ?? 0) + 1;
  const sampleData = sample ? contactData(sample) : SAMPLE_CONTACT;
  const locked = campaign.status === "active" || !canWrite;
  const testMailboxes = (mailboxes ?? []).filter((m) => m.status === "active").sort((a, b) => Number(chosen.has(b.id)) - Number(chosen.has(a.id)));
  return (
    <div className="flex max-w-5xl flex-col gap-4">
      <PageHeader
        title={campaign.name}
        actions={
          <>
            <span className="text-sm text-slate-500">{tLabel(t, "st", campaign.status)}</span>
            {canWrite && campaign.status === "active" && (
              <form action={pauseCampaign.bind(null, id)}>
                <Button type="submit" variant="secondary">
                  {t("cm.pause")}
                </Button>
              </form>
            )}
            <Link href={`/app/campaigns/${id}/review`} className={canWrite && campaign.status !== "active"
              ? "inline-flex min-h-9 items-center rounded-md bg-teal-700 px-3 text-sm font-medium text-white hover:bg-teal-800"
              : "text-sm text-sky-700"}>
              {t("cm.review")}
            </Link>
            <Link href="/app/campaigns" className="text-sm text-sky-700">
              {t("form.back")}
            </Link>
          </>
        }
      />
      {sp.error && <Alert>{sp.error}</Alert>}
      {sp.msg && <Alert tone="info">{sp.msg}</Alert>}
      <nav aria-label={t("nav.campaigns")} className="flex flex-wrap gap-2 text-sm lg:hidden">
        {([
          ["campaign-results", "cm.results"], ["campaign-steps", "cm.steps"], ["campaign-senders", "cm.senders"],
          ["campaign-contacts", "nav.contacts"], ["campaign-settings", "cm.settings"],
        ] as const).map(([section, label]) => (
          <a key={section} href={`#${section}`} className="rounded-md border border-slate-300 px-3 py-1.5 hover:bg-slate-50">{t(label)}</a>
        ))}
      </nav>
      <Card>
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="campaign-results" tabIndex={-1} className="scroll-mt-4 font-semibold">{t("cm.results")}</h2>
          <div className="flex flex-wrap items-baseline gap-3 text-xs">
            <span className="text-slate-600">{t("cm.resultsAllTime")}</span>
            <Link href={`/app/unibox?campaign=${id}`} className="font-medium text-sky-700 underline">{t("ub.campaignReplies")}</Link>
          </div>
        </div>
        {engagementError ? <Alert>{t("cm.resultsUnavailable")}</Alert> : (
          <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3 lg:grid-cols-5">
            {[
              { label: t("cm.sent"), value: sentCount },
              { label: t("cm.opened"), value: rate(openedCount, campaign.track_opens), count: openedCount, enabled: campaign.track_opens },
              { label: t("cm.clicked"), value: rate(clickedCount, campaign.track_clicks), count: clickedCount, enabled: campaign.track_clicks },
              { label: t("cm.replied"), value: Number(stats?.replied ?? 0) },
              { label: t("cm.bounced"), value: Number(stats?.bounced ?? 0) },
            ].map((metric) => (
              <div key={metric.label} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                <dt className="text-slate-600">{metric.label}</dt>
                <dd className="text-xl font-semibold text-slate-950 tabular-nums">{metric.value}</dd>
                {metric.count !== undefined && sentCount > 0 && (metric.enabled || metric.count > 0) && (
                  <dd className="text-xs text-slate-600">{t("cm.resultsCount", { count: metric.count, sent: sentCount })}</dd>
                )}
              </div>
            ))}
          </dl>
        )}
        {statsError && <div className="mt-3"><Alert>{t("cm.breakdownUnavailable")}</Alert></div>}
        {stepLines.length > 0 && <StatsTable title={t("cm.byStep")} first={t("cm.step")} lines={stepLines} />}
        {mailboxLines.length > 0 && <StatsTable title={t("cm.byMailbox")} first={t("cm.mailbox")} lines={mailboxLines} />}
        <p className="mt-3 text-xs text-slate-500">{t("cm.opensNote")}</p>
      </Card>
      <Card>
        <h2 id="campaign-steps" tabIndex={-1} className="mb-3 scroll-mt-4 font-medium">{t("cm.steps")}</h2>
        {locked && <p className="mb-3 text-sm text-slate-500">{t("cm.pauseToChange")}</p>}
        <div className="flex flex-col gap-4">
          {(steps ?? []).map((s, i) => {
            const stepVariants = s.type === "email" ? (variantsByStep.get(s.id) ?? []) : [];
            const previewTo = sample?.email ?? t("cm.sampleContact");
            const followUp = (steps ?? []).slice(0, i).some((p) => p.type === "email");
            const threadHint = t("cm.threadHint");
            return (
              <div key={s.id} className="rounded-md border border-slate-200 p-3">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs font-medium uppercase text-slate-500">
                  <span>
                    {i + 1}. {typeName(s, t)}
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
                    <form action={deleteStep.bind(null, id, s.id)}>
                      <Button type="submit" variant="danger" className="h-7 px-2" disabled={locked}>
                        {t("cm.delete")}
                      </Button>
                    </form>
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
                        <p className="mb-2 text-xs text-slate-500">{always ? t("cm.b.passed", { n: c.yes + c.no }) : t("cm.b.counts", { yes: c.yes, no: c.no })}</p>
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
                  <form action={updateStep.bind(null, id, s.id, s.type)} className="flex flex-col gap-3">
                    {s.type === "email" ? <EmailFields subject={s.subject} body={s.body_plain} name={s.name} /> : <WaitFields seconds={s.wait_seconds} />}
                    <Button type="submit" variant="secondary" disabled={locked}>
                      {t("cm.saveStep")}
                    </Button>
                  </form>
                )}
                {s.type === "email" && <Preview subject={s.subject ?? ""} body={s.body_plain ?? ""} html={s.body_html} data={sampleData} to={previewTo} />}
                {stepVariants
                  .filter((v) => v.active)
                  .map((v) => (
                    <div key={v.id} className="mt-4 border-t border-slate-200 pt-3">
                      <div className="mb-2 flex items-center justify-between">
                        <p className="text-sm font-medium">{t("cm.variant", { label: v.label })}</p>
                        <form action={deleteVariant.bind(null, id, v.id)}>
                          <Button type="submit" variant="danger" className="h-7 px-2" disabled={locked}>
                            {t("cm.delete")}
                          </Button>
                        </form>
                      </div>
                      {followUp && <p className="mb-2 text-xs text-slate-500">{threadHint}</p>}
                      <form action={updateVariant.bind(null, id, v.id)} className="flex flex-col gap-3">
                        <EmailFields subject={v.subject} body={v.body_plain} withName={false} />
                        <Button type="submit" variant="secondary" disabled={locked}>
                          {t("cm.saveVariant")}
                        </Button>
                      </form>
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
                {s.type === "email" && (
                  <form action={sendTestStep.bind(null, id, s.id)} className="mt-4 flex flex-wrap items-end gap-2 border-t border-slate-200 pt-3">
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
                  </form>
                )}
                {s.type === "email" && stepVariants.some((v) => v.active) && (
                  <PromotionPanel campaignId={id} step={s} state={promotion.get(s.id) ?? null} decided={parsePromotion(s.promotion_decision)} />
                )}
                {s.type === "email" && (
                  <form action={addVariant.bind(null, id, s.id)} className="mt-4 flex flex-col gap-3 border-t border-slate-200 pt-3">
                    <h3 className="text-sm font-medium">{t("cm.addVariant")}</h3>
                    <p className="text-xs text-slate-500">{t("cm.variantHint")}</p>
                    {followUp && <p className="text-xs text-slate-500">{threadHint}</p>}
                    <EmailFields withName={false} />
                    <Button type="submit" variant="secondary" disabled={locked}>
                      {t("cm.addVariant")}
                    </Button>
                  </form>
                )}
              </div>
            );
          })}
          {(steps ?? []).length === 0 && <p className="text-sm text-slate-500">{t("cm.nosteps")}</p>}
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 md:grid-cols-2">
          <form action={addStep.bind(null, id, "email")} className="flex flex-col gap-3">
            <h3 className="text-sm font-medium">{t("cm.addEmailStep")}</h3>
            <EmailFields />
            <Button type="submit" disabled={locked}>
              {t("cm.addEmail")}
            </Button>
          </form>
          <form action={addStep.bind(null, id, "wait")} className="flex flex-col gap-3">
            <h3 className="text-sm font-medium">{t("cm.addWaitStep")}</h3>
            <WaitFields seconds={null} />
            <Button type="submit" disabled={locked}>
              {t("cm.addWait")}
            </Button>
          </form>
        </div>
        <div className="mt-4 flex flex-col gap-3 border-t border-slate-200 pt-4">
          <form action={addBranch.bind(null, id, "condition")} className="flex flex-col gap-3">
            <h3 className="text-sm font-medium">{t("cm.addCondition")}</h3>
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
          <h3 className="text-sm font-medium">{t("cm.ai")}</h3>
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
              <form action={draftStepWithAi.bind(null, id)} className="flex flex-col gap-3">
                <Field label={t("cm.brief")}>
                  <textarea
                    name="brief"
                    required
                    minLength={10}
                    maxLength={2000}
                    rows={3}
                    placeholder={t("cm.briefHint")}
                    className="w-full rounded-md border border-slate-300 bg-white p-3 text-sm focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-100"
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
              </form>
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
              <form action={applyAiDraftAsStep.bind(null, id, d.id)} className="flex flex-col gap-3">
                <EmailFields subject={d.subject} body={d.body} />
                <Button type="submit" disabled={locked}>
                  {t("cm.addAsStep")}
                </Button>
              </form>
              <Preview subject={d.subject ?? ""} body={d.body} data={sampleData} to={sample?.email ?? t("cm.sampleContact")} />
            </div>
          ))}
        </div>
      </Card>
      <Card>
        <h2 id="campaign-senders" tabIndex={-1} className="mb-3 scroll-mt-4 font-medium">{t("cm.senders")}</h2>
        <form action={saveSenders.bind(null, id)} className="flex flex-col gap-2 text-sm">
          {(mailboxes ?? []).map((m) => (
            <label key={m.id} className="flex items-center gap-2">
              <input type="checkbox" name="mailbox" value={m.id} defaultChecked={chosen.has(m.id)} />
              {m.from_name ? `${m.from_name} ` : ""}
              <span className="text-slate-500">{m.email}</span>
              {m.status !== "active" && <span className="text-xs text-amber-700">({tLabel(t, "st", m.status)})</span>}
            </label>
          ))}
          {(mailboxes ?? []).length === 0 && (
            <p className="text-slate-500">
              {t("cm.noSenders")} <Link href="/app/mailboxes" className="text-sky-700">{t("cm.addOne")}</Link>.
            </p>
          )}
          <Button type="submit" variant="secondary" className="self-start">
            {t("cm.saveSenders")}
          </Button>
        </form>
      </Card>
      <Card>
        <h2 id="campaign-contacts" tabIndex={-1} className="mb-3 scroll-mt-4 font-medium">{t("nav.contacts")}</h2>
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
      </Card>
      <RulesCard campaignId={id} rules={ruleRows ?? []} targets={ruleTargets} moveCounts={moveCounts} aiOn={aiSettings?.enabled === true} />
      <Card>
        <h2 id="campaign-settings" tabIndex={-1} className="mb-3 scroll-mt-4 font-medium">{t("cm.settings")}</h2>
        <form action={updateCampaign.bind(null, id)} className="flex flex-col gap-3">
          <CampaignFields values={campaign} />
          <Button type="submit" variant="secondary" className="self-start">
            {t("cm.saveSettings")}
          </Button>
        </form>
      </Card>
    </div>
  );
}
