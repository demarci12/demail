import { getOrgContext } from "@/lib/org";
import { createAdminClient } from "@/lib/supabase/admin";
import { Alert, Card, PageHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import Link from "next/link";
import { connectHubSpot, disconnectCrm, dismissSkippedReplies, retrySkippedReplies, saveCrmOptions, syncCrmNow } from "./actions";
import { startSalesforceOAuth, saveSalesforceOptions, syncSalesforceNow, disconnectSalesforce } from "./actions-salesforce";
import { connectPipedrive, savePipedriveOptions, syncPipedriveNow, disconnectPipedrive } from "./actions-pipedrive";
import { startZohoOAuth, saveZohoOptions, syncZohoNow, disconnectZoho } from "./actions-zoho";
import { getT } from "@/lib/i18n/server";
import type { Translate } from "@/lib/i18n";

const when = (at: string | null, t: Translate) => (at ? `${new Date(at).toISOString().replace("T", " ").slice(0, 16)} UTC` : t("crm.never"));
const TABS = ["hubspot", "salesforce", "pipedrive", "zoho"] as const;
type Tab = (typeof TABS)[number];

type ProviderData = {
  conn: { enabled: boolean; pull_contacts: boolean; push_replies: boolean; label_id: string | null; last_synced_at: string | null; last_error: string | null; portal_id: string | null } | null;
  cred: { key_hint: string } | null;
  linked: number;
};

async function loadProvider(org: string, provider: string): Promise<ProviderData> {
  const admin = createAdminClient();
  const [{ data: conn }, { data: cred }, { count }] = await Promise.all([
    admin.from("crm_connections").select("enabled, pull_contacts, push_replies, label_id, last_synced_at, last_error, portal_id").eq("organization_id", org).eq("provider", provider).maybeSingle(),
    admin.from("crm_credentials").select("key_hint").eq("organization_id", org).eq("provider", provider).maybeSingle(),
    admin.from("crm_contact_links").select("contact_id", { count: "exact", head: true }).eq("organization_id", org).eq("provider", provider),
  ]);
  return { conn: conn ?? null, cred: cred ?? null, linked: count ?? 0 };
}

function ProviderStatus({ data, t }: { data: ProviderData; t: Translate }) {
  const { conn, cred, linked } = data;
  return (
    <dl className="grid grid-cols-[10rem_1fr] gap-y-1">
      <dt className="text-slate-500">{t("ub.status")}</dt>
      <dd>{!conn ? t("crm.notConnected") : conn.enabled ? t("crm.connected") : t("crm.connectedOff")}</dd>
      {conn && (
        <>
          <dt className="text-slate-500">{t("crm.token")}</dt>
          <dd>{cred ? t("crm.tokenEnd", { hint: cred.key_hint }) : t("crm.tokenMissing")}</dd>
          <dt className="text-slate-500">{t("crm.linked")}</dt>
          <dd>{linked}</dd>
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
  );
}

function OptionsForm({ conn, labels, saveAction, disconnectAction, t, namePrefix }: {
  conn: ProviderData["conn"];
  labels: { id: string; name: string }[];
  saveAction: (fd: FormData) => Promise<never>;
  disconnectAction: (fd: FormData) => Promise<never>;
  t: Translate;
  namePrefix: string;
}) {
  if (!conn) return null;
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="font-medium">{t("crm.options")}</h2>
      <form action={saveAction} className="flex flex-col gap-3">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={conn.enabled} /> {t("ai.enabled")}</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="pull_contacts" defaultChecked={conn.pull_contacts} /> {t("crm.pull")}</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="push_replies" defaultChecked={conn.push_replies} /> {t("crm.push")}</label>
        <Field label={t("crm.labelFor")}>
          <Select name="label_id" defaultValue={conn.label_id ?? ""}>
            <option value="">{t("fm.noLabel")}</option>
            {labels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </Select>
        </Field>
        <div><Button type="submit">{t("crm.saveOptions")}</Button></div>
      </form>
      <form action={disconnectAction}>
        <Button type="submit" variant="danger">{t(`crm.${namePrefix}.disconnect`)}</Button>
      </form>
    </Card>
  );
}

export default async function CrmSettingsPage({ searchParams }: { searchParams: Promise<{ error?: string; msg?: string; tab?: string }> }) {
  const { error, msg, tab: rawTab } = await searchParams;
  const activeTab: Tab = TABS.includes(rawTab as Tab) ? (rawTab as Tab) : "hubspot";
  const t = await getT();
  const { supabase, org, canManage } = await getOrgContext();
  const [{ data: labels }, hubspot, salesforce, pipedrive, zoho] = await Promise.all([
    supabase.from("labels").select("id, name").eq("organization_id", org.id).order("name"),
    loadProvider(org.id, "hubspot"),
    loadProvider(org.id, "salesforce"),
    loadProvider(org.id, "pipedrive"),
    loadProvider(org.id, "zoho"),
  ]);

  // HubSpot skipped replies (only on hubspot tab).
  const { count: skipCount, data: skips } = activeTab === "hubspot"
    ? await (async () => {
        const sc = await supabase.from("crm_push_skips").select("message_id, skipped_at, attempts").eq("organization_id", org.id).eq("provider", "hubspot").order("skipped_at", { ascending: false }).limit(20);
        const count = await supabase.from("crm_push_skips").select("message_id", { count: "exact", head: true }).eq("organization_id", org.id).eq("provider", "hubspot");
        return { count: count.count, data: sc.data };
      })()
    : { count: 0, data: [] };

  const skipIds = (skips ?? []).map((s) => s.message_id);
  const { data: skipMessages } = skipIds.length
    ? await supabase.from("thread_messages").select("id, thread_id, from_email, subject").eq("organization_id", org.id).in("id", skipIds)
    : { data: [] as { id: string; thread_id: string; from_email: string | null; subject: string | null }[] };
  const messageById = new Map((skipMessages ?? []).map((m) => [m.id, m]));
  const canRetry = !!hubspot.conn?.enabled && !!hubspot.conn?.push_replies;

  const tabHref = (t: Tab) => `/app/settings/crm?tab=${t}`;
  const tabCls = (t: Tab) => `relative h-10 px-2.5 inline-flex items-center gap-1.5 text-[12.5px] ${activeTab === t ? "text-slate-900 font-medium" : "text-slate-500 hover:text-slate-700"}`;

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <PageHeader title={t("nav.crm")} />
      {error && <Alert>{error}</Alert>}
      {msg && <Alert tone="info">{msg}</Alert>}

      <div className="flex gap-0 border-b border-slate-200">
        {TABS.map((tb) => (
          <Link key={tb} href={tabHref(tb)} className={tabCls(tb)}>
            {tb === "hubspot" ? "HubSpot" : tb === "salesforce" ? "Salesforce" : tb === "pipedrive" ? "Pipedrive" : "Zoho CRM"}
            {activeTab === tb && <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-sky-600 rounded-t" />}
          </Link>
        ))}
      </div>

      {/* HubSpot tab */}
      {activeTab === "hubspot" && (
        <>
          <Card className="flex flex-col gap-3 text-sm">
            <h2 className="font-medium">HubSpot</h2>
            <p>{t("crm.intro")}</p>
            <p className="text-slate-600">{t("crm.replyNote")}</p>
            <ProviderStatus data={hubspot} t={t} />
            {hubspot.conn && (
              <form action={syncCrmNow}><Button type="submit" variant="secondary">{t("ub.sync")}</Button></form>
            )}
          </Card>
          {(skipCount ?? 0) > 0 && (
            <Card className="flex flex-col gap-3 text-sm">
              <h2 className="font-medium">{t("crm.skipped")}</h2>
              <p className="text-slate-600">{t(skipCount === 1 ? "crm.refused1" : "crm.refusedN", { n: skipCount ?? 0 })}</p>
              <ul className="flex flex-col divide-y divide-slate-200">
                {(skips ?? []).map((s) => {
                  const m = messageById.get(s.message_id);
                  return (
                    <li key={s.message_id} className="flex flex-wrap items-baseline gap-x-3 py-2">
                      <span className="text-slate-500">{when(s.skipped_at, t)}</span>
                      <span>{m?.from_email ?? t("ub.unknown")}</span>
                      {m ? <Link href={`/app/unibox/${m.thread_id}`} className="text-sky-700 hover:underline">{m.subject || t("ub.nosubject")}</Link> : <span>{t("crm.unavailable")}</span>}
                      <span className="text-slate-500">{t(s.attempts === 1 ? "crm.attempt1" : "crm.attemptN", { n: s.attempts })}</span>
                    </li>
                  );
                })}
              </ul>
              {!canRetry && <p className="text-slate-600">{t("crm.retryNote")}</p>}
              {canManage && (
                <div className="flex gap-2">
                  {canRetry && <form action={retrySkippedReplies}><Button type="submit" variant="secondary">{t("crm.retry")}</Button></form>}
                  <form action={dismissSkippedReplies}><Button type="submit" variant="danger">{t("crm.dismiss")}</Button></form>
                </div>
              )}
            </Card>
          )}
          {canManage && (
            <>
              <Card className="flex flex-col gap-3">
                <h2 className="font-medium">{hubspot.conn ? t("crm.replace") : t("crm.connect")}</h2>
                <p className="text-sm text-slate-600">{t("crm.tokenHint")}</p>
                <form action={connectHubSpot} className="flex gap-2">
                  <Input type="password" name="token" autoComplete="off" placeholder={t("crm.tokenPlaceholder")} required />
                  <Button type="submit">{hubspot.conn ? t("crm.saveToken") : t("crm.connectBtn")}</Button>
                </form>
              </Card>
              <OptionsForm conn={hubspot.conn} labels={labels ?? []} saveAction={saveCrmOptions as (fd: FormData) => Promise<never>} disconnectAction={disconnectCrm as (fd: FormData) => Promise<never>} t={t} namePrefix="disconnect" />
            </>
          )}
        </>
      )}

      {/* Salesforce tab */}
      {activeTab === "salesforce" && (
        <>
          <Card className="flex flex-col gap-3 text-sm">
            <h2 className="font-medium">Salesforce</h2>
            <p>{t("crm.sf.intro")}</p>
            <ProviderStatus data={salesforce} t={t} />
            {salesforce.conn && (
              <form action={syncSalesforceNow}><Button type="submit" variant="secondary">{t("ub.sync")}</Button></form>
            )}
          </Card>
          {canManage && (
            <>
              <Card className="flex flex-col gap-3">
                <h2 className="font-medium">{salesforce.conn ? t("crm.sf.replace") : t("crm.sf.connect")}</h2>
                <form action={startSalesforceOAuth}>
                  <Button type="submit">{t("crm.sf.connectBtn")}</Button>
                </form>
              </Card>
              {salesforce.conn && (
                <Card className="flex flex-col gap-3">
                  <h2 className="font-medium">{t("crm.options")}</h2>
                  <form action={saveSalesforceOptions} className="flex flex-col gap-3">
                    <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={salesforce.conn.enabled} /> {t("ai.enabled")}</label>
                    <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="pull_contacts" defaultChecked={salesforce.conn.pull_contacts} /> {t("crm.pull")}</label>
                    <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="push_replies" defaultChecked={salesforce.conn.push_replies} /> {t("crm.push")}</label>
                    <Field label={t("crm.labelFor")}>
                      <Select name="label_id" defaultValue={salesforce.conn.label_id ?? ""}>
                        <option value="">{t("fm.noLabel")}</option>
                        {(labels ?? []).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                      </Select>
                    </Field>
                    <div><Button type="submit">{t("crm.saveOptions")}</Button></div>
                  </form>
                  <form action={disconnectSalesforce}><Button type="submit" variant="danger">{t("crm.sf.disconnect")}</Button></form>
                </Card>
              )}
            </>
          )}
        </>
      )}

      {/* Pipedrive tab */}
      {activeTab === "pipedrive" && (
        <>
          <Card className="flex flex-col gap-3 text-sm">
            <h2 className="font-medium">Pipedrive</h2>
            <p>{t("crm.pd.intro")}</p>
            <ProviderStatus data={pipedrive} t={t} />
            {pipedrive.conn && (
              <form action={syncPipedriveNow}><Button type="submit" variant="secondary">{t("ub.sync")}</Button></form>
            )}
          </Card>
          {canManage && (
            <>
              <Card className="flex flex-col gap-3">
                <h2 className="font-medium">{pipedrive.conn ? t("crm.pd.replace") : t("crm.pd.connect")}</h2>
                <p className="text-sm text-slate-600">{t("crm.pd.tokenHint")}</p>
                <form action={connectPipedrive} className="flex gap-2">
                  <Input type="password" name="token" autoComplete="off" placeholder={t("crm.pd.tokenPlaceholder")} required />
                  <Button type="submit">{t("crm.pd.connectBtn")}</Button>
                </form>
              </Card>
              {pipedrive.conn && (
                <Card className="flex flex-col gap-3">
                  <h2 className="font-medium">{t("crm.options")}</h2>
                  <form action={savePipedriveOptions} className="flex flex-col gap-3">
                    <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={pipedrive.conn.enabled} /> {t("ai.enabled")}</label>
                    <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="pull_contacts" defaultChecked={pipedrive.conn.pull_contacts} /> {t("crm.pull")}</label>
                    <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="push_replies" defaultChecked={pipedrive.conn.push_replies} /> {t("crm.push")}</label>
                    <Field label={t("crm.labelFor")}>
                      <Select name="label_id" defaultValue={pipedrive.conn.label_id ?? ""}>
                        <option value="">{t("fm.noLabel")}</option>
                        {(labels ?? []).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                      </Select>
                    </Field>
                    <div><Button type="submit">{t("crm.saveOptions")}</Button></div>
                  </form>
                  <form action={disconnectPipedrive}><Button type="submit" variant="danger">{t("crm.pd.disconnect")}</Button></form>
                </Card>
              )}
            </>
          )}
        </>
      )}

      {/* Zoho CRM tab */}
      {activeTab === "zoho" && (
        <>
          <Card className="flex flex-col gap-3 text-sm">
            <h2 className="font-medium">Zoho CRM</h2>
            <p>{t("crm.zo.intro")}</p>
            <ProviderStatus data={zoho} t={t} />
            {zoho.conn && (
              <form action={syncZohoNow}><Button type="submit" variant="secondary">{t("ub.sync")}</Button></form>
            )}
          </Card>
          {canManage && (
            <>
              <Card className="flex flex-col gap-3">
                <h2 className="font-medium">{zoho.conn ? t("crm.zo.replace") : t("crm.zo.connect")}</h2>
                <form action={startZohoOAuth}>
                  <Button type="submit">{t("crm.zo.connectBtn")}</Button>
                </form>
              </Card>
              {zoho.conn && (
                <Card className="flex flex-col gap-3">
                  <h2 className="font-medium">{t("crm.options")}</h2>
                  <form action={saveZohoOptions} className="flex flex-col gap-3">
                    <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={zoho.conn.enabled} /> {t("ai.enabled")}</label>
                    <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="pull_contacts" defaultChecked={zoho.conn.pull_contacts} /> {t("crm.pull")}</label>
                    <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="push_replies" defaultChecked={zoho.conn.push_replies} /> {t("crm.push")}</label>
                    <Field label={t("crm.labelFor")}>
                      <Select name="label_id" defaultValue={zoho.conn.label_id ?? ""}>
                        <option value="">{t("fm.noLabel")}</option>
                        {(labels ?? []).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                      </Select>
                    </Field>
                    <div><Button type="submit">{t("crm.saveOptions")}</Button></div>
                  </form>
                  <form action={disconnectZoho}><Button type="submit" variant="danger">{t("crm.zo.disconnect")}</Button></form>
                </Card>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
