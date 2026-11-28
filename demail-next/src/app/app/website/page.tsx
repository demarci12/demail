import Link from "next/link";
import { getOrgContext } from "@/lib/org";
import { publicEnv } from "@/lib/env";
import { cleanText } from "@/lib/input";
import { Alert, Card, PageHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { createTracker, deleteTracker, saveTracker } from "./actions";
import { getT } from "@/lib/i18n/server";
const textarea = "w-full rounded-md border border-slate-300 bg-white p-3 text-sm focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-100";
const STUB = "<script>window.demail=window.demail||function(){(window.demail.q=window.demail.q||[]).push(arguments)};</script>";
function utc(at: string) {
  return `${new Date(at).toISOString().replace("T", " ").slice(0, 16)} UTC`;
}
export default async function WebsitePage({ searchParams }: { searchParams: Promise<{ error?: string; msg?: string }> }) {
  const { error, msg } = await searchParams;
  const t = await getT();
  const { supabase, org, canManage } = await getOrgContext();
  const { data: trackers, error: loadError } = await supabase
    .from("site_trackers")
    .select("id, name, public_key, domains, consent_mode, identify_from_email, enabled, retention_days, daily_limit")
    .eq("organization_id", org.id)
    .order("created_at", { ascending: true });
  const now = new Date();
  const since = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  const counts = await Promise.all(
    (trackers ?? []).map(async (t) => {
      const { count } = await supabase
        .from("site_page_views")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", org.id)
        .eq("tracker_id", t.id)
        .gte("created_at", since);
      return count ?? 0;
    }),
  );
  const { data: views } = await supabase
    .from("site_page_views")
    .select("id, tracker_id, visitor_id, host, path, created_at")
    .eq("organization_id", org.id)
    .order("created_at", { ascending: false })
    .limit(50);
  const visitorIds = [...new Set((views ?? []).map((v) => v.visitor_id))];
  const { data: visitors } = visitorIds.length
    ? await supabase.from("site_visitors").select("id, contact_id").eq("organization_id", org.id).in("id", visitorIds)
    : { data: [] as { id: string; contact_id: string | null }[] };
  const contactIds = [...new Set((visitors ?? []).map((v) => v.contact_id).filter((c): c is string => !!c))];
  const { data: contacts } = contactIds.length
    ? await supabase.from("contacts").select("id, email").eq("organization_id", org.id).in("id", contactIds)
    : { data: [] as { id: string; email: string }[] };
  const trackerName = new Map((trackers ?? []).map((t) => [t.id, cleanText(t.name, 100)]));
  const contactOf = new Map((visitors ?? []).map((v) => [v.id, v.contact_id]));
  const emailOf = new Map((contacts ?? []).map((c) => [c.id, cleanText(c.email, 320)]));
  const base = publicEnv().NEXT_PUBLIC_APP_URL.replace(/\/+$/, "");
  const list = trackers ?? [];
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <PageHeader title={t("nav.website")} />
      {error && <Alert>{error}</Alert>}
      {msg && <Alert tone="info">{msg}</Alert>}
      {loadError && <Alert>{t("ws.loadErr")}</Alert>}
      <Card className="flex flex-col gap-3 text-sm">
        <p className="text-slate-600">
          {t("ws.intro")}
        </p>
        {canManage && list.length < 5 && (
          <form action={createTracker} className="flex flex-col gap-3">
            <Field label={t("sg.name")}>
              <Input name="name" placeholder={t("ws.namePlaceholder")} maxLength={100} required />
            </Field>
            <Field label={t("ws.domainsSub")}>
              <textarea name="domains" rows={2} required placeholder="example.com" className={textarea} />
            </Field>
            <div>
              <Button type="submit">{t("ws.create")}</Button>
            </div>
          </form>
        )}
        {canManage && list.length >= 5 && <p className="text-slate-500">{t("ws.max")}</p>}
        {!canManage && <p className="text-slate-500">{t("ws.ownersOnly")}</p>}
      </Card>
      {list.map((tr, i) => {
        const snippet = `${STUB}\n<script async src="${base}/w.js" data-key="${tr.public_key}" data-consent="${tr.consent_mode}"></script>`;
        return (
          <Card key={tr.id} className="flex flex-col gap-3 text-sm">
            <div className="flex items-center justify-between gap-3">
              <h2 className="truncate font-medium">{trackerName.get(tr.id)}</h2>
              <span className="shrink-0 text-slate-500">
                {t(counts[i] === 1 ? "ws.view1" : "ws.viewN", { n: counts[i] })}{tr.enabled ? "" : `, ${t("ws.paused")}`}
              </span>
            </div>
            <Field label={t("ws.snippet")}>
              <textarea readOnly rows={3} value={snippet} className={`${textarea} font-mono text-xs`} />
            </Field>
            {tr.consent_mode === "ask" ? (
              <p className="text-slate-600">{t("ws.askMode", { yes: "demail('consent', true)", no: "demail('consent', false)", page: "demail('page')" })}</p>
            ) : (
              <p className="text-slate-600">{t("ws.recordMode", { no: "demail('consent', false)", page: "demail('page')" })}</p>
            )}
            {canManage ? (
              <form action={saveTracker.bind(null, tr.id)} className="flex flex-col gap-3 border-t border-slate-200 pt-3">
                <Field label={t("sg.name")}>
                  <Input name="name" required maxLength={100} defaultValue={tr.name} />
                </Field>
                <Field label={t("ws.domains")}>
                  <textarea name="domains" rows={2} required defaultValue={tr.domains.join("\n")} className={textarea} />
                </Field>
                <div className="grid grid-cols-3 gap-3">
                  <Field label={t("ws.consent")}>
                    <Select name="consent_mode" defaultValue={tr.consent_mode}>
                      <option value="ask">{t("ws.ask")}</option>
                      <option value="record">{t("ws.record")}</option>
                    </Select>
                  </Field>
                  <Field label={t("ws.keep")}>
                    <Input name="retention_days" inputMode="numeric" pattern="[0-9]*" required defaultValue={String(tr.retention_days)} />
                  </Field>
                  <Field label={t("ws.perDay")}>
                    <Input name="daily_limit" inputMode="numeric" pattern="[0-9]*" required defaultValue={String(tr.daily_limit)} />
                  </Field>
                </div>
                <label className="flex items-center gap-2">
                  <input type="checkbox" name="identify_from_email" defaultChecked={tr.identify_from_email} /> {t("ws.identify")}
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" name="enabled" defaultChecked={tr.enabled} /> {t("ai.enabled")}
                </label>
                <div className="flex gap-2">
                  <Button type="submit">{t("ws.save")}</Button>
                  <Button type="submit" variant="danger" formAction={deleteTracker.bind(null, tr.id)} formNoValidate>
                    {t("ws.delete")}
                  </Button>
                </div>
              </form>
            ) : (
              <p className="text-slate-500">
                {t("ws.summary", { domains: tr.domains.join(", "), mode: tr.consent_mode === "ask" ? t("ws.ask") : t("ws.record"), days: tr.retention_days, limit: tr.daily_limit })}
              </p>
            )}
          </Card>
        );
      })}
      <Card className="p-0">
        <h2 className="p-3 font-medium">{t("ws.recent")}</h2>
        <ul className="text-sm">
          {(views ?? []).map((v) => {
            const contactId = contactOf.get(v.visitor_id) ?? null;
            const email = contactId ? emailOf.get(contactId) : undefined;
            return (
              <li key={v.id} className="flex items-center justify-between gap-3 border-t border-slate-100 p-3">
                <span className="min-w-0 truncate">
                  <span className="text-slate-500">{trackerName.get(v.tracker_id) ?? t("ws.tracker")}</span> {cleanText(v.host, 253)}
                  {cleanText(v.path, 300)}
                </span>
                <span className="flex shrink-0 items-center gap-3 text-xs text-slate-500">
                  {contactId && email ? (
                    <Link href={`/app/contacts/${contactId}`} className="text-sky-700 hover:underline">
                      {email}
                    </Link>
                  ) : (
                    <span>{t("ws.anon")}</span>
                  )}
                  <time dateTime={v.created_at}>{utc(v.created_at)}</time>
                </span>
              </li>
            );
          })}
          {(views ?? []).length === 0 && <li className="border-t border-slate-100 p-3 text-slate-500">{t("ws.noVisits")}</li>}
        </ul>
      </Card>
    </div>
  );
}
