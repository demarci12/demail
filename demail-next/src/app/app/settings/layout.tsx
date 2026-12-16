import { getOrgContext } from "@/lib/org";
import { PageStrip } from "@/components/ui/card";
import { getT } from "@/lib/i18n/server";
import { SettingsTabs } from "./tabs";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const t = await getT();
  const { org, canManage } = await getOrgContext();
  const items = [
    { href: "/app/settings/profile", label: t("pf.title") },
    { href: "/app/settings/workspace", label: t("ws2.title") },
    { href: "/app/settings/members", label: t("nav.members") },
    { href: "/app/settings/security", label: t("nav.security") },
    { href: "/app/settings/health", label: t("nav.health") },
    { href: "/app/settings/branding", label: t("br.title") },
    { href: "/app/settings/ai", label: t("nav.ai") },
    { href: "/app/settings/crm", label: t("nav.crm") },
    { href: "/app/settings/enrichment", label: t("nav.enrichment") },
    { href: "/app/settings/api", label: t("nav.api") },
    { href: "/app/settings/webhooks", label: t("nav.webhooks") },
    ...(canManage ? [{ href: "/app/settings/audit", label: t("nav.audit") }] : []),
  ];
  return (
    <div className="-mx-4 -my-6 flex flex-col sm:-mx-6 lg:-mx-8">
      <PageStrip label={t("nav.settings")}>{org.name}</PageStrip>
      <SettingsTabs items={items} />
      <div className="px-4 py-6 sm:px-6 lg:px-8">{children}</div>
    </div>
  );
}
