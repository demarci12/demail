import { LocalTime } from "@/components/ui/local-time";
import { Fragment } from "react";
import Link from "next/link";
import { getOrgContext } from "@/lib/org";
import { Alert, Card, PageFrame } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { displayName } from "@/lib/input";
import { 
  createClientWorkspace,
  leaveAgency,
  openClient,
  releaseClient,
  revokeAttachInvite,
  saveAgencyPools,
  saveClientCaps,
  turnIntoAgency,
  turnOffAgency,
} from "./actions";
import { AttachInviteForm } from "./attach-invite-form";
import { getT } from "@/lib/i18n/server";
import type { Translate } from "@/lib/i18n";
const usageOf = (used: number, limit: number | null | undefined, t: Translate) => (limit ? t("mb.usesOf", { uses: used, max: limit }) : t("ag.noLimit", { n: used }));
export default async function AgencyPage({ searchParams }: { searchParams: Promise<{ error?: string; msg?: string }> }) {
  const { error, msg } = await searchParams;
  const t = await getT();
  const { supabase, org, role, canManage } = await getOrgContext();
  const notices = (
    <>
      {error && <Alert>{error}</Alert>}
      {msg && <Alert tone="info">{msg}</Alert>}
    </>
  );
  if (org.is_agency) {
    const { data: clients } = await supabase.rpc("agency_clients", { p_agency: org.id });
    const rows = clients ?? [];
    const { data: invites } = canManage
      ? await supabase
          .from("agency_attach_invites")
          .select("id, created_at, expires_at")
          .eq("organization_id", org.id)
          .is("accepted_at", null)
          .gt("expires_at", new Date().toISOString())
          .order("created_at", { ascending: false })
      : { data: [] };
    const openInvites = invites ?? [];
    const [{ data: pools }, { data: caps }, { data: usage }] = await Promise.all([
      supabase.from("agency_pools").select("monthly_send_pool, monthly_ai_pool, share_ai_key").eq("organization_id", org.id).maybeSingle(),
      supabase.from("agency_client_caps").select("organization_id, monthly_send_cap, monthly_ai_cap").eq("agency_id", org.id),
      supabase.rpc("agency_pool_usage", { p_agency: org.id }),
    ]);
    const capFor = new Map((caps ?? []).map((c) => [c.organization_id, c]));
    const usageFor = new Map((usage ?? []).map((u) => [u.organization_id, u]));
    const sentTotal = (usage ?? []).reduce((n, u) => n + Number(u.sent_this_month), 0);
    const aiTotal = (usage ?? []).reduce((n, u) => n + Number(u.ai_calls_this_month), 0);
    return (
      <PageFrame label={t("nav.agency")} className="max-w-4xl gap-6">
        {notices}
        <Card className="flex flex-col gap-2 text-sm">
          <h2 className="font-medium">{t("ag.access")}</h2>
          <p>
            {t("ag.accessText", { name: org.name })}
          </p>
          <p className="text-slate-600">
            {t("ag.accessNote")}
          </p>
        </Card>
        <Card>
          <h2 className="mb-3 font-medium">{t("ag.clients")}</h2>
          {rows.length === 0 ? (
            <p className="text-sm text-slate-600">{t("ag.noClients")}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-slate-500">
                  <tr>
                    <th className="pb-2">{t("ag.workspace")}</th>
                    <th className="pb-2">{t("nav.contacts")}</th>
                    <th className="pb-2">{t("home.stat.active")}</th>
                    <th className="pb-2">{t("ag.sent7")}</th>
                    <th className="pb-2">{t("ag.unread")}</th>
                    <th className="pb-2">{t("ag.sentMonth")}</th>
                    <th className="pb-2">{t("ag.aiMonth")}</th>
                    <th className="pb-2" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((c) => (
                    <Fragment key={c.id}>
                      <tr className="border-t border-slate-100 align-top">
                        <td className="py-2">{displayName(c.name, t("ag.clientWs"))}</td>
                        <td className="py-2">{c.contacts}</td>
                        <td className="py-2">{c.active_campaigns}</td>
                        <td className="py-2">{c.sent_7d}</td>
                        <td className="py-2">{c.unread_threads}</td>
                        <td className="py-2">{usageOf(Number(usageFor.get(c.id)?.sent_this_month ?? 0), capFor.get(c.id)?.monthly_send_cap, t)}</td>
                        <td className="py-2">{usageOf(Number(usageFor.get(c.id)?.ai_calls_this_month ?? 0), capFor.get(c.id)?.monthly_ai_cap, t)}</td>
                        <td className="py-2">
                          <div className="flex flex-col items-end gap-1">
                            <div className="flex gap-2">
                              <form action={openClient.bind(null, c.id)}>
                                <Button type="submit" variant="secondary">
                                  {t("ag.open")}
                                </Button>
                              </form>
                              {role === "owner" && (
                                <form action={releaseClient.bind(null, c.id)}>
                                  <Button type="submit" variant="secondary" disabled={Number(c.direct_owners) === 0}>
                                    {t("ag.release")}
                                  </Button>
                                </form>
                              )}
                            </div>
                            {role === "owner" && Number(c.direct_owners) === 0 && <span className="text-xs text-slate-500">{t("ag.needsOwner")}</span>}
                          </div>
                        </td>
                      </tr>
                      {canManage && (
                        <tr>
                          <td colSpan={8} className="pb-3">
                            <form action={saveClientCaps.bind(null, c.id)} className="flex flex-wrap items-end gap-2">
                              <Field label={t("ag.sendCap")}>
                                <Input type="number" name="monthly_send_cap" min={1} max={10000000} placeholder={t("ag.nolimit")} defaultValue={capFor.get(c.id)?.monthly_send_cap ?? ""} />
                              </Field>
                              <Field label={t("ag.aiCap")}>
                                <Input type="number" name="monthly_ai_cap" min={1} max={1000000} placeholder={t("ag.nolimit")} defaultValue={capFor.get(c.id)?.monthly_ai_cap ?? ""} />
                              </Field>
                              <Button type="submit" variant="secondary">
                                {t("ag.saveCaps")}
                              </Button>
                            </form>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <Card className="flex flex-col gap-3 text-sm">
          <h2 className="font-medium">{t("ag.shared")}</h2>
          <p className="text-slate-600">
            {t("ag.sharedText", { name: org.name })}
          </p>
          <dl className="grid grid-cols-[12rem_1fr] gap-y-1">
            <dt className="text-slate-500">{t("ag.mailSent")}</dt>
            <dd>{usageOf(sentTotal, pools?.monthly_send_pool, t)}</dd>
            <dt className="text-slate-500">{t("ag.aiKeyCalls")}</dt>
            <dd>{usageOf(aiTotal, pools?.monthly_ai_pool, t)}</dd>
            <dt className="text-slate-500">{t("ag.keyShared")}</dt>
            <dd>{pools?.share_ai_key ? t("fm.yes") : t("fm.no")}</dd>
          </dl>
          {canManage && (
            <form action={saveAgencyPools} className="flex flex-col gap-3">
              <div className="flex flex-wrap items-end gap-2">
                <Field label={t("ag.sendPool")}>
                  <Input type="number" name="monthly_send_pool" min={1} max={10000000} placeholder={t("ag.nolimit")} defaultValue={pools?.monthly_send_pool ?? ""} />
                </Field>
                <Field label={t("ag.aiPool")}>
                  <Input type="number" name="monthly_ai_pool" min={1} max={1000000} placeholder={t("ag.nolimit")} defaultValue={pools?.monthly_ai_pool ?? ""} />
                </Field>
              </div>
              <label className="flex flex-col gap-0.5">
                <span className="flex items-center gap-2">
                  <input type="checkbox" name="share_ai_key" defaultChecked={pools?.share_ai_key ?? false} className="h-4 w-4" />
                  {t("ag.shareKey")}
                </span>
                <span className="pl-6 text-xs text-slate-500">
                  {t("ag.shareKeyHint")}
                </span>
              </label>
              <div>
                <Button type="submit">{t("ag.saveShared")}</Button>
              </div>
            </form>
          )}
        </Card>
        <Card className="flex flex-col gap-2 text-sm">
          <h2 className="font-medium">{t("ag.white")}</h2>
          <p className="text-slate-600">
            {t("ag.whiteText")}
          </p>
          <p>
            <Link href="/app/settings/branding" className="text-sky-700 underline">
              {t("ag.openBranding")}
            </Link>
          </p>
        </Card>
        {canManage && (
          <Card className="flex flex-col gap-3">
            <h2 className="font-medium">{t("ag.newClient")}</h2>
            <form action={createClientWorkspace} className="flex items-end gap-2">
              <Field label={t("onb.name")}>
                <Input name="name" required />
              </Field>
              <Button type="submit">{t("ag.createBtn")}</Button>
            </form>
          </Card>
        )}
        {canManage && (
          <Card className="flex flex-col gap-3 text-sm">
            <h2 className="font-medium">{t("ag.attach")}</h2>
            <p>
              {t("ag.attachText", { name: org.name })}
            </p>
            <p className="text-slate-600">{t("ag.attachNote")}</p>
            <AttachInviteForm />
            {openInvites.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-slate-500">
                    <tr>
                      <th className="pb-2">{t("ag.created")}</th>
                      <th className="pb-2">{t("mb.expires")}</th>
                      <th className="pb-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {openInvites.map((i) => (
                      <tr key={i.id} className="border-t border-slate-100">
                        <td className="py-2"><LocalTime iso={new Date(i.created_at).toISOString()} style="day" /></td>
                        <td className="py-2"><LocalTime iso={new Date(i.expires_at).toISOString()} style="day" /></td>
                        <td className="py-2 text-right">
                          <form action={revokeAttachInvite.bind(null, i.id)}>
                            <Button type="submit" variant="secondary">
                              {t("mb.revoke")}
                            </Button>
                          </form>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        )}
        {role === "owner" && (
          <Card className="flex flex-col gap-3 text-sm">
            <h2 className="font-medium">{t("ag.off")}</h2>
            <p className="text-slate-600">{t("ag.offText")}</p>
            <form action={turnOffAgency}>
              <Button type="submit" variant="danger" disabled={rows.length > 0}>
                {t("ag.off")}
              </Button>
            </form>
          </Card>
        )}
      </PageFrame>
    );
  }
  if (org.agency_id) {
    const { data: agencyRows } = await supabase.rpc("workspace_agency", { p_org: org.id });
    const agencyName = displayName(agencyRows?.[0]?.agency_name, t("ag.anAgency"));
    const { data: poolRows } = await supabase.rpc("workspace_pool_usage", { p_org: org.id });
    const pool = poolRows?.[0];
    return (
      <PageFrame label={t("nav.agency")} className="max-w-3xl gap-6">
        {notices}
        <Card className="flex flex-col gap-3 text-sm">
          <h2 className="font-medium">{t("ag.managed", { name: agencyName })}</h2>
          <p>{t("ag.managedStaff", { name: agencyName })}</p>
          <p className="text-slate-600">
            {t("ag.leaveText")}
          </p>
          {role === "owner" && (
            <form action={leaveAgency}>
              <Button type="submit" variant="danger">
                {t("ag.leave")}
              </Button>
            </form>
          )}
        </Card>
        {pool && (
          <Card className="flex flex-col gap-3 text-sm">
            <h2 className="font-medium">{t("ag.shared")}</h2>
            <p className="text-slate-600">{t("ag.setBy", { name: agencyName })}</p>
            <dl className="grid grid-cols-[12rem_1fr] gap-y-1">
              <dt className="text-slate-500">{t("ag.mailSent")}</dt>
              <dd>{usageOf(Number(pool.sent_this_month), pool.monthly_send_cap, t)}</dd>
              <dt className="text-slate-500">{t("ag.aiKeyCalls")}</dt>
              <dd>{usageOf(Number(pool.ai_calls_this_month), pool.monthly_ai_cap, t)}</dd>
              <dt className="text-slate-500">{t("ag.agencyKey")}</dt>
              <dd>{pool.agency_key_available ? t("ag.available") : t("ag.notShared")}</dd>
            </dl>
            {pool.send_pool_reached && (
              <Alert tone="info">{t("ag.poolUsed")}</Alert>
            )}
            {pool.monthly_send_cap !== null && Number(pool.sent_this_month) >= pool.monthly_send_cap && (
              <Alert tone="info">{t("ag.capReached")}</Alert>
            )}
            {pool.ai_pool_reached && <Alert tone="info">{t("ag.aiPoolUsed")}</Alert>}
          </Card>
        )}
      </PageFrame>
    );
  }
  return (
    <PageFrame label={t("nav.agency")} className="max-w-3xl gap-6">
      {notices}
      <Card className="flex flex-col gap-3 text-sm">
        <h2 className="font-medium">{t("ag.runFrom")}</h2>
        <p>
          {t("ag.runText")}
        </p>
        <p className="text-slate-600">{t("ag.runNote")}</p>
        {role === "owner" ? (
          <form action={turnIntoAgency}>
            <Button type="submit">{t("ag.turnInto")}</Button>
          </form>
        ) : (
          <p className="text-slate-600">{t("ag.ownerOnly")}</p>
        )}
      </Card>
    </PageFrame>
  );
}
