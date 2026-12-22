import { getOrgContext } from "@/lib/org";
import { Alert, Card, EmptyState, PageFrame, SectionLabel } from "@/components/ui/card";
import { ConfirmRemove } from "@/components/ui/confirm-remove";
import { tLabel } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { addSuppression, removeBlockedDomain, removeSuppression } from "./actions";
import { getT } from "@/lib/i18n/server";
export default async function SuppressionPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const t = await getT();
  const { supabase, org, canManage } = await getOrgContext();
  const { data: rows } = await supabase
    .from("suppressed_recipients")
    .select("id, email, reason, source, created_at")
    .eq("organization_id", org.id)
    .order("created_at", { ascending: false })
    .limit(500);
  const { data: domains } = await supabase.from("suppressed_domains").select("id, domain, reason").eq("organization_id", org.id).order("domain").limit(500);
  return (
    <PageFrame label={t("sp.title")} className="max-w-3xl">
      <p className="text-sm text-slate-600">{t("sp.intro")}</p>
      {error && <Alert>{error}</Alert>}
      <Card>
        <form action={addSuppression} className="flex items-end gap-3">
          <Field label={t("contacts.col.email")}>
            <Input name="email" type="email" required />
          </Field>
          <Field label={t("sp.reasonOpt")}>
            <Input name="reason" maxLength={300} />
          </Field>
          <Button type="submit">{t("sp.add")}</Button>
        </form>
      </Card>
      <Card className="p-0">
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
                  <EmptyState title={t("sp.none")}>{t("sp.noneText")}</EmptyState>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>
      {(domains ?? []).length > 0 && (
        <Card className="flex flex-col gap-3">
          <SectionLabel>{t("sp.domains")}</SectionLabel>
          <p className="text-[13px] text-slate-600">{t("sp.domainsText")}</p>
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
                      <form action={removeBlockedDomain.bind(null, d.id)}>
                        <Button type="submit" variant="secondary">{t("fm.remove")}</Button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </PageFrame>
  );
}
