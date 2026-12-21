import Link from "next/link";
import { redirect } from "next/navigation";
import { CheckCircle2, ExternalLink, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert, Card, SectionLabel } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/input";
import { LocalTime } from "@/components/ui/local-time";
import { LOCALE_NAMES, LOCALES, type Locale, type MessageKey, type Translate } from "@/lib/i18n";
import { getLocale, getT } from "@/lib/i18n/server";
import { getOrgContext } from "@/lib/org";
import { SLACK_EVENTS, type SlackEvent } from "@/lib/slack/events";
import { connectSlack, disconnectSlack, replaceSlackUrl, saveSlackEvents, testSlack } from "./actions";

const EVENT_TEXT: Record<SlackEvent, readonly [MessageKey, MessageKey]> = {
  reply: ["sl.ev.reply", "sl.evHint.reply"],
  interested: ["sl.ev.interested", "sl.evHint.interested"],
  meeting: ["sl.ev.meeting", "sl.evHint.meeting"],
  mailbox: ["sl.ev.mailbox", "sl.evHint.mailbox"],
  campaign: ["sl.ev.campaign", "sl.evHint.campaign"],
  deal: ["sl.ev.deal", "sl.evHint.deal"],
  form: ["sl.ev.form", "sl.evHint.form"],
};
const STEPS = ["sl.step1", "sl.step2", "sl.step3", "sl.step4"] as const;
// Passing trouble that Demail retries by itself; "unreadable" needs the address again.
const TROUBLE: Record<string, MessageKey> = { rate_limited: "sl.slow", unavailable: "sl.down", unreadable: "sl.unreadable" };

export default async function SlackPage({ searchParams }: { searchParams: Promise<{ error?: string; msg?: string }> }) {
  const { supabase, org, canManage } = await getOrgContext();
  if (!canManage) redirect("/app/settings");
  const [t, locale, { error, msg }] = await Promise.all([getT(), getLocale(), searchParams]);
  const [connection, lost, ai] = await Promise.all([
    supabase.from("slack_connections").select("events, locale, status, last_error, last_posted_at").eq("organization_id", org.id).maybeSingle(),
    supabase.from("slack_deliveries").select("id", { count: "exact", head: true }).eq("organization_id", org.id).eq("status", "failed"),
    supabase.from("ai_settings").select("enabled, classify_replies").eq("organization_id", org.id).maybeSingle(),
  ]);
  const c = connection.data;
  const missing = connection.error?.code === "42P01" || connection.error?.code === "PGRST205";
  const sorting = !!ai.data?.enabled && !!ai.data.classify_replies;
  const trouble = c?.status === "active" && c.last_error ? TROUBLE[c.last_error] : undefined;
  // Every reply can be a lot of posts, so it starts ticked only when nothing sorts out the interested ones.
  const starting = SLACK_EVENTS.filter((e) => (sorting ? e !== "reply" : e !== "interested"));
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <p className="text-sm text-slate-600">{t("sl.intro")}</p>
      {error && <Alert>{error}</Alert>}
      {msg && <Alert tone="info">{msg}</Alert>}
      {missing ? (
        <Alert tone="info">{t("sl.migration")}</Alert>
      ) : connection.error ? (
        <Alert>{t("sl.errLoad")}</Alert>
      ) : !c ? (
        <Card>
          <form action={connectSlack} className="flex flex-col gap-5">
            <Steps t={t} />
            <UrlField t={t} />
            <EventFields t={t} on={starting} locale={locale} sorting={sorting} />
            <div>
              <Button type="submit">{t("sl.connect")}</Button>
            </div>
          </form>
        </Card>
      ) : (
        <>
          <Card className="flex flex-col gap-3">
            {c.status === "revoked" ? (
              <div role="alert" className="flex items-start gap-2 text-[13px]">
                <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-red-600" />
                <span className="flex flex-col gap-1">
                  <span className="font-medium text-slate-900">{t("sl.revoked")}</span>
                  <span className="text-slate-600">{t("sl.revokedText")}</span>
                </span>
              </div>
            ) : (
              <div className="flex items-start gap-2 text-[13px]">
                <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-emerald-600" />
                <span className="flex flex-col gap-1">
                  <span className="font-medium text-slate-900">{t("sl.on")}</span>
                  <span className="text-slate-600">
                    {c.last_posted_at ? <>{t("sl.last")} <LocalTime iso={c.last_posted_at} locale={locale} /></> : t("sl.never")}
                  </span>
                </span>
              </div>
            )}
            {trouble && <Alert>{t(trouble)}</Alert>}
            {!!lost.count && <p className="text-[12px] text-slate-500">{t(lost.count === 1 ? "sl.lost1" : "sl.lostN", { n: lost.count })}</p>}
            <div className="flex flex-wrap gap-2">
              <form action={testSlack}>
                <Button type="submit">{t("sl.test")}</Button>
              </form>
              <form action={disconnectSlack}>
                <Button type="submit" variant="secondary">{t("sl.disconnect")}</Button>
              </form>
            </div>
            <p className="text-[12px] text-slate-500">{t("sl.disconnectHint")}</p>
          </Card>
          <Card>
            <form action={saveSlackEvents} className="flex flex-col gap-5">
              <EventFields t={t} on={c.events} locale={c.locale} sorting={sorting} />
              <div>
                <Button type="submit">{t("sl.save")}</Button>
              </div>
            </form>
          </Card>
          <Card>
            <details open={c.status === "revoked" || c.last_error === "unreadable"}>
              <summary className="cursor-pointer text-[13px] font-medium text-slate-900">{t("sl.replace")}</summary>
              <form action={replaceSlackUrl} className="mt-4 flex flex-col gap-5">
                <Steps t={t} />
                <UrlField t={t} />
                <div>
                  <Button type="submit">{t("sl.replaceSave")}</Button>
                </div>
              </form>
            </details>
          </Card>
        </>
      )}
    </div>
  );
}

