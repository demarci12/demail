import { CampaignControls } from "./campaign-controls";
import { getOrgContext } from "@/lib/org";
import { MfaPanel } from "@/components/mfa-panel";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getT } from "@/lib/i18n/server";
import { saveRequireTwoFactor } from "./actions";

export default async function SecurityPage({ searchParams }: { searchParams: Promise<{ controls?: string }> }) {
  const { supabase, org, role } = await getOrgContext();
  const t = await getT();
  const { data: settings } = await supabase.from("workspace_security").select("require_two_factor").eq("organization_id", org.id).maybeSingle();
  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <p className="text-sm text-slate-600">{t("sec.intro")}</p>
      <CampaignControls notice={(await searchParams).controls} />
      <Card>
        <MfaPanel mode="manage" />
      </Card>
      <Card className="flex flex-col gap-3">
        {role === "owner" ? (
          <form action={saveRequireTwoFactor} className="flex flex-col gap-3">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="require" className="wb-check" defaultChecked={settings?.require_two_factor ?? false} />
              {t("sec.require")}
            </label>
            <p className="text-xs text-slate-500">{t("sec.requireHelp")}</p>
            <div>
              <Button type="submit" variant="secondary">
                {t("sec.save")}
              </Button>
            </div>
          </form>
        ) : (
          <>
            <p className="text-sm">{t("sec.require")}: {settings?.require_two_factor ? "on" : "off"}</p>
            <p className="text-xs text-slate-500">{t("sec.ownersOnly")}</p>
          </>
        )}
      </Card>
    </div>
  );
}
