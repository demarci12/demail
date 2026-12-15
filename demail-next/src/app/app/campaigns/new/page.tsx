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
      <Card>
        <form action={createCampaign} className="flex flex-col gap-3">
          {error && <Alert>{error}</Alert>}
          <CampaignFields />
          <Button type="submit">{t("cp.create")}</Button>
        </form>
      </Card>
    </PageFrame>
  );
}
