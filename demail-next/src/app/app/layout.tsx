import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getOrgContext, setOrgCookie } from "@/lib/org";
import { getWorkspaceBranding } from "@/lib/branding";
import { signOut } from "../(auth)/actions";
import { Bell, LogOut, Send } from "lucide-react";
import { WorkspaceSwitcher } from "@/components/workspace-switcher";
import { getT } from "@/lib/i18n/server";
import type { MessageKey } from "@/lib/i18n";
import { LocaleSwitch } from "@/components/locale-switch";
import { MfaPanel } from "@/components/mfa-panel";
import { CurrentSection, WorkspaceNavigation } from "@/components/workspace-navigation";
import { twoFactorGate } from "@/lib/security/two-factor";

const nav: { label: MessageKey; links: { href: string; label: MessageKey }[] }[] = [
  { label: "nav.groupOutreach", links: [
    { href: "/app", label: "nav.overview" },
    { href: "/app/analytics", label: "nav.analytics" },
    { href: "/app/unibox", label: "nav.unibox" },
    { href: "/app/campaigns", label: "nav.campaigns" },
    { href: "/app/templates", label: "nav.templates" },
    { href: "/app/mailboxes", label: "nav.mailboxes" },
    { href: "/app/deliverability", label: "nav.deliverability" },
  ] },
  { label: "nav.groupAudience", links: [
    { href: "/app/contacts", label: "nav.contacts" },
    { href: "/app/segments", label: "nav.segments" },
    { href: "/app/deals", label: "nav.deals" },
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
  // Independent reads run together; each one is a round trip to the database.
  const [{ data: security }, brand, t, { count: unread }, { count: alerts }] = await Promise.all([
    supabase.from("workspace_security").select("require_two_factor").eq("organization_id", org.id).maybeSingle(),
    getWorkspaceBranding(supabase, org.id),
    getT(),
    supabase.from("threads").select("id", { count: "exact", head: true }).eq("organization_id", org.id).eq("status", "open").eq("is_unread", true),
    supabase.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", user.id).eq("organization_id", org.id).is("read_at", null),
  ]);
  const alertCount = alerts ?? 0;
  const bell = (
    <Link href="/app/notifications" title={t("nt.title")} className="relative grid size-8 place-items-center rounded-md text-slate-500 hover:bg-slate-200/70 hover:text-slate-800">
      <Bell aria-hidden="true" className="size-4" />
      <span className="sr-only">{alertCount > 0 ? t("nt.unreadN", { n: alertCount }) : t("nt.title")}</span>
      {alertCount > 0 && (
        <span aria-hidden="true" className="absolute -top-0.5 -right-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-sky-600 px-1 font-mono text-[10px] leading-none font-medium text-white">
          {alertCount > 99 ? "99+" : alertCount}
        </span>
      )}
    </Link>
  );
  const { data: aal } = security?.require_two_factor ? await supabase.auth.mfa.getAuthenticatorAssuranceLevel() : { data: null };
  const gate = twoFactorGate({ required: !!security?.require_two_factor, currentLevel: aal?.currentLevel, nextLevel: aal?.nextLevel });
  const links = brand
    ? [
        { href: brand.support_url, label: t("nav.support") },
        { href: brand.privacy_url, label: t("nav.privacy") },
        { href: brand.terms_url, label: t("nav.terms") },
      ].filter((l): l is { href: string; label: string } => !!l.href)
    : [];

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

  const sections = nav.map((section) => ({
    label: t(section.label),
    links: section.links
      .filter(({ href }) => canManage || href !== "/app/settings/audit")
      .map(({ href, label }) => ({ href, label: t(label), count: href === "/app/unibox" ? unread ?? 0 : undefined })),
  }));
  const email = user.email ?? "";

  return (
    <div className="flex min-h-screen flex-col bg-white md:flex-row">
      <a href="#workspace-content"
        className="sr-only z-50 rounded-md bg-sky-700 px-4 py-2 text-sm font-medium text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
        {t("nav.skipToContent")}
      </a>
      <aside className="flex shrink-0 flex-col border-b border-[var(--sidebar-border)] bg-[var(--sidebar)] md:sticky md:top-0 md:h-dvh md:w-60 md:border-r md:border-b-0">
        <div className="flex h-12 shrink-0 items-center gap-3 px-4 md:h-14">
          {brand ? (
            <Link
              href="/app"
              className="flex min-w-0 items-center gap-2 border-l-[3px] pl-2 text-[15px] font-semibold"
              style={{ borderLeftColor: HEX_RE.test(brand.accent_color) ? brand.accent_color : undefined }}
            >
              {brand.logo_url && (
                // eslint-disable-next-line @next/next/no-img-element -- the logo is an arbitrary https host, not an optimizable local asset
                <img src={brand.logo_url} alt="" referrerPolicy="no-referrer" className="h-6 w-auto" />
              )}
              <span className="truncate">{brand.brand_name}</span>
            </Link>
          ) : (
            <Link href="/app" className="flex w-fit items-center gap-2 text-[15px] font-semibold tracking-tight text-slate-900">
              <Send aria-hidden="true" strokeWidth={2.25} className="size-[18px] -rotate-12 fill-slate-900" />
              Demail
            </Link>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-2 md:hidden">
            {bell}
            <LocaleSwitch />
            <form action={signOut}>
              <button type="submit" title={t("nav.signout")} className="grid size-8 place-items-center rounded-md text-slate-500 hover:bg-slate-200/70">
                <LogOut aria-hidden="true" className="size-4" />
                <span className="sr-only">{t("nav.signout")}</span>
              </button>
            </form>
          </div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-2 px-3 pb-3 md:gap-4 md:overflow-y-auto">
          <WorkspaceSwitcher
            action={switchOrg}
            current={org.id}
            direct={direct.map((o) => ({ id: o.id, name: o.name }))}
            agencies={agencies.map(({ agency, clients }) => ({ id: agency.id, label: t("nav.clients", { name: agency.name }), clients: clients.map((o) => ({ id: o.id, name: o.name })) }))}
            label={t("nav.workspace")}
            go={t("nav.go")}
          />
          <WorkspaceNavigation label={t("nav.navigation")} sections={sections} />
          {brand && (links.length > 0 || !brand.hide_powered_by) && (
            <div className="mt-auto flex flex-col gap-1 px-2.5 text-[11px] text-slate-500">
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
        </div>
        <div className="hidden shrink-0 items-center gap-2.5 border-t border-[var(--sidebar-border)] px-4 py-3 md:flex">
          <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full bg-slate-200 text-[11px] font-semibold text-slate-600 uppercase">
            {email.slice(0, 2)}
          </span>
          <span className="min-w-0 flex-1 truncate text-[12px] text-slate-600" title={email}>{email}</span>
          <form action={signOut}>
            <button type="submit" title={t("nav.signout")} className="grid size-7 place-items-center rounded-md text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-sky-600">
              <LogOut aria-hidden="true" className="size-4" />
              <span className="sr-only">{t("nav.signout")}</span>
            </button>
          </form>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 hidden h-14 shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white/90 px-4 backdrop-blur sm:px-6 md:flex lg:px-8">
          <CurrentSection sections={sections} workspace={org.name} />
          <div className="flex shrink-0 items-center gap-3">
            {bell}
            <LocaleSwitch />
            <form action={signOut} className="md:hidden">
              <button type="submit" title={t("nav.signout")} className="grid size-8 place-items-center rounded-md text-slate-500 hover:bg-slate-100">
                <LogOut aria-hidden="true" className="size-4" />
                <span className="sr-only">{t("nav.signout")}</span>
              </button>
            </form>
          </div>
        </header>
        <main id="workspace-content" tabIndex={-1} className="min-w-0 flex-1 px-4 py-6 focus:outline-none sm:px-6 lg:px-8">
          <div className="w-full">
            {!canWrite && gate === "ok" && <p className="mb-4 rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-[13px] text-sky-800">{t("ro.banner")}</p>}
            {gate === "ok" ? children : <MfaPanel mode={gate} />}
          </div>
        </main>
      </div>
    </div>
  );
}
