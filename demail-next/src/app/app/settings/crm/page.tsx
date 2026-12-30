import { LocalTime } from "@/components/ui/local-time";
import { getOrgContext } from "@/lib/org";
import { createAdminClient } from "@/lib/supabase/admin";
import { Alert, Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import Link from "next/link";
import { connectHubSpot, disconnectCrm, dismissSkippedReplies, retrySkippedReplies, saveCrmOptions, syncCrmNow } from "./actions";
import { getT } from "@/lib/i18n/server";
import { BookingCard } from "./booking-card";
import type { Translate } from "@/lib/i18n";
const when = (at: string | null, t: Translate) => (at ? <LocalTime iso={at} /> : t("crm.never"));
export default async function CrmSettingsPage({ searchParams }: { searchParams: Promise<{ error?: string; msg?: string }> }) {
  const { error, msg } = await searchParams;
  const t = await getT();
  const { supabase, org, canManage, canWrite } = await getOrgContext();
  const [{ data: conn }, { data: labels }, { count: linked }, { data: cred }, { count: skipCount }, { data: skips }] = await Promise.all([
    supabase.from("crm_connections").select("*").eq("organization_id", org.id).eq("provider", "hubspot").maybeSingle(),
    supabase.from("labels").select("id, name").eq("organization_id", org.id).order("name"),
    supabase.from("crm_contact_links").select("contact_id", { count: "exact", head: true }).eq("organization_id", org.id).eq("provider", "hubspot"),
    createAdminClient().from("crm_credentials").select("key_hint").eq("organization_id", org.id).eq("provider", "hubspot").maybeSingle(),
    supabase.from("crm_push_skips").select("message_id", { count: "exact", head: true }).eq("organization_id", org.id).eq("provider", "hubspot"),
    supabase
      .from("crm_push_skips")
      .select("message_id, skipped_at, attempts")
      .eq("organization_id", org.id)
      .eq("provider", "hubspot")
      .order("skipped_at", { ascending: false })
      .limit(20),
  ]);
  const skipIds = (skips ?? []).map((s) => s.message_id);
  const { data: skipMessages } = skipIds.length
    ? await supabase.from("thread_messages").select("id, thread_id, from_email, subject").eq("organization_id", org.id).in("id", skipIds)
    : { data: [] as { id: string; thread_id: string; from_email: string | null; subject: string | null }[] };
  const messageById = new Map((skipMessages ?? []).map((m) => [m.id, m]));
  // Retry runs with the push, so it is offered only while the push can run.
  const canRetry = !!conn?.enabled && !!conn?.push_replies;
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      {error && <Alert>{error}</Alert>}
      {msg && <Alert tone="info">{msg}</Alert>}
      <Card className="flex flex-col gap-3 text-sm">
        <h2 className="text-[13px] font-semibold text-slate-900">HubSpot</h2>
        <p>
          {t("crm.intro")}
        </p>
        <p className="text-slate-600">{t("crm.replyNote")}</p>
        <dl className="grid grid-cols-[10rem_1fr] gap-y-1">
          <dt className="text-slate-500">{t("ub.status")}</dt>
          <dd>{!conn ? t("crm.notConnected") : conn.enabled ? t("crm.connected") : t("crm.connectedOff")}</dd>
          {conn && (
            <>
              <dt className="text-slate-500">{t("crm.token")}</dt>
              <dd>{cred ? t("crm.tokenEnd", { hint: cred.key_hint }) : t("crm.tokenMissing")}</dd>
              <dt className="text-slate-500">{t("crm.linked")}</dt>
              <dd>{linked ?? 0}</dd>
              <dt className="text-slate-500">{t("mb.lastSync")}</dt>
              <dd>{when(conn.last_synced_at, t)}</dd>
              {conn.last_error && (
                <>
                  <dt className="text-slate-500">{t("crm.lastError")}</dt>
                  <dd className="text-red-700">{conn.last_error}</dd>
                </>
              )}
            </>
          )}
        </dl>
        {conn && canWrite && (
          <form action={syncCrmNow.bind(null, org.id)}>
            <Button type="submit" variant="secondary">
              {t("ub.sync")}
            </Button>
          </form>
        )}
      </Card>
      {(skipCount ?? 0) > 0 && (
        <Card className="flex flex-col gap-3 text-sm">
          <h2 className="text-[13px] font-semibold text-slate-900">{t("crm.skipped")}</h2>
          <p className="text-slate-600">
            {t(skipCount === 1 ? "crm.refused1" : "crm.refusedN", { n: skipCount ?? 0 })}
          </p>
          <ul className="flex flex-col divide-y divide-slate-200">
            {(skips ?? []).map((s) => {
              const m = messageById.get(s.message_id);
              return (
                <li key={s.message_id} className="flex flex-wrap items-baseline gap-x-3 py-2">
                  <span className="text-slate-500">{when(s.skipped_at, t)}</span>
                  <span>{m?.from_email ?? t("ub.unknown")}</span>
                  {m ? (
                    <Link href={`/app/unibox/${m.thread_id}`} className="text-sky-700 hover:underline">
                      {m.subject || t("ub.nosubject")}
                    </Link>
                  ) : (
                    <span>{t("crm.unavailable")}</span>
                  )}
                  <span className="text-slate-500">
                    {t(s.attempts === 1 ? "crm.attempt1" : "crm.attemptN", { n: s.attempts })}
                  </span>
                </li>
              );
            })}
          </ul>
          {!canRetry && (
            <p className="text-slate-600">{t("crm.retryNote")}</p>
          )}
          {canManage && (
            <div className="flex gap-2">
              {canRetry && (
                <form action={retrySkippedReplies.bind(null, org.id)}>
                  <Button type="submit" variant="secondary">
                    {t("crm.retry")}
                  </Button>
                </form>
              )}
              <form action={dismissSkippedReplies.bind(null, org.id)}>
                <Button type="submit" variant="danger">
                  {t("crm.dismiss")}
                </Button>
              </form>
            </div>
          )}
        </Card>
      )}
      {canManage && (
        <>
          <Card className="flex flex-col gap-3">
            <h2 className="text-[13px] font-semibold text-slate-900">{conn ? t("crm.replace") : t("crm.connect")}</h2>
            <p className="text-sm text-slate-600">
              {t("crm.tokenHint")}
            </p>
            {conn && <p className="text-sm text-slate-600">{t("crm.switchHint")}</p>}
            <form action={connectHubSpot.bind(null, org.id)} className="flex gap-2">
              <Input type="password" name="token" autoComplete="off" placeholder={t("crm.tokenPlaceholder")} required />
              <Button type="submit">{conn ? t("crm.saveToken") : t("crm.connectBtn")}</Button>
            </form>
          </Card>
          {conn && (
            <Card className="flex flex-col gap-3">
              <h2 className="text-[13px] font-semibold text-slate-900">{t("crm.options")}</h2>
              <form action={saveCrmOptions.bind(null, org.id)} className="flex flex-col gap-3">
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="enabled" className="wb-check" defaultChecked={conn.enabled} /> {t("ai.enabled")}
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="pull_contacts" className="wb-check" defaultChecked={conn.pull_contacts} /> {t("crm.pull")}
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="push_replies" className="wb-check" defaultChecked={conn.push_replies} /> {t("crm.push")}
                </label>
                <Field label={t("crm.labelFor")}>
                  <Select name="label_id" defaultValue={conn.label_id ?? ""}>
                    <option value="">{t("fm.noLabel")}</option>
                    {(labels ?? []).map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <div>
                  <Button type="submit">{t("crm.saveOptions")}</Button>
                </div>
              </form>
              <form action={disconnectCrm.bind(null, org.id)}>
                <Button type="submit" variant="danger">
                  {t("crm.disconnect")}
                </Button>
              </form>
            </Card>
          )}
        </>
      )}
      <BookingCard orgId={org.id} canManage={canManage} />
    </div>
  );
}
