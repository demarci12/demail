import Link from "next/link";
import { getOrgContext } from "@/lib/org";
import { Alert, Card, EmptyState, PageFrame, SectionLabel } from "@/components/ui/card";
import { ConfirmRemove } from "@/components/ui/confirm-remove";
import { tLabel } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { KeepForm } from "@/components/ui/keep-form";
import { Field, Input } from "@/components/ui/input";
import { addSuppression, removeBlockedDomain, removeSuppression } from "./actions";
import { getT } from "@/lib/i18n/server";
const SHOWN = 500;
export default async function SuppressionPage({ searchParams }: { searchParams: Promise<{ error?: string; q?: string; emails?: string; domains?: string; skipped?: string; contact?: string }> }) {
  const params = await searchParams;
  const { error, q: rawQ } = params;
  const toCount = (value?: string) => (/^\d{1,5}$/.test(value ?? "") ? Number(value) : 0);
  const [addedEmails, addedDomains, skipped] = [params.emails, params.domains, params.skipped].map(toCount);
  const q = (rawQ ?? "").trim().slice(0, 320);
  const t = await getT();
  const { supabase, org, canManage, canWrite } = await getOrgContext();
  let query = supabase.from("suppressed_recipients").select("id, email, reason, source, created_at", { count: "exact" }).eq("organization_id", org.id);
  if (q) query = query.ilike("email", `%${q.replace(/[\\%_]/g, "\\$&")}%`);
  const { data: rows, count } = await query.order("created_at", { ascending: false }).limit(SHOWN);
  const { data: domains } = await supabase.from("suppressed_domains").select("id, domain, reason").eq("organization_id", org.id).order("domain").limit(500);
  return (
    <PageFrame label={t("sp.title")} className="max-w-3xl">
      <p className="text-sm text-slate-600">{t("sp.intro")}</p>
      {error && <Alert>{error}</Alert>}
      {!error && addedEmails + addedDomains > 0 && (
        <Alert tone="info">
          {[addedEmails > 0 && t("sp.doneEmails", { n: addedEmails }), addedDomains > 0 && t("sp.doneDomains", { n: addedDomains }), skipped > 0 && t("sp.doneSkipped", { n: skipped })].filter(Boolean).join(" ")}
        </Alert>
      )}
      {!error && /^[0-9a-f-]{36}$/i.test(params.contact ?? "") && (
        <Alert tone="info">
          {t("sp.stillOff")}{" "}
          <Link href={`/app/contacts/${params.contact}`} className="font-medium underline">{t("sp.openContact")}</Link>
        </Alert>
      )}
      {canWrite && (
        <Card>
          <KeepForm keep="suppression" action={addSuppression} className="flex flex-col gap-3">
            <Field label={t("sp.list")}>
              <textarea name="list" required rows={3} spellCheck={false} autoComplete="off" aria-describedby="sp-list-hint" className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-2 text-[13px] text-slate-900 shadow-xs focus:border-sky-400 focus:ring-2 focus:ring-sky-100 focus:outline-none" />
            </Field>
            <p id="sp-list-hint" className="text-xs text-slate-500">{t(canManage ? "sp.listHint" : "sp.listHintMember")}</p>
            <Field label={t("sp.reasonOpt")}>
              <Input name="reason" maxLength={300} />
            </Field>
            <Button type="submit" className="self-start">{t("sp.add")}</Button>
          </KeepForm>
        </Card>
      )}
      {(q || (count ?? 0) > 10) && (
        <form className="flex flex-wrap items-center gap-2">
          <Input name="q" type="search" defaultValue={q} maxLength={320} placeholder={t("sp.search")} aria-label={t("sp.search")} className="max-w-xs" />
          <Button type="submit" variant="secondary">{t("sp.find")}</Button>
          {(count ?? 0) > SHOWN && <span className="text-[12.5px] text-slate-500">{t("sp.shown", { shown: SHOWN, total: count ?? 0 })}</span>}
        </form>
      )}
      <Card className="p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 text-left text-xs text-slate-500">
              <tr>
                <th className="p-3">{t("contacts.col.email")}</th>
                <th className="p-3">{t("sp.source")}</th>
                <th className="p-3">{t("sp.reason")}</th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody>
              {(rows ?? []).map((r) => (
                <tr key={r.id} className="border-b border-slate-100 last:border-0">
                  <td className="p-3">{r.email}</td>
                  <td className="p-3">{tLabel(t, "sp.src", r.source)}</td>
                  <td className="p-3 text-slate-500">{r.reason}</td>
                  <td className="p-3 text-right">
                    {canManage && (
                      <ConfirmRemove action={removeSuppression.bind(null, r.id)} variant="secondary" className="flex flex-col items-end" label={t("fm.remove")}
                        warning={t(`sp.sure.${r.source === "unsubscribe" || r.source === "complaint" ? "asked" : r.source === "bounce" ? "bounce" : "other"}`)} confirm={t("sp.sureYes")} />
                    )}
                  </td>
                </tr>
              ))}
              {(rows ?? []).length === 0 && (
                <tr>
                  <td colSpan={4}>
                    <EmptyState title={t(q ? "sp.notFound" : "sp.none")}>{t(q ? "sp.notFoundText" : "sp.noneText")}</EmptyState>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
      {(domains ?? []).length > 0 && (
        <Card className="flex flex-col gap-3">
          <SectionLabel>{t("sp.domains")}</SectionLabel>
          <p className="text-[13px] text-slate-600">{t("sp.domainsText")}</p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-slate-200 text-left text-xs text-slate-500">
                <tr>
                  <th className="py-2 pr-3">{t("sp.domain")}</th>
                  <th className="py-2 pr-3">{t("sp.reason")}</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody>
                {(domains ?? []).map((d) => (
                  <tr key={d.id} className="border-b border-slate-100 last:border-0">
                    <td className="py-2 pr-3 [overflow-wrap:anywhere]">{d.domain}</td>
                    <td className="py-2 pr-3 text-slate-500">{d.reason}</td>
                    <td className="py-2 text-right">
                      {canManage && (
                        <ConfirmRemove action={removeBlockedDomain.bind(null, d.id)} variant="secondary" className="flex flex-col items-end" label={t("fm.remove")}
                          warning={t("sp.sure.domain", { domain: d.domain })} confirm={t("sp.domainYes")} />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </PageFrame>
  );
}
