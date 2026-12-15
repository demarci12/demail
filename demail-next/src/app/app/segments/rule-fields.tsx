import { Input, Select } from "@/components/ui/input";
import { FIELD_LABELS, OPS_FOR, type Condition } from "@/lib/segments/rules";
import { getT } from "@/lib/i18n/server";
import type { MessageKey, Translate } from "@/lib/i18n";

const ROWS = 10;

// Condition rows as plain form fields. Blank rows are ignored on save; a field and operator pair that does not fit is refused.
export async function RuleFields({ conditions, labels }: { conditions: Condition[]; labels: { id: string; name: string }[] }) {
  const t = await getT();
  const rows = [...conditions, ...Array.from({ length: Math.max(0, Math.min(ROWS - conditions.length, 2)) }, () => null)];
  return (
    <div className="flex flex-col gap-2">
      {rows.map((c, i) => (
        <div key={i} className="grid grid-cols-2 gap-2 rounded-md bg-slate-50/70 p-2 sm:grid-cols-[9rem_10rem_1fr] sm:bg-transparent sm:p-0">
          <Select name="field" defaultValue={c?.field ?? ""} aria-label={t("sg.field")}>
            <option value="">{t("sg.field")}</option>
            {Object.keys(FIELD_LABELS).map((k) => (
              <option key={k} value={k}>
                {t(`sg.field.${k}` as MessageKey)}
              </option>
            ))}
          </Select>
          <Select name="op" defaultValue={c?.op ?? "contains"} aria-label={t("sg.operator")}>
            {[...new Set(Object.values(OPS_FOR).flat())].map((o) => (
              <option key={o} value={o}>
                {t(`sg.op.${o}` as MessageKey)}
              </option>
            ))}
          </Select>
          <ValueInput t={t} value={c?.value ?? ""} field={c?.field ?? ""} labels={labels} />
        </div>
      ))}
      <p className="text-[11px] text-slate-500">
        {t("sg.hint")}
      </p>
    </div>
  );
}

// The value box shows what a person types: a label name or subscription word instead of the stored id or boolean.
function ValueInput({ value, field, labels, t }: { value: string; field: string; labels: { id: string; name: string }[]; t: Translate }) {
  const shown = field === "label" ? (labels.find((l) => l.id === value)?.name ?? value) : field === "subscribed" ? (value === "true" ? t("contacts.subscribed") : t("contacts.unsubscribed")) : value;
  return <Input name="value" className="col-span-2 sm:col-span-1" defaultValue={shown} placeholder={t("sg.valueHint")} maxLength={200} list="segment-labels" />;
}

export function LabelList({ labels }: { labels: { id: string; name: string }[] }) {
  return (
    <datalist id="segment-labels">
      {labels.map((l) => (
        <option key={l.id} value={l.name} />
      ))}
    </datalist>
  );
}
