import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getOrgContext, setOrgCookie } from "@/lib/org";
import { getWorkspaceBranding } from "@/lib/branding";
import { signOut } from "../(auth)/actions";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { getT } from "@/lib/i18n/server";
import type { MessageKey } from "@/lib/i18n";
import { LocaleSwitch } from "@/components/locale-switch";
import { MfaPanel } from "@/components/mfa-panel";
import { WorkspaceNavigation } from "@/components/workspace-navigation";
import { twoFactorGate } from "@/lib/security/two-factor";

const nav: { label: MessageKey; links: { href: string; label: MessageKey }[] }[] = [
  { label: "nav.groupOutreach", links: [
    { href: "/app", label: "nav.overview" },
    { href: "/app/unibox", label: "nav.unibox" },
    { href: "/app/campaigns", label: "nav.campaigns" },
    { href: "/app/mailboxes", label: "nav.mailboxes" },
    { href: "/app/deliverability", label: "nav.deliverability" },
  ] },
  { label: "nav.groupAudience", links: [
    { href: "/app/contacts", label: "nav.contacts" },
    { href: "/app/segments", label: "nav.segments" },
    { href: "/app/leads", label: "nav.leads" },
    { href: "/app/suppression", label: "nav.suppression" },
  ] },
  { label: "nav.groupIntegrations", links: [
    { href: "/app/forms", label: "nav.forms" },
    { href: "/app/website", label: "nav.website" },
    { href: "/app/automations", label: "nav.automations" },
    { href: "/app/settings/ai", label: "nav.ai" },
    { href: "/app/settings/crm", label: "nav.crm" },
    { href: "/app/settings/enrichment", label: "nav.enrichment" },
    { href: "/app/settings/api", label: "nav.api" },
    { href: "/app/settings/webhooks", label: "nav.webhooks" },
  ] },
  { label: "nav.groupSettings", links: [
    { href: "/app/settings/members", label: "nav.members" },
    { href: "/app/settings/health", label: "nav.health" },
    { href: "/app/settings/security", label: "nav.security" },
    { href: "/app/settings/audit", label: "nav.audit" },
    { href: "/app/agency", label: "nav.agency" },
  ] },
];

const HEX_RE = /^#[0-9a-f]{6}$/;
export async function generateMetadata(): Promise<Metadata> {
  const { supabase, org } = await getOrgContext();
  const brand = await getWorkspaceBranding(supabase, org.id);
  return { title: brand?.brand_name ?? "Demail", icons: brand?.logo_url ? { icon: brand.logo_url } : undefined };
}
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { supabase, org, orgs, user, canManage, canWrite } = await getOrgContext();
  const { data: security } = await supabase.from("workspace_security").select("require_two_factor").eq("organization_id", org.id).maybeSingle();
  const { data: aal } = security?.require_two_factor ? await supabase.auth.mfa.getAuthenticatorAssuranceLevel() : { data: null };
  const gate = twoFactorGate({ required: !!security?.require_two_factor, currentLevel: aal?.currentLevel, nextLevel: aal?.nextLevel });
  const brand = await getWorkspaceBranding(supabase, org.id);
  const t = await getT();
  const links = brand
    ? [
        { href: brand.support_url, label: t("nav.support") },
        { href: brand.privacy_url, label: t("nav.privacy") },
        { href: brand.terms_url, label: t("nav.terms") },
      ].filter((l): l is { href: string; label: string } => !!l.href)
    : [];

  const { count: unread } = await supabase
    .from("threads")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", org.id)
    .eq("status", "open")
    .eq("is_unread", true);
  const direct = orgs.filter((o) => !o.via_agency);
  const agencies = orgs
    .filter((o) => o.is_agency && !o.via_agency)
    .map((a) => ({ agency: a, clients: orgs.filter((o) => o.via_agency && o.agency_id === a.id) }))
    .filter((g) => g.clients.length > 0);
  async function switchOrg(formData: FormData) {
    "use server";
    // The cookie is only a hint; getOrgContext re-checks membership on every request.
    await setOrgCookie(String(formData.get("workspace") ?? ""));
    redirect("/app");
  }

  return (
    <div className="flex min-h-screen flex-col bg-white md:flex-row">
      <a href="#workspace-content"
        className="sr-only z-50 rounded-md bg-teal-900 px-4 py-2 text-sm font-medium text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
        {t("nav.skipToContent")}
      </a>
      <aside className="flex shrink-0 flex-col gap-4 border-b border-slate-200 bg-slate-50/80 px-4 py-4 md:sticky md:top-0 md:h-dvh md:w-60 md:overflow-y-auto md:border-r md:border-b-0 md:px-4 md:py-5">
        {brand ? (
          <Link
            href="/app"
            className="flex items-center gap-2 border-l-[3px] pl-2 text-lg font-semibold"
            style={{ borderLeftColor: HEX_RE.test(brand.accent_color) ? brand.accent_color : undefined }}
          >
            {brand.logo_url && (
              // eslint-disable-next-line @next/next/no-img-element -- the logo is an arbitrary https host, not an optimizable local asset
              <img src={brand.logo_url} alt="" referrerPolicy="no-referrer" className="h-6 w-auto" />
            )}
            <span className="truncate">{brand.brand_name}</span>
          </Link>
        ) : (
          <Link href="/app" className="flex w-fit items-center gap-2.5 text-lg font-semibold tracking-tight">
            <span aria-hidden="true" className="grid size-8 place-items-center rounded-lg bg-teal-800 text-sm font-bold text-white">D</span>
            Demail
          </Link>
        )}
        <form action={switchOrg} className="flex gap-1">
          <Select name="workspace" defaultValue={org.id} aria-label={t("nav.workspace")}>
            {direct.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
            {agencies.map(({ agency, clients }) => (
              <optgroup key={agency.id} label={t("nav.clients", { name: agency.name })}>
                {clients.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </Select>
          <Button type="submit" variant="secondary" className="px-2">
            {t("nav.go")}
          </Button>
        </form>
        <WorkspaceNavigation label={t("nav.navigation")} sections={nav.map((section) => ({
          label: t(section.label),
          links: section.links
            .filter(({ href }) => canManage || href !== "/app/settings/audit")
            .map(({ href, label }) => ({ href, label: t(label), count: href === "/app/unibox" ? unread ?? 0 : undefined })),
        }))} />
        <form action={signOut} className="mt-auto flex flex-col gap-2">
          <span className="truncate text-xs text-slate-500">{user.email}</span>
          <LocaleSwitch />
          <Button type="submit" variant="secondary">
            {t("nav.signout")}
          </Button>
        </form>
        {brand && (links.length > 0 || !brand.hide_powered_by) && (
          <div className="flex flex-col gap-1 text-xs text-slate-500">
            {links.length > 0 && (
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                {links.map((l) => (
                  <a key={l.label} href={l.href} target="_blank" rel="noopener noreferrer" className="hover:text-slate-700 hover:underline">
                    {l.label}
                  </a>
                ))}
              </div>
            )}
            {!brand.hide_powered_by && <span>{t("nav.powered")}</span>}
          </div>
        )}
      </aside>
      <main id="workspace-content" tabIndex={-1} className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-9 lg:py-8">
        {!canWrite && gate === "ok" && <p className="mb-4 rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-800">{t("ro.banner")}</p>}
        {gate === "ok" ? children : <MfaPanel mode={gate} />}
      </main>
    </div>
  );
}
