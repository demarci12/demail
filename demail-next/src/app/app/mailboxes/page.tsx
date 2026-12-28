import { CampaignSenderSummary, senderLabel } from "./campaign-senders";
import { LocalTime } from "@/components/ui/local-time";
import Link from "next/link";
import { Suspense } from "react";
import { getOrgContext } from "@/lib/org";
import { oauthProviders } from "@/lib/env";
import { ChevronDown, Flame, Inbox, Pause, Play, Plus, RefreshCw, Trash2, Upload } from "lucide-react";
import { Alert, SectionLabel } from "@/components/ui/card";
import { Button, buttonClass } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { rampLimit } from "@/lib/send/ramp";
import { readColdCeilings } from "@/lib/send/cold-feedback";
import { dailyTarget, type Band } from "@/lib/warmup/plan";
import { readPlacementSignals } from "@/lib/warmup/placement-signals";
import { readActiveCampaignMailboxes } from "@/lib/warmup/campaign-mailboxes";
import { canWarm, readWarmupStats, warmupReason, warmupSetup, type WarmupReason } from "@/lib/warmup/status";
import { MAX_FILTER_TAG_LENGTH } from "@/lib/warmup/tag";
import { addMailbox, deleteMailbox, revokeConnectLink, setMailboxStatus, setSendingLimits, setWarmup, setWarmupFilterTag, setWarmupLanguage, setWarmupWindow, warmAllMailboxes } from "./actions";
import { AdvisorFlag, AdvisorNotes } from "../advisor-card";
import { ConnectLinkForm } from "./connect-link-form";
import { ConfirmRemove } from "@/components/ui/confirm-remove";
import { getT } from "@/lib/i18n/server";
import { tLabel, type MessageKey } from "@/lib/i18n";
import { describeReplyTransport } from "@/lib/mail/reply-transport";
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
const BAND_STYLE: Record<string, string> = {
  healthy: "bg-emerald-100 text-emerald-800",
  watch: "bg-amber-100 text-amber-800",
  throttled: "bg-orange-100 text-orange-800",
  paused: "bg-red-100 text-red-800",
};
const REASON_KEY: Record<WarmupReason, MessageKey> = {
  no_imap: "mb.whyNoImap",
  off: "mb.whyOff",
  off_alone: "mb.whyOffAlone",
  inactive: "mb.whyInactive",
  health: "mb.whyHealth",
  alone: "mb.whyAlone",
  outside_hours: "mb.whyOutsideHours",
  running: "mb.whyRunning",
};
// Reasons that need the owner to do something.
const NEEDS_ACTION: WarmupReason[] = ["no_imap", "off_alone", "inactive", "health", "alone"];
export default async function MailboxesPage({ searchParams }: { searchParams: Promise<{ error?: string; message?: string }> }) {
  const { error, message } = await searchParams;
  const t = await getT();
  const providers = oauthProviders();
  const { supabase, org, canManage } = await getOrgContext();
  const [accounts, servers] = await Promise.all([
    supabase.from("mailboxes").select("*", { count: "exact" }).eq("organization_id", org.id).order("email"),
    supabase.from("mailbox_servers").select("mailbox_id, smtp_host, imap_host", { count: "exact" }).eq("organization_id", org.id),
  ]);
  const mailboxes = accounts.data, mailServers = servers.data;
  const serversById = new Map((mailServers ?? []).map((server) => [server.mailbox_id, server]));
  const warmable = (mailboxes ?? []).filter((m) => canWarm(m.provider, !!serversById.get(m.id)?.imap_host));
  const now = new Date();
  const warmupIds = warmable.filter((m) => m.warmup_enabled).map((m) => m.id);
  const [healthRead, stats, signals, campaignMailboxes, coldCeilings] = await Promise.all([
    supabase.from("mailbox_health").select("mailbox_id, band, band_changed_at", { count: "exact" }).eq("organization_id", org.id),
    readWarmupStats(supabase, org.id, warmable, now),
    readPlacementSignals(supabase, org.id, warmupIds, now),
    readActiveCampaignMailboxes(supabase, org.id, warmupIds),
    readColdCeilings(supabase, org.id, warmable, now),
  ]);
  const health = healthRead.data;
  const complete = [accounts, servers, healthRead].every(r => !r.error && r.data && r.count === r.data.length);
  const healthById = new Map((health ?? []).map((h) => [h.mailbox_id, h]));
  const bandOf = (id: string) => (healthById.get(id)?.band ?? "healthy") as Band;
  const warmableIds = new Set(warmable.map((m) => m.id));
  const showLinks = canManage && (providers.google || providers.microsoft);
  const { data: links } = showLinks
    ? await supabase
        .from("mailbox_connect_links")
        .select("id, label, uses, max_uses, expires_at")
        .eq("organization_id", org.id)
        .gt("expires_at", now.toISOString())
        .order("created_at", { ascending: false })
    : { data: null };
  const openLinks = (links ?? []).filter((l) => l.uses < l.max_uses);
  const list = mailboxes ?? [];
  const labels = new Map<string, ReturnType<typeof senderLabel>>(list.map(m => [m.id, senderLabel(m, serversById.get(m.id), healthById.get(m.id))]));
  const setup = warmupSetup(warmable);
  const sendOnly = list.some((m) => m.status === "active" && !warmableIds.has(m.id));
  const hint = setup.off.length > 0 ? "warmAll" : setup.ready.length === 1 ? "warmOne" : setup.ready.length === 0 && sendOnly ? "warmNone" : null;
  const strip = "border-b border-slate-200 px-4 sm:px-6 lg:px-8";
  const statusDot = (s: string) => (s === "active" ? "bg-emerald-500" : s === "disconnected" ? "bg-amber-500" : "bg-slate-300");
  return (
    <div className="-mx-4 -my-6 flex flex-col pb-10 sm:-mx-6 lg:-mx-8">
      <div className={`flex min-h-12 flex-wrap items-center gap-3 py-2 ${strip}`}>
        <h1 className="text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">{t("nav.mailboxes")}</h1>
        <span aria-hidden="true" className="h-4 w-px bg-slate-200" />
        <span className="text-[13px] text-slate-700 tabular-nums">{list.length === 1 ? t("mb.countOne") : t("mb.count", { n: list.length })}</span>
        {canManage && (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {providers.google && (
              <Link href="/app/mailboxes/connect/google" prefetch={false} className={buttonClass("secondary")}>
                <Plus aria-hidden="true" className="size-3.5" />
                {t("mb.connectGoogle")}
              </Link>
            )}
            {providers.microsoft && (
              <Link href="/app/mailboxes/connect/microsoft" prefetch={false} className={buttonClass("secondary")}>
                <Plus aria-hidden="true" className="size-3.5" />
                {t("mb.connectMicrosoft")}
              </Link>
            )}
            <Link href="/app/mailboxes/plan" className={buttonClass("secondary")}>
              {t("plan.title")}
            </Link>
            <Link href="/app/mailboxes/import" prefetch={false} className={buttonClass("secondary")}>
              <Upload aria-hidden="true" className="size-3.5" />
              {t("mi.open")}
            </Link>
            <Link href="/app/mailboxes/connect/smtp" prefetch={false} className={buttonClass("primary")}>
              <Plus aria-hidden="true" className="size-4" />
              {t("mb.connectSmtp")}
            </Link>
          </div>
        )}
      </div>
      <p className={`py-3 text-[12px] leading-relaxed text-slate-500 ${strip}`}>{t(providers.google || providers.microsoft ? "mb.intro" : "mb.introNoOauth")}</p>
      <CampaignSenderSummary t={t} canManage={canManage} labels={complete ? [...labels.values()] : null} />
      {(error || message) && (
        <div className="flex flex-col gap-2 px-4 pt-3 sm:px-6 lg:px-8">
          {error && <Alert>{error}</Alert>}
          {message && <Alert tone="info">{message}</Alert>}
        </div>
      )}

      {canManage && hint && (
        <div id="warmup" className={`flex scroll-mt-20 flex-wrap items-center gap-3 bg-amber-50 py-3 ${strip}`}>
          <Flame aria-hidden="true" className="size-4 shrink-0 text-amber-600" />
          <div className="min-w-0 flex-1 basis-72">
            <p className="text-[13px] font-medium text-slate-900">{t(`mb.${hint}Title`)}</p>
            <p className="text-[12px] text-slate-600">{t(hint === "warmNone" && !(providers.google || providers.microsoft) ? "mb.warmNoneTextNoOauth" : `mb.${hint}Text`)}</p>
          </div>
          {hint === "warmAll" && (
            <form action={warmAllMailboxes}><Button type="submit">{t("mb.warmAll", { n: setup.off.length })}</Button></form>
          )}
        </div>
      )}

      <div className="hidden grid-cols-[minmax(0,1fr)_7rem_8rem_9rem_6rem_2rem] gap-3 border-b border-slate-200 bg-slate-50/60 px-4 py-2 text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase sm:px-6 lg:grid lg:px-8">
        <span>{t("mb.sender")}</span>
        <span>{t("ub.status")}</span>
        <span>{t("mb.warmup")}</span>
        <span>{t("mb.replyStatus")}</span>
        <span className="text-right">{t("mb.dailyLimit")}</span>
        <span />
      </div>
      {list.map((m) => {
        const h = healthById.get(m.id);
        const label = complete && labels.get(m.id);
        const band = (h?.band ?? "healthy") as Band;
        const canWarmUp = warmableIds.has(m.id);
        const reason = warmupReason(m, warmable, bandOf, now);
        const { sentToday, checked, inbox } = stats.get(m.id) ?? { sentToday: 0, checked: 0, inbox: 0 };
        const target = dailyTarget(m.warmup_started_at, now, m.timezone, band, h?.band_changed_at, signals.get(m.id), campaignMailboxes.has(m.id));
        const { transport, resendSetupIssue } = describeReplyTransport({ ...m, mailbox_servers: serversById.get(m.id) ?? null });
        const replies = transport === "none"
          ? t(resendSetupIssue === "mailbox_address_mismatch" ? "mb.resendInboundMismatch" : resendSetupIssue ? "mb.resendInboundNeeded" : "mb.sendOnly")
          : transport === "resend_webhook" ? t("mb.resendReplyTest")
          : m.last_synced_at ? <LocalTime iso={new Date(m.last_synced_at).toISOString()} /> : t("mb.replySyncPending");
        const initial = (m.from_name || m.email).trim().charAt(0).toUpperCase();
        return (
          <details key={m.id} id={`mailbox-${m.id}`} className="group border-b border-slate-100 open:bg-slate-50/40">
            <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-2.5 hover:bg-slate-50 sm:px-6 lg:grid-cols-[minmax(0,1fr)_7rem_8rem_9rem_6rem_2rem] lg:px-8 [&::-webkit-details-marker]:hidden">
              <span className="flex min-w-0 items-center gap-2.5">
                <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full bg-sky-50 text-[11px] font-semibold text-sky-700">{initial}</span>
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-medium text-slate-900">{m.from_name || m.email}</span>
                  <span className="flex items-center gap-1.5 truncate text-[12px] text-slate-500">
                    {m.from_name && <span className="truncate">{m.email}</span>}
                    <span className="rounded border border-slate-200 bg-white px-1 font-mono text-[10px] text-slate-500 uppercase">{m.provider}</span>
                    <Suspense fallback={null}><AdvisorFlag kind="mailbox" id={m.id} /></Suspense>
                  </span>
                  {label && <span className={label === "mb.candidate" ? "block text-xs text-slate-500" : "block text-xs text-amber-800"}>{t(label)}</span>}
                </span>
              </span>
              <span className="hidden items-center gap-1.5 text-[12px] text-slate-700 lg:flex">
                <span aria-hidden="true" className={`size-1.5 rounded-full ${statusDot(m.status)}`} />
                {tLabel(t, "st", m.status)}
              </span>
              <span className="hidden flex-col text-[12px] lg:flex">
                {canWarmUp ? (
                  <>
                    <span className={`w-fit rounded-full px-1.5 py-px text-[11px] font-medium ${BAND_STYLE[band]}`}>{tLabel(t, "hb", band)}</span>
                    {m.warmup_enabled && (reason === "alone" || reason === "inactive" || reason === "health"
                      ? <span className="text-amber-700">{t("mb.warmupStopped")}</span>
                      : <span className="text-slate-500 tabular-nums">{t("mb.todayShort", { sent: sentToday, target })}</span>)}
                    {!m.warmup_enabled && <span className="text-slate-500">{t("mb.warmupOff")}</span>}
                  </>
                ) : <span className="text-slate-500">{t(reason === "no_imap" ? "mb.needsImap" : "mb.na")}</span>}
              </span>
              <span className="hidden truncate text-[12px] text-slate-500 lg:block" title={typeof replies === "string" ? replies : undefined}>{replies}</span>
              <span className="hidden text-right text-[13px] text-slate-900 tabular-nums lg:block">{m.daily_limit}</span>
              <span className="flex items-center justify-end gap-2">
                <span aria-hidden="true" className={`size-1.5 rounded-full lg:hidden ${statusDot(m.status)}`} />
                <ChevronDown aria-hidden="true" className="size-4 text-slate-400 transition-transform group-open:rotate-180" />
                <span className="sr-only">{t("mb.manage")}</span>
              </span>
            </summary>
            <div className="grid gap-5 border-t border-slate-100 px-4 py-4 text-[12px] text-slate-600 sm:px-6 lg:grid-cols-2 lg:px-8">
              <Suspense fallback={null}><AdvisorNotes kind="mailbox" id={m.id} /></Suspense>
              <div className="flex flex-col gap-3">
                <SectionLabel>{t("cm.settings")}</SectionLabel>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1 lg:hidden">
                  <dt className="text-slate-500">{t("ub.status")}</dt><dd>{tLabel(t, "st", m.status)}</dd>
                  <dt className="text-slate-500">{t("mb.replyStatus")}</dt><dd className="break-words">{replies}</dd>
                  <dt className="text-slate-500">{t("mb.dailyLimit")}</dt><dd className="tabular-nums">{m.daily_limit}</dd>
                </dl>
                <p>{t("mb.minGap")}: <span className="text-slate-900 tabular-nums">{m.min_gap_seconds}</span></p>
                {m.last_error && <p className="text-red-600">{m.last_error}</p>}
                <SectionLabel className="mt-2">{t("mb.coldRamp")}</SectionLabel>
                <p>{m.ramp_enabled ? t("mb.rampOn", { now: rampLimit({ enabled: true, start: m.ramp_start, step: m.ramp_step, startedAt: m.ramp_started_at }, coldCeilings.get(m.id) ?? m.daily_limit, now), max: m.daily_limit }) : t("mb.rampOff")}</p>
                {coldCeilings.has(m.id) && <p>{t("mb.coldCeiling", { cap: coldCeilings.get(m.id)! })}</p>}
                {m.send_window_enabled && <p>{t("mb.windowOn", { start: m.send_start.slice(0, 5), end: m.send_end.slice(0, 5), tz: m.timezone })}</p>}
                {m.daily_limit > 100 && <p className="text-amber-700">{t("mb.capWarn")}</p>}
                {canManage && (
                  <form action={setSendingLimits.bind(null, m.id)} className="flex flex-col gap-3 rounded-md border border-slate-200 bg-white p-3">
                    <SectionLabel>{t("mb.limits")}</SectionLabel>
                    <p className="text-slate-500">{t("mb.limitsIntro")}</p>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="flex flex-col gap-1">
                        <Field label={t("mb.dailyLimit")}>
                          <Input name="daily_limit" type="number" min={1} max={5000} defaultValue={m.daily_limit} required />
                        </Field>
                        <p className="text-slate-500">{t("mb.capHint")}</p>
                      </div>
                      <div className="flex flex-col gap-1">
                        <Field label={t("mb.minGapLabel")}>
                          <Input name="min_gap_seconds" type="number" min={0} max={86400} defaultValue={m.min_gap_seconds} required />
                        </Field>
                        <p className="text-slate-500">{t("mb.gapHint")}</p>
                      </div>
                    </div>
                    <div className="flex flex-col gap-1">
                      <label className="flex items-center gap-2 text-[13px] text-slate-700">
                        <input type="checkbox" name="ramp_enabled" defaultChecked={m.ramp_enabled} className="wb-check" />
                        {t("mb.rampLabel")}
                      </label>
                      <p className="text-slate-500">{t("mb.rampHint")}</p>
                      <div className="flex flex-wrap gap-2">
                        <Field label={t("mb.rampStart")}>
                          <Input name="ramp_start" type="number" min={1} max={5000} defaultValue={m.ramp_start} required className="w-28" />
                        </Field>
                        <Field label={t("mb.rampStep")}>
                          <Input name="ramp_step" type="number" min={0} max={5000} defaultValue={m.ramp_step} required className="w-28" />
                        </Field>
                      </div>
                    </div>
                    <div className="flex flex-col gap-1">
                      <label className="flex items-center gap-2 text-[13px] text-slate-700">
                        <input type="checkbox" name="send_window_enabled" defaultChecked={m.send_window_enabled} className="wb-check" />
                        {t("mb.window")}
                      </label>
                      <p className="text-slate-500">{t("mb.windowHint", { tz: m.timezone })}</p>
                      <div className="flex flex-wrap gap-3 text-[13px] text-slate-700">
                        {WEEKDAYS.map((d, i) => (
                          <label key={d} className="flex items-center gap-1">
                            <input type="checkbox" name="send_days" value={i} defaultChecked={(m.send_days & (1 << i)) !== 0} className="wb-check" />
                            {t(`day.${d}` as MessageKey)}
                          </label>
                        ))}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Field label={t("mb.windowStart")}><Input name="send_start" type="time" defaultValue={m.send_start.slice(0, 5)} required className="w-28" /></Field>
                        <Field label={t("mb.windowEnd")}><Input name="send_end" type="time" defaultValue={m.send_end.slice(0, 5)} required className="w-28" /></Field>
                      </div>
                    </div>
                    <div><Button type="submit" variant="secondary">{t("mb.saveLimits")}</Button></div>
                  </form>
                )}
                {canManage && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {m.provider !== "resend" && m.status === "disconnected" ? (
                      <Link href={`/app/mailboxes/connect/${m.provider}`} prefetch={false} className={buttonClass("secondary")}>
                        <RefreshCw aria-hidden="true" className="size-3.5" />
                        {t("mb.reconnect")}
                      </Link>
                    ) : (
                      <form action={setMailboxStatus.bind(null, m.id, m.status === "active" ? "paused" : "active")}>
                        <Button type="submit" variant="secondary">
                          {m.status === "active" ? <Pause aria-hidden="true" className="size-3.5" /> : <Play aria-hidden="true" className="size-3.5" />}
                          {m.status === "active" ? t("cm.pause") : t("mb.activate")}
                        </Button>
                      </form>
                    )}
                    <ConfirmRemove action={deleteMailbox.bind(null, m.id)} label={<><Trash2 aria-hidden="true" className="size-3.5" />{t("fm.remove")}</>}
                      warning={t("mb.removeSure", { email: m.email })} confirm={t("mb.removeYes")} />
                  </div>
                )}
              </div>
              {!canWarmUp && reason && (
                <div className="flex flex-col gap-3">
                  <SectionLabel>{t("mb.warmup")}</SectionLabel>
                  <Alert tone="info">{t(REASON_KEY[reason])}</Alert>
                  {canManage && reason === "no_imap" && (
                    <Link href={`/app/mailboxes/inbox/${m.id}`} prefetch={false} className={buttonClass("primary", "w-fit")}>
                      <Inbox aria-hidden="true" className="size-3.5" />
                      {t("ib.title")}
                    </Link>
                  )}
                </div>
              )}
              {canWarmUp && (
                <div className="flex flex-col gap-3">
                  <SectionLabel>{t("mb.warmup")}</SectionLabel>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full px-2 py-0.5 font-medium ${BAND_STYLE[band]}`}>{tLabel(t, "hb", band)}</span>
                    <span>{m.warmup_enabled ? t("mb.warmupOn") : t("mb.warmupOff")}</span>
                  </div>
                  {reason && (NEEDS_ACTION.includes(reason) ? <Alert tone="info">{t(REASON_KEY[reason])}</Alert> : <p>{t(REASON_KEY[reason])}</p>)}
                  {m.warmup_enabled && (
                    <dl className="grid w-fit grid-cols-[auto_auto] gap-x-4 gap-y-1">
                      <dt className="text-slate-500">{t("mb.sentToday")}</dt>
                      <dd className="text-slate-900 tabular-nums">{t("mb.todayShort", { sent: sentToday, target })}</dd>
                      <dt className="text-slate-500">{t("mb.inbox7d")}</dt>
                      <dd className="text-slate-900 tabular-nums">{checked === 0 ? t("mb.inboxNone") : t("mb.inboxShare", { percent: Math.round((inbox / checked) * 100), inbox, checked })}</dd>
                    </dl>
                  )}
                  {canManage && (
                    <div className="flex flex-wrap gap-2">
                      <form action={setWarmup.bind(null, m.id, !m.warmup_enabled)}>
                        <Button type="submit" variant={m.warmup_enabled ? "secondary" : "primary"}>{m.warmup_enabled ? t("mb.turnOff") : t("mb.turnOn")}</Button>
                      </form>
                      <form action={setWarmupFilterTag.bind(null, m.id, !m.warmup_filter_tag_enabled)}>
                        <Button type="submit" variant="secondary">{m.warmup_filter_tag_enabled ? t("mb.tagOn") : t("mb.tagOff")}</Button>
                      </form>
                    </div>
                  )}
                  {canManage && (
                    <form action={setWarmupLanguage.bind(null, m.id)} className="flex flex-wrap items-end gap-2">
                      <Field label={t("mb.warmupLanguage")}>
                        <Select name="warmup_language" defaultValue={m.warmup_language ?? "en"} className="w-40">
                          <option value="en">{t("mb.langEn")}</option>
                          <option value="hu">{t("mb.langHu")}</option>
                        </Select>
                      </Field>
                      <Button type="submit" variant="secondary">{t("mb.saveLanguage")}</Button>
                    </form>
                  )}
                  <p className="text-slate-500">{t("mb.languageHint")}</p>
                  {canManage && (
                    <form action={setWarmupWindow.bind(null, m.id)} className="flex flex-wrap items-end gap-2">
                      <Field label={t("mb.dayStart")}><Input name="warmup_start" type="time" defaultValue={m.warmup_start.slice(0, 5)} required className="w-28" /></Field>
                      <Field label={t("mb.dayEnd")}><Input name="warmup_end" type="time" defaultValue={m.warmup_end.slice(0, 5)} required className="w-28" /></Field>
                      <Field label={t("mb.timezone")}><Input name="timezone" defaultValue={m.timezone} maxLength={64} required className="w-40" /></Field>
                      <Button type="submit" variant="secondary">{t("mb.saveDay")}</Button>
                    </form>
                  )}
                  {canManage && (
                    <form action={setWarmupFilterTag.bind(null, m.id, true)} className="flex flex-wrap items-end gap-2">
                      <Field label={t("mb.customTag")}><Input name="warmup_filter_tag" defaultValue={m.warmup_filter_tag ?? ""} minLength={6} maxLength={MAX_FILTER_TAG_LENGTH} required className="w-56" /></Field>
                      <Button type="submit" variant="secondary">{t("mb.saveTag")}</Button>
                    </form>
                  )}
                  {m.warmup_filter_tag_enabled && m.warmup_filter_tag && (
                    <p>{t("mb.tagPre")} <code className="rounded bg-slate-100 px-1">{m.warmup_filter_tag}</code>{t("mb.tagPost")}</p>
                  )}
                  <p className="text-slate-500">{t("mb.warmupHint")}</p>
                </div>
              )}
            </div>
          </details>
        );
      })}
      {list.length === 0 && (
        <div className="px-4 py-12 text-center sm:px-6 lg:px-8">
          <Inbox aria-hidden="true" className="mx-auto mb-2 size-6 text-slate-300" />
          <p className="text-[13px] font-medium text-slate-900">{t("mb.none")}</p>
          <p className="mx-auto mt-1 max-w-md text-[12px] text-slate-500">{t("mb.noneText")}</p>
        </div>
      )}

      {showLinks && (
        <section className={`flex flex-col gap-3 py-5 ${strip}`}>
          <SectionLabel>{t("mb.links")}</SectionLabel>
          <p className="max-w-3xl text-[12px] text-slate-500">{t("mb.linksHint")}</p>
          <ConnectLinkForm />
          {openLinks.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full max-w-3xl text-[13px]">
                <thead className="border-b border-slate-200 text-left text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">
                  <tr>
                    <th className="py-2 font-medium">{t("contacts.label")}</th>
                    <th className="py-2 font-medium">{t("mb.used")}</th>
                    <th className="py-2 font-medium">{t("mb.expires")}</th>
                    <th className="py-2" />
                  </tr>
                </thead>
                <tbody>
                  {openLinks.map((l) => (
                    <tr key={l.id} className="border-b border-slate-100 last:border-0">
                      <td className="py-2">{l.label || <span className="text-slate-500">{t("fm.noLabel")}</span>}</td>
                      <td className="py-2 tabular-nums">{t("mb.usesOf", { uses: l.uses, max: l.max_uses })}</td>
                      <td className="py-2 text-slate-500"><LocalTime iso={new Date(l.expires_at).toISOString()} style="day" /></td>
                      <td className="py-2 text-right">
                        <form action={revokeConnectLink.bind(null, l.id)}>
                          <Button type="submit" variant="ghost" className="text-red-600 hover:text-red-700">{t("mb.revoke")}</Button>
                        </form>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
      <section className={`py-5 ${strip}`}>
        <details className="max-w-2xl text-[13px] text-slate-600">
          <summary className="cursor-pointer font-medium text-slate-900">{t("mb.ownDomain")}</summary>
          <ol className="mt-3 list-decimal space-y-2 pl-5">
            {(["mb.own1", providers.microsoft ? "mb.own2Ms" : "mb.own2", "mb.own3", "mb.own4"] as const).map((key) => <li key={key}>{t(key)}</li>)}
          </ol>
          <p className="mt-3">{t("mb.ownCold")}</p>
        </details>
      </section>
      {canManage && (
        <section className={`flex flex-col gap-3 py-5 ${strip}`}>
          <SectionLabel>{t("mb.addResend")}</SectionLabel>
          <form action={addMailbox} className="grid max-w-3xl grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field label={t("contacts.col.email")}><Input name="email" type="email" required /></Field>
            <Field label={t("sg.name")}><Input name="from_name" maxLength={200} /></Field>
            <input type="hidden" name="status" value="active" />
            <details className="sm:col-span-2 lg:col-span-3">
              <summary className="cursor-pointer text-[13px] text-slate-600">{t("mb.paceMore")}</summary>
              <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label={t("mb.dailyLimit")}><Input name="daily_limit" type="number" min={1} max={5000} defaultValue={50} required /></Field>
                <Field label={t("mb.minGapLabel")}><Input name="min_gap_seconds" type="number" min={0} max={86400} defaultValue={600} required /></Field>
              </div>
            </details>
            <div className="flex items-end"><Button type="submit"><Plus aria-hidden="true" className="size-4" />{t("mb.addSender")}</Button></div>
          </form>
        </section>
      )}
    </div>
  );
}