function Steps({ t }: { t: Translate }) {
  return (
    <div className="flex flex-col gap-3">
      <SectionLabel>{t("sl.steps")}</SectionLabel>
      <ol className="list-decimal space-y-1.5 pl-5 text-[13px] text-slate-700">
        {STEPS.map((s) => <li key={s}>{t(s)}</li>)}
      </ol>
      <a href="https://api.slack.com/apps?new_app=1" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 self-start text-[13px] text-sky-700 hover:underline">
        {t("sl.openSlack")}
        <ExternalLink aria-hidden="true" className="size-3.5" />
      </a>
    </div>
  );
}

function UrlField({ t }: { t: Translate }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Field label={t("sl.url")}>
        <Input name="url" type="password" autoComplete="off" required maxLength={300} placeholder="https://hooks.slack.com/services/..." />
      </Field>
      <p className="text-[12px] text-slate-500">{t("sl.urlSafe")}</p>
    </div>
  );
}

function EventFields({ t, on, locale, sorting }: { t: Translate; on: readonly string[]; locale: Locale; sorting: boolean }) {
  return (
    <>
      <fieldset className="flex flex-col gap-2.5">
        <legend className="mb-2.5 text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">{t("sl.what")}</legend>
        {SLACK_EVENTS.map((e) => (
          <div key={e} className="flex flex-col gap-0.5 text-[13px]">
            <label className="flex items-start gap-2.5">
              <input type="checkbox" name="event" value={e} defaultChecked={on.includes(e)} className="wb-check mt-0.5" />
              <span className="flex flex-col">
                <span className="font-medium text-slate-800">{t(EVENT_TEXT[e][0])}</span>
                <span className="text-[12px] text-slate-500">{t(EVENT_TEXT[e][1])}</span>
              </span>
            </label>
            {e === "interested" && !sorting && (
              <p className="pl-6.5 text-[12px] text-amber-700">
                {t("sl.needsAi")} <Link href="/app/settings/ai" className="underline">{t("sl.openAi")}</Link>
              </p>
            )}
          </div>
        ))}
        <p className="text-[12px] text-slate-500">{t("sl.privacy")}</p>
      </fieldset>
      <div className="max-w-60">
        <Field label={t("sl.language")}>
          <Select name="locale" defaultValue={locale}>
            {LOCALES.map((l) => <option key={l} value={l}>{LOCALE_NAMES[l]}</option>)}
          </Select>
        </Field>
      </div>
    </>
  );
}
