import { SectionLabel } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { cleanText } from "@/lib/input";
import { RULE_INTENTS, RULE_TRIGGERS } from "@/lib/send/rules";
import { getT } from "@/lib/i18n/server";
import { tLabel, type Translate } from "@/lib/i18n";
import { addRule, deleteRule, setRuleEnabled } from "../actions";
import type { Database } from "@/lib/database.types";

type RuleRow = Database["public"]["Tables"]["campaign_rules"]["Row"];
export type RuleTarget = { value: string; label: string };

function describe(r: RuleRow, targets: RuleTarget[], t: Translate) {
  const when =
    r.trigger === "reply_intent"
      ? t("ru.whenIntent", { intents: r.intents.map((i) => tLabel(t, "ru.intent", i)).join(t("ru.or")) })
      : r.trigger === "meeting"
        ? t("ru.whenMeeting")
        : r.url_contains
          ? t("ru.whenClickUrl", { url: cleanText(r.url_contains, 300) })
          : t("ru.whenClick");
  const key = r.target_campaign_id ? `campaign:${r.target_campaign_id}` : `step:${r.target_step_id}`;
  const to = targets.find((x) => x.value === key)?.label ?? t("ru.gone");
  return r.target_campaign_id ? t("ru.moveTo", { when, to }) : t("ru.jumpTo", { when, to });
}

// Subsequences: rules that move a contact on after a reply, a meeting request or a click. Every rule starts off.
export async function RulesCard({ campaignId, rules, targets, moveCounts, aiOn }: { campaignId: string; rules: RuleRow[]; targets: RuleTarget[]; moveCounts: Map<string, Record<string, number>>; aiOn: boolean }) {
  const t = await getT();
  return (
    <section className="border-b border-slate-200 px-4 py-6 sm:px-6 lg:px-8">
      <SectionLabel className="mb-2">{t("ru.title")}</SectionLabel>
      <p className="mb-3 text-xs text-slate-500">
        {t("ru.hint")}
      </p>
      {!aiOn && <p className="mb-3 text-xs text-amber-700">{t("ru.aiOff")}</p>}
      <div className="flex flex-col gap-3">
        {rules.map((r) => {
          const counts = moveCounts.get(r.id) ?? {};
          return (
            <div key={r.id} className="rounded-md border border-slate-200 p-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <p className="font-medium">
                  {cleanText(r.name, 200)} <span className="text-xs font-normal text-slate-500">{r.enabled ? t("ru.on") : t("ru.off")}</span>
                </p>
                <span className="flex gap-1">
                  <form action={setRuleEnabled.bind(null, campaignId, r.id, !r.enabled)}>
                    <Button type="submit" variant="secondary" className="h-7 px-2">
                      {r.enabled ? t("ru.switchOff") : t("ru.switchOn")}
                    </Button>
                  </form>
                  <form action={deleteRule.bind(null, campaignId, r.id)}>
                    <Button type="submit" variant="danger" className="h-7 px-2">
                      {t("cm.delete")}
                    </Button>
                  </form>
                </span>
              </div>
              <p className="mt-1 text-slate-600">{describe(r, targets, t)}</p>
              {Object.keys(counts).length > 0 && (
                <ul className="mt-1 text-xs text-slate-500">
                  {Object.entries(counts).map(([outcome, n]) => (
                    <li key={outcome}>
                      {tLabel(t, "ru.outcome", outcome)}: {n}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
        {rules.length === 0 && <p className="text-sm text-slate-500">{t("ru.none")}</p>}
      </div>
      <form action={addRule.bind(null, campaignId)} className="mt-4 flex flex-col gap-3 border-t border-slate-200 pt-3">
        <h3 className="text-sm font-medium">{t("ru.add")}</h3>
        <Field label={t("sg.name")}>
          <Input name="name" required maxLength={200} />
        </Field>
        <Field label={t("ru.when")}>
          <Select name="trigger" defaultValue="reply_intent">
            {RULE_TRIGGERS.map((x) => (
              <option key={x} value={x}>
                {t(`ru.trigger.${x}`)}
              </option>
            ))}
          </Select>
        </Field>
        <fieldset className="text-sm">
          <legend className="mb-1 text-slate-600">{t("ru.replyTypes")}</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {RULE_INTENTS.map((i) => (
              <label key={i} className="flex items-center gap-2">
                <input type="checkbox" name="intent" value={i} />
                {t(`ru.intent.${i}`)}
              </label>
            ))}
          </div>
        </fieldset>
        <Field label={t("ru.linkContains")}>
          <Input name="url_contains" maxLength={300} />
        </Field>
        <Field label={t("cm.then")}>
          <Select name="target" required defaultValue="">
            <option value="" disabled>
              {t("ru.pick")}
            </option>
            {targets.map((x) => (
              <option key={x.value} value={x.value}>
                {x.label}
              </option>
            ))}
          </Select>
        </Field>
        <Button type="submit" variant="secondary" className="self-start">
          {t("ru.add")}
        </Button>
      </form>
    </section>
  );
}
