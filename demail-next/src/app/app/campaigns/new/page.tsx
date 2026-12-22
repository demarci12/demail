import Link from "next/link";
import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/org";
import { Alert, Card, PageFrame } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CampaignFields } from "../settings-fields";
import { createCampaign } from "../actions";
import { getT } from "@/lib/i18n/server";
export default async function NewCampaign({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  if (!(await getOrgContext()).canWrite) redirect("/app/campaigns");
  const t = await getT();
  return (
    <PageFrame label={t("cp.new")} back={{ href: "/app/campaigns", text: t("nav.campaigns") }} className="max-w-xl">
      <Link href="/app/campaigns/guided" className="flex items-center justify-between gap-3 rounded-lg border border-sky-200 bg-sky-50/60 px-4 py-3 text-[13px] text-sky-900 hover:bg-sky-50">
        <span>{t("gd.meta")}</span>
        <span className="font-medium">{t("cp.guided")} →</span>
      </Link>
      <Card>
        <form action={createCampaign} className="flex flex-col gap-3">
          {error && <Alert>{error}</Alert>}
          <CampaignFields fold />
          <Button type="submit">{t("cp.create")}</Button>
        </form>
      </Card>
    </PageFrame>
  );
}
