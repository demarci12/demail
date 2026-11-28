import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/input";
import type { Rules } from "@/lib/segments/rules";
import { LabelList, RuleFields } from "./rule-fields";
import { saveSegment } from "./actions";
import { getT } from "@/lib/i18n/server";
import type { MessageKey } from "@/lib/i18n";

export async function SegmentForm({
  id,
  name,
  rules,
  campaignId,
  live,
  labels,
  campaigns,
  canManage,
}: {
  id: string | null;
  name: string;
  rules: Rules;
  campaignId: string | null;
  live: boolean;
  labels: { id: string; name: string }[];
  campaigns: { id: string; name: string; status: string }[];
  canManage: boolean;
}) {
  const t = await getT();
  return (
    <Card>
      <form action={saveSegment.bind(null, id)} className="flex flex-col gap-4">
        <fieldset disabled={!canManage} className="flex flex-col gap-4">
          <Field label={t("sg.name")}>
            <Input name="name" defaultValue={name} maxLength={80} required />
          </Field>
          <Field label={t("sg.match")}>
            <Select name="match" defaultValue={rules.match}>
              <option value="all">{t("sg.all")}</option>
              <option value="any">{t("sg.any")}</option>
            </Select>
          </Field>
          <RuleFields conditions={rules.conditions} labels={labels} />
          <LabelList labels={labels} />
          <Field label={t("sg.linked")}>
            <Select name="campaign_id" defaultValue={campaignId ?? ""}>
              <option value="">{t("sg.none")}</option>
              {campaigns.map((c) => (
                <option key={c.id} value={c.id} disabled={c.status === "completed"}>
                  {c.name} ({t(`st.${c.status}` as MessageKey)})
                </option>
              ))}
            </Select>
          </Field>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="live" defaultChecked={live} className="mt-1" />
            <span>
              {t("sg.live")}
            </span>
          </label>
          {canManage ? <Button type="submit">{t("sg.save")}</Button> : <p className="text-sm text-slate-500">{t("sg.ownersOnly")}</p>}
        </fieldset>
      </form>
    </Card>
  );
}
