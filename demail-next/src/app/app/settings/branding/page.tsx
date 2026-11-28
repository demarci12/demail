import Link from "next/link";
import { getOrgContext } from "@/lib/org";
import { Alert, Card, PageHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { appHost } from "@/lib/portal";
import { getT } from "@/lib/i18n/server";
import { addPortalDomain, checkPortalDomain, removeBranding, removePortalDomain, saveBranding } from "./actions";
const HEX_RE = /^#[0-9a-f]{6}$/;
const utc = (at: string) => `${new Date(at).toISOString().replace("T", " ").slice(0, 16)} UTC`;
function Code({ children }: { children: string }) {
  return <code className="block select-all break-all rounded-md bg-slate-100 p-2 text-xs">{children}</code>;
}
export default async function BrandingPage({ searchParams }: { searchParams: Promise<{ error?: string; msg?: string }> }) {
  const { error, msg } = await searchParams;
  const t = await getT();
  const { supabase, org, canManage } = await getOrgContext();
  const notices = (
    <>
      {error && <Alert>{error}</Alert>}
      {msg && <Alert tone="info">{msg}</Alert>}
    </>
  );
  if (!org.is_agency) {
    return (
      <div className="flex max-w-3xl flex-col gap-6">
        <PageHeader title={t("br.title")} />
        {notices}
        <Card className="flex flex-col gap-2 text-sm">
          <p>{t("br.byAgency")}</p>
          <p className="text-slate-600">
            {t("br.see")}{" "}
            <Link href="/app/agency" className="text-sky-700 underline">
              {t("nav.agency")}
            </Link>{" "}
            {t("br.seeAfter")}
          </p>
        </Card>
      </div>
    );
  }
  const { data: brand } = await supabase.from("org_branding").select("*").eq("organization_id", org.id).maybeSingle();
  const { data: portal, error: portalError } = await supabase.from("portal_domains").select("*").eq("organization_id", org.id).maybeSingle();
  const mainHost = appHost();
  const accent = brand && HEX_RE.test(brand.accent_color) ? brand.accent_color : "#0284c7";
  const readOnly = !canManage;
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <PageHeader title={t("br.title")} />
      {notices}
      <Card className="flex flex-col gap-2 text-sm">
        <p>
          {t("br.intro", { name: org.name })}
        </p>
        <p className="text-slate-600">
          {t("br.logoNote")}
        </p>
        {readOnly && <p className="text-slate-600">{t("br.ownersOnly")}</p>}
      </Card>
      <Card>
        <form action={saveBranding} className="flex flex-col gap-3">
          <Field label={t("br.name")}>
            <Input name="brand_name" required maxLength={60} defaultValue={brand?.brand_name ?? org.name} disabled={readOnly} />
          </Field>
          <Field label={t("br.logo")}>
            <Input name="logo_url" type="url" maxLength={500} defaultValue={brand?.logo_url ?? ""} placeholder="https://" disabled={readOnly} />
          </Field>
          <Field label={t("fm.accent")}>
            <Input name="accent_color" type="color" defaultValue={accent} className="w-20 px-1" disabled={readOnly} />
          </Field>
          <Field label={t("br.support")}>
            <Input name="support_url" type="url" maxLength={500} defaultValue={brand?.support_url ?? ""} placeholder="https://" disabled={readOnly} />
          </Field>
          <Field label={t("br.privacy")}>
            <Input name="privacy_url" type="url" maxLength={500} defaultValue={brand?.privacy_url ?? ""} placeholder="https://" disabled={readOnly} />
          </Field>
          <Field label={t("br.terms")}>
            <Input name="terms_url" type="url" maxLength={500} defaultValue={brand?.terms_url ?? ""} placeholder="https://" disabled={readOnly} />
          </Field>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" name="hide_powered_by" defaultChecked={brand?.hide_powered_by ?? false} disabled={readOnly} className="h-4 w-4" />
            {t("br.hide")}
          </label>
          {brand && (
            <p className="flex items-center gap-2 text-sm text-slate-600">
              <span className="inline-block h-4 w-4 rounded" style={{ backgroundColor: accent }} aria-hidden="true" />
              {t("br.shownAs")} <span className="font-medium text-slate-900">{brand.brand_name}</span>
            </p>
          )}
          {!readOnly && (
            <div>
              <Button type="submit">{t("br.save")}</Button>
            </div>
          )}
        </form>
        {!readOnly && brand && (
          <form action={removeBranding} className="mt-3">
            <Button type="submit" variant="secondary">
              {t("br.remove")}
            </Button>
          </form>
        )}
      </Card>
      <Card className="flex flex-col gap-3 text-sm">
        <h2 className="text-base font-semibold">{t("br.domain")}</h2>
        <p>
          {t("br.domainText", { host: mainHost })}
        </p>
        {portalError ? (
          <Alert>{t("br.domainErr")}</Alert>
        ) : !portal ? (
          readOnly ? (
            <p className="text-slate-600">{t("br.noDomain")}</p>
          ) : (
            <form action={addPortalDomain} className="flex flex-col gap-3">
              <Field label={t("br.hostname")}>
                <Input name="hostname" required maxLength={253} placeholder="portal.youragency.com" />
              </Field>
              <div>
                <Button type="submit">{t("br.addDomain")}</Button>
              </div>
            </form>
          )
        ) : (
          <div className="flex flex-col gap-3">
            <p>
              <span className="font-medium text-slate-900">{portal.hostname}</span>{" "}
              {portal.verified_at ? (
                <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-xs text-emerald-700">{t("br.verified")}</span>
              ) : (
                <span className="rounded bg-amber-50 px-1.5 py-0.5 text-xs text-amber-700">{t("br.waiting")}</span>
              )}
              <span className="ml-2 text-xs text-slate-500">{portal.last_checked_at ? t("br.lastChecked", { at: utc(portal.last_checked_at) }) : t("dl.notChecked")}</span>
            </p>
            <ol className="flex list-decimal flex-col gap-2 pl-5 text-slate-700">
              <li className="flex flex-col gap-1">
                <span>{t("br.step1")}</span>
                <Code>{`_demail.${portal.hostname}`}</Code>
                <Code>{`demail-verify=${portal.verify_token}`}</Code>
              </li>
              <li>
                {t("br.step2", { host: portal.hostname })}
              </li>
              <li className="flex flex-col gap-1">
                <span>
                  {t("br.step3")}
                </span>
                <Code>{`https://${portal.hostname}/auth/callback`}</Code>
              </li>
              <li>
                {t("br.step4")}
              </li>
            </ol>
            {!readOnly && (
              <div className="flex flex-wrap gap-2">
                <form action={checkPortalDomain}>
                  <Button type="submit">{t("dl.checkNow")}</Button>
                </form>
                <form action={removePortalDomain}>
                  <Button type="submit" variant="secondary">
                    {t("br.removeDomain")}
                  </Button>
                </form>
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
