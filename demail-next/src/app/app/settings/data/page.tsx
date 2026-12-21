import { redirect } from "next/navigation";
import { Download } from "lucide-react";
import { getOrgContext } from "@/lib/org";
import { buttonClass } from "@/components/ui/button";
import { Alert, Card, SectionLabel } from "@/components/ui/card";
import { getT } from "@/lib/i18n/server";
import { ImportCard } from "./import-card";

const INCLUDED = ["dt.inContacts", "dt.inCampaigns", "dt.inInbox", "dt.inSales", "dt.inForms", "dt.inSettings", "dt.inLog"] as const;
const EXCLUDED = ["dt.exSecrets", "dt.exFiles", "dt.exInternal", "dt.exOthers"] as const;

export default async function DataSettingsPage() {
  const { org, canManage } = await getOrgContext();
  if (!canManage) redirect("/app/settings");
  const t = await getT();
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <p className="text-sm text-slate-600">{t("dt.intro")}</p>
      <Card className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <SectionLabel>{t("dt.included")}</SectionLabel>
          <ul className="list-disc space-y-1 pl-5 text-[13px] text-slate-700">
            {INCLUDED.map((key) => (
              <li key={key}>{t(key)}</li>
            ))}
          </ul>
        </div>
        <div className="flex flex-col gap-2">
          <SectionLabel>{t("dt.excluded")}</SectionLabel>
          <ul className="list-disc space-y-1 pl-5 text-[13px] text-slate-700">
            {EXCLUDED.map((key) => (
              <li key={key}>{t(key)}</li>
            ))}
          </ul>
        </div>
        <Alert tone="info">{t("dt.format")}</Alert>
        <div>
          {/* A plain link: the route streams the ZIP, so the browser downloads it without loading it into the page. */}
          <a href="/app/settings/data/export" download className={buttonClass("primary")}>
            <Download className="h-4 w-4" aria-hidden />
            {t("dt.download")}
          </a>
        </div>
        <p className="text-[12px] text-slate-500">{t("dt.audited")}</p>
      </Card>
      <ImportCard workspace={{ id: org.id, name: org.name }} />
    </div>
  );
}
