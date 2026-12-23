import { canOrder } from "@/lib/sales";
import { billingPath } from "@/lib/outreach-plan";
import { getOrgContext } from "@/lib/org";
import { PageStrip } from "@/components/ui/card";
import { getT } from "@/lib/i18n/server";
import { SettingsTabs } from "./tabs";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const t = await getT();
  const { org, canManage } = await getOrgContext();
  // Grouped from the most personal to the most technical; a divider separates the groups.
  const items = [
    { group: "account", href: "/app/settings/profile", label: t("pf.title") },
    ...(await canOrder() ? [{ group: "workspace", href: billingPath, label: t("sale.title") }] : []),
    { group: "workspace", href: "/app/settings/workspace", label: t("ws2.title") },
    { group: "workspace", href: "/app/settings/members", label: t("nav.members") },
    { group: "workspace", href: "/app/settings/security", label: t("nav.security") },
    { group: "workspace", href: "/app/settings/branding", label: t("br.title") },
    { group: "integrations", href: "/app/settings/ai", label: t("nav.ai") },
    { group: "integrations", href: "/app/settings/crm", label: t("nav.crm") },
    ...(canManage ? [{ group: "integrations", href: "/app/settings/slack", label: t("sl.title") }] : []),
    { group: "integrations", href: "/app/settings/enrichment", label: t("nav.enrichment") },
    { group: "integrations", href: "/app/settings/api", label: t("nav.api") },
    { group: "integrations", href: "/app/settings/webhooks", label: t("nav.webhooks") },
    { group: "system", href: "/app/settings/health", label: t("nav.health") },
    ...(canManage ? [{ group: "system", href: "/app/settings/audit", label: t("nav.audit") }] : []),
    ...(canManage ? [{ group: "system", href: "/app/settings/data", label: t("nav.data") }] : []),
    ...(canManage ? [{ group: "system", href: "/app/settings/move", label: t("mg.title") }] : []),
  ];
  return (
    <div className="-mx-4 -my-6 flex flex-col sm:-mx-6 lg:-mx-8">
      <PageStrip label={t("nav.settings")}>{org.name}</PageStrip>
      <SettingsTabs items={items} />
      <div className="px-4 py-6 sm:px-6 lg:px-8">{children}</div>
    </div>
  );
}
