import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Alert, Card } from "@/components/ui/card";
import { BrandFooter, BrandLogo } from "@/components/public-brand";
import { getPublicBranding } from "@/lib/branding";
import { oauthProviders } from "@/lib/env";
import { displayName } from "@/lib/input";
import { createAdminClient } from "@/lib/supabase/admin";
import { getT } from "@/lib/i18n/server";
import type { MessageKey, Translate } from "@/lib/i18n";
export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("pub.connectTitle"), robots: { index: false, follow: false }, referrer: "no-referrer" };
}
const TOKEN_RE = /^[0-9a-f]{64}$/;
const ERRORS: Record<string, MessageKey> = {
  expired: "cn.err.expired",
  denied: "cn.err.denied",
  used: "cn.err.used",
  refresh: "cn.err.refresh",
  failed: "cn.err.failed",
};
function Shell({ children, t }: { children: ReactNode; t: Translate }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center p-6">
      <Card className="flex w-full flex-col gap-4">
        <h1 className="text-xl font-semibold">{t("cn.title")}</h1>
        {children}
      </Card>
    </main>
  );
}
export default async function ConnectPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ done?: string; error?: string }> }) {
  const { token } = await params;
  const { done, error } = await searchParams;
  const t = await getT();
  const admin = createAdminClient();
  const { data: rows } = TOKEN_RE.test(token) ? await admin.rpc("connect_link_lookup", { p_token: token }) : { data: null };
  const link = rows?.[0];
  if (!link) {
    return (
      <Shell t={t}>
        <p className="text-sm text-slate-600">{done === "1" ? t("cn.connected") : t("cn.invalid")}</p>
      </Shell>
    );
  }
  const [{ data: org }, brand] = await Promise.all([admin.from("organizations").select("name").eq("id", link.organization_id).maybeSingle(), getPublicBranding(link.organization_id)]);
  const workspace = displayName(org?.name, t("cn.aWorkspace"));
  const label = link.label ? displayName(link.label, "") : "";
  const providers = oauthProviders();
  const buttonStyle = brand ? { backgroundColor: brand.accent_color } : undefined;
  const message = error && Object.hasOwn(ERRORS, error) ? t(ERRORS[error]) : undefined;
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center p-6">
      <Card className="flex w-full flex-col gap-4">
        <BrandLogo brand={brand} />
        <h1 className="text-xl font-semibold">{t("cn.title")}</h1>
        <p className="text-sm text-slate-600">
          {t("cn.for")} <span className="font-medium text-slate-900">{workspace}</span>
          {label ? `: ${label}` : ""}
        </p>
        {done === "1" && <p className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-800">{t("cn.connected")}</p>}
        {message && <Alert>{message}</Alert>}
        <p className="text-sm text-slate-600">
          {t("cn.text", { name: workspace })}
        </p>
        {providers.google || providers.microsoft ? (
          <div className="flex flex-wrap gap-2">
            {providers.google && (
              <a href={`/connect/${token}/google`} className="rounded-md bg-slate-900 px-3 py-2 text-sm text-white" style={buttonStyle}>
                {t("mb.connectGoogle")}
              </a>
            )}
            {providers.microsoft && (
              <a href={`/connect/${token}/microsoft`} className="rounded-md bg-slate-900 px-3 py-2 text-sm text-white" style={buttonStyle}>
                {t("mb.connectMicrosoft")}
              </a>
            )}
          </div>
        ) : (
          <p className="text-sm text-slate-600">{t("cn.noProvider")}</p>
        )}
      </Card>
      <BrandFooter brand={brand} />
    </main>
  );
}
