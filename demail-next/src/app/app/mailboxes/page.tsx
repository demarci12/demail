import { Fragment } from "react";
import Link from "next/link";
import { getOrgContext } from "@/lib/org";
import { oauthProviders } from "@/lib/env";
import { Alert, Card, EmptyState, PageHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { localDayStart } from "@/lib/send/schedule";
import { rampLimit } from "@/lib/send/ramp";
import { readColdCeilings } from "@/lib/send/cold-feedback";
import { dailyTarget, type Band } from "@/lib/warmup/plan";
import { readPlacementSignals } from "@/lib/warmup/placement-signals";
import { readActiveCampaignMailboxes } from "@/lib/warmup/campaign-mailboxes";
import { MAX_FILTER_TAG_LENGTH } from "@/lib/warmup/tag";
import { addMailbox, deleteMailbox, revokeConnectLink, setMailboxStatus, setRamp, setWarmup, setWarmupFilterTag, setWarmupWindow } from "./actions";
import { ConnectLinkForm } from "./connect-link-form";
import { getT } from "@/lib/i18n/server";
import { tLabel } from "@/lib/i18n";
import { describeReplyTransport } from "@/lib/mail/reply-transport";
const BAND_STYLE: Record<string, string> = {
  healthy: "bg-emerald-100 text-emerald-800",
  watch: "bg-amber-100 text-amber-800",
  throttled: "bg-orange-100 text-orange-800",
  paused: "bg-red-100 text-red-800",
};
export default async function MailboxesPage({ searchParams }: { searchParams: Promise<{ error?: string; message?: string }> }) {
  const { error, message } = await searchParams;
  const t = await getT();
  const providers = oauthProviders();
  const { supabase, org, canManage } = await getOrgContext();
  const [{ data: mailboxes }, { data: mailServers }] = await Promise.all([
    supabase.from("mailboxes").select("*").eq("organization_id", org.id).order("email"),
    supabase.from("mailbox_servers").select("mailbox_id, smtp_host, imap_host").eq("organization_id", org.id),
  ]);
  const serversById = new Map((mailServers ?? []).map((server) => [server.mailbox_id, server]));
  const warmable = (mailboxes ?? []).filter((m) => m.provider === "google" || m.provider === "microsoft");
  const now = new Date();
  const warmupIds = warmable.filter((m) => m.warmup_enabled).map((m) => m.id);
  const [{ data: health }, { data: recent }, signals, campaignMailboxes, coldCeilings] = await Promise.all([
    supabase.from("mailbox_health").select("mailbox_id, band, band_changed_at").eq("organization_id", org.id),
    warmable.length === 0
      ? Promise.resolve({ data: [] as { sender_mailbox_id: string; sent_at: string }[] })
      : supabase
          .from("warmup_messages")
          .select("sender_mailbox_id, sent_at")
          .eq("organization_id", org.id)
          .gte("sent_at", new Date(now.getTime() - 36 * 3_600_000).toISOString())
          .limit(2000),
    readPlacementSignals(supabase, org.id, warmupIds, now),
    readActiveCampaignMailboxes(supabase, org.id, warmupIds),
    readColdCeilings(supabase, org.id, warmable, now),
  ]);
  const healthById = new Map((health ?? []).map((h) => [h.mailbox_id, h]));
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
  return (
    <div className="flex max-w-6xl flex-col gap-4">
      <PageHeader title={t("nav.mailboxes")} />
      <p className="text-sm text-slate-600">
        {t("mb.intro")}
      </p>
      {error && <Alert>{error}</Alert>}
      {message && <p className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-800">{message}</p>}
      {canManage && (
        <div className="flex flex-wrap gap-2">
          {providers.google && (
            <Link href="/app/mailboxes/connect/google" prefetch={false} className="rounded-md bg-slate-900 px-3 py-2 text-sm text-white">
              {t("mb.connectGoogle")}
            </Link>
          )}
          {providers.microsoft && (
            <Link href="/app/mailboxes/connect/microsoft" prefetch={false} className="rounded-md bg-slate-900 px-3 py-2 text-sm text-white">
              {t("mb.connectMicrosoft")}
            </Link>
          )}
          <Link href="/app/mailboxes/connect/smtp" prefetch={false} className="rounded-md bg-slate-900 px-3 py-2 text-sm text-white">
            {t("mb.connectSmtp")}
          </Link>
        </div>
      )}
      <Card className="overflow-x-auto p-0">
        <table role="table" className="block w-full text-sm lg:table">
          <thead className="sr-only border-b border-slate-200 bg-slate-50 text-left text-xs text-slate-600 lg:not-sr-only lg:table-header-group">
            <tr role="row">
              <th className="p-3">{t("mb.sender")}</th>
              <th className="p-3">{t("mb.provider")}</th>
              <th className="p-3">{t("ub.status")}</th>
              <th className="p-3">{t("mb.replyStatus")}</th>
              <th className="p-3">{t("mb.dailyLimit")}</th>
              <th className="p-3">{t("mb.minGap")}</th>
              <th className="p-3" />
            </tr>
          </thead>
          <tbody role="rowgroup" className="block lg:table-row-group">
            {(mailboxes ?? []).map((m) => {
              const h = healthById.get(m.id);
              const band = (h?.band ?? "healthy") as Band;
              const { transport, resendSetupIssue } = describeReplyTransport({ ...m, mailbox_servers: serversById.get(m.id) ?? null });
              const dayStart = localDayStart(now, m.timezone).getTime();
              const sentToday = (recent ?? []).filter((x) => x.sender_mailbox_id === m.id && new Date(x.sent_at).getTime() >= dayStart).length;
              return (
              <Fragment key={m.id}>
              <tr role="row" className={`grid grid-cols-2 gap-x-3 px-3 py-2 lg:table-row lg:p-0 ${m.provider === "resend" ? "border-b border-slate-100 last:border-0" : "border-slate-100"}`}>
                <td role="cell" className="col-span-2 break-all py-1 font-medium lg:p-3">
                  {m.from_name ? `${m.from_name} ` : ""}
                  <span className="text-slate-500">{m.email}</span>
                </td>
                <td role="cell" className="py-1 lg:p-3">{m.provider}</td>
                <td role="cell" className="py-1 lg:p-3">
                  <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${m.status === "active" ? "bg-emerald-100 text-emerald-900" : m.status === "disconnected" ? "bg-amber-100 text-amber-900" : "bg-slate-100 text-slate-700"}`}>{tLabel(t, "st", m.status)}</span>
                  {m.last_error && <div className="text-xs text-red-600">{m.last_error}</div>}
                </td>
                <td role="cell" className="col-span-2 py-1 text-slate-600 lg:p-3">
                  <span className="mr-2 font-medium lg:hidden">{t("mb.replyStatus")}</span>
                  {transport === "none"
                    ? t(resendSetupIssue === "mailbox_address_mismatch" ? "mb.resendInboundMismatch"
                      : resendSetupIssue ? "mb.resendInboundNeeded" : "mb.sendOnly")
                    : transport === "resend_webhook"
                      ? t("mb.resendReplyTest")
                      : m.last_synced_at
                        ? new Date(m.last_synced_at).toLocaleString()
                        : t("mb.replySyncPending")}
                </td>
                <td role="cell" className="py-1 lg:p-3"><span className="mr-2 text-slate-600 lg:hidden">{t("mb.dailyLimit")}</span>{m.daily_limit}</td>
                <td role="cell" className="py-1 lg:p-3"><span className="mr-2 text-slate-600 lg:hidden">{t("mb.minGap")}</span>{m.min_gap_seconds}</td>
                <td role="cell" className="col-span-2 py-1 lg:p-3">
                  {canManage && (
                    <div className="flex flex-wrap gap-2 lg:justify-end">
                      {m.provider !== "resend" && m.status === "disconnected" ? (
                        <Link href={`/app/mailboxes/connect/${m.provider}`} prefetch={false} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm">
                          {t("mb.reconnect")}
                        </Link>
                      ) : (
                        <form action={setMailboxStatus.bind(null, m.id, m.status === "active" ? "paused" : "active")}>
                          <Button type="submit" variant="secondary">
                            {m.status === "active" ? t("cm.pause") : t("mb.activate")}
                          </Button>
                        </form>
                      )}
                      <form action={deleteMailbox.bind(null, m.id)}>
                        <Button type="submit" variant="danger">
                          {t("fm.remove")}
                        </Button>
                      </form>
                    </div>
                  )}
                </td>
              </tr>
              {(m.provider === "google" || m.provider === "microsoft") && (
                <tr role="row" className="block border-b border-slate-100 last:border-0 lg:table-row">
                  <td role="cell" colSpan={7} className="block space-y-2 px-3 pb-3 text-xs text-slate-600 lg:table-cell">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className={`rounded-full px-2 py-0.5 font-medium ${BAND_STYLE[band]}`}>{tLabel(t, "hb", band)}</span>
                      <span>{m.warmup_enabled ? t("mb.warmupOn") : t("mb.warmupOff")}</span>
                      {m.warmup_enabled && (
                        <span>{t("mb.today", { sent: sentToday, target: dailyTarget(m.warmup_started_at, now, m.timezone, band, h?.band_changed_at, signals.get(m.id), campaignMailboxes.has(m.id)) })}</span>
                      )}
                      {canManage && (
                        <>
                          <form action={setWarmup.bind(null, m.id, !m.warmup_enabled)}>
                            <Button type="submit" variant="secondary">
                              {m.warmup_enabled ? t("mb.turnOff") : t("mb.turnOn")}
                            </Button>
                          </form>
                          <form action={setWarmupFilterTag.bind(null, m.id, !m.warmup_filter_tag_enabled)}>
                            <Button type="submit" variant="secondary">
                              {m.warmup_filter_tag_enabled ? t("mb.tagOn") : t("mb.tagOff")}
                            </Button>
                          </form>
                        </>
                      )}
                    </div>
                    {canManage && (
                      <form action={setWarmupWindow.bind(null, m.id)} className="flex flex-wrap items-end gap-2">
                        <Field label={t("mb.dayStart")}>
                          <Input name="warmup_start" type="time" defaultValue={m.warmup_start.slice(0, 5)} required />
                        </Field>
                        <Field label={t("mb.dayEnd")}>
                          <Input name="warmup_end" type="time" defaultValue={m.warmup_end.slice(0, 5)} required />
                        </Field>
                        <Field label={t("mb.timezone")}>
                          <Input name="timezone" defaultValue={m.timezone} maxLength={64} required />
                        </Field>
                        <Button type="submit" variant="secondary">
                          {t("mb.saveDay")}
                        </Button>
                      </form>
                    )}
                    {canManage && (
                      <form action={setWarmupFilterTag.bind(null, m.id, true)} className="flex flex-wrap items-end gap-2">
                        <Field label={t("mb.customTag")}>
                          <Input name="warmup_filter_tag" defaultValue={m.warmup_filter_tag ?? ""} minLength={6} maxLength={MAX_FILTER_TAG_LENGTH} required />
                        </Field>
                        <Button type="submit" variant="secondary">{t("mb.saveTag")}</Button>
                      </form>
                    )}
                    {m.warmup_filter_tag_enabled && m.warmup_filter_tag && (
                      <div className="flex flex-col gap-1">
                        <div>
                          {t("mb.tagPre")} <code className="rounded bg-slate-100 px-1">{m.warmup_filter_tag}</code>{t("mb.tagPost")}
                        </div>
                      </div>
                    )}
                    <div className="text-slate-500">{t("mb.warmupHint")}</div>
                  </td>
                </tr>
              )}
              <tr role="row" className="block border-b border-slate-100 last:border-0 lg:table-row">
                <td role="cell" colSpan={7} className="block space-y-2 px-3 pb-3 text-xs text-slate-600 lg:table-cell">
                  <div>
                    {m.ramp_enabled ? t("mb.rampOn", { now: rampLimit({ enabled: true, start: m.ramp_start, step: m.ramp_step, startedAt: m.ramp_started_at }, coldCeilings.get(m.id) ?? m.daily_limit, now), max: m.daily_limit }) : t("mb.rampOff")}
                  </div>
                  {coldCeilings.has(m.id) && <div>{t("mb.coldCeiling", { cap: coldCeilings.get(m.id)! })}</div>}
                  {canManage && (
                    <form action={setRamp.bind(null, m.id)} className="flex flex-wrap items-end gap-2">
                      <label className="flex items-center gap-1 pb-2">
                        <input type="checkbox" name="ramp_enabled" defaultChecked={m.ramp_enabled} />
                        {t("mb.rampLabel")}
                      </label>
                      <Field label={t("mb.rampStart")}>
                        <Input name="ramp_start" type="number" min={1} max={5000} defaultValue={m.ramp_start} required />
                      </Field>
                      <Field label={t("mb.rampStep")}>
                        <Input name="ramp_step" type="number" min={0} max={5000} defaultValue={m.ramp_step} required />
                      </Field>
                      <Button type="submit" variant="secondary">
                        {t("mb.saveRamp")}
                      </Button>
                    </form>
                  )}
                </td>
              </tr>
              </Fragment>
              );
            })}
            {(mailboxes ?? []).length === 0 && (
              <tr>
                <td colSpan={7}>
                  <EmptyState title={t("mb.none")}>{t("mb.noneText")}</EmptyState>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>
      {showLinks && (
        <Card className="flex flex-col gap-3">
          <h2 className="font-medium">{t("mb.links")}</h2>
          <p className="text-sm text-slate-600">
            {t("mb.linksHint")}
          </p>
          <ConnectLinkForm />
          {openLinks.length > 0 && (
            <table className="w-full text-sm">
              <thead className="border-b border-slate-200 text-left text-xs text-slate-500">
                <tr>
                  <th className="py-2">{t("contacts.label")}</th>
                  <th className="py-2">{t("mb.used")}</th>
                  <th className="py-2">{t("mb.expires")}</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody>
                {openLinks.map((l) => (
                  <tr key={l.id} className="border-b border-slate-100 last:border-0">
                    <td className="py-2">{l.label || <span className="text-slate-500">{t("fm.noLabel")}</span>}</td>
                    <td className="py-2">
                      {t("mb.usesOf", { uses: l.uses, max: l.max_uses })}
                    </td>
                    <td className="py-2 text-slate-500">{new Date(l.expires_at).toLocaleDateString()}</td>
                    <td className="py-2 text-right">
                      <form action={revokeConnectLink.bind(null, l.id)}>
                        <Button type="submit" variant="danger">
                          {t("mb.revoke")}
                        </Button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      )}
      {canManage && (
        <Card>
          <h2 className="mb-3 font-medium">{t("mb.addResend")}</h2>
          <form action={addMailbox} className="grid grid-cols-2 gap-3">
            <Field label={t("contacts.col.email")}>
              <Input name="email" type="email" required />
            </Field>
            <Field label={t("sg.name")}>
              <Input name="from_name" maxLength={200} />
            </Field>
            <Field label={t("mb.dailyLimit")}>
              <Input name="daily_limit" type="number" min={1} max={5000} defaultValue={50} required />
            </Field>
            <Field label={t("mb.minGapLabel")}>
              <Input name="min_gap_seconds" type="number" min={0} defaultValue={600} required />
            </Field>
            <Field label={t("ub.status")}>
              <Select name="status" defaultValue="active">
                <option value="active">{t("st.active")}</option>
                <option value="paused">{t("st.paused")}</option>
                <option value="disconnected">{t("st.disconnected")}</option>
              </Select>
            </Field>
            <div className="flex items-end">
              <Button type="submit">{t("mb.addSender")}</Button>
            </div>
          </form>
        </Card>
      )}
    </div>
  );
}
