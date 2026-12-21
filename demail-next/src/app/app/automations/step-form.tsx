"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { useT } from "@/lib/i18n/client";
import type { MessageKey } from "@/lib/i18n";

type Opt = { id: string; name: string };
export type StepInitial = Record<string, string>;

const ACTIONS: [string, MessageKey][] = [
  ["add_label", "af.a.add_label"],
  ["remove_label", "af.a.remove_label"],
  ["update_field", "af.a.update_field"],
  ["enroll_campaign", "af.a.enroll_campaign"],
  ["stop_enrollment", "af.a.stop_enrollment"],
  ["suppress", "af.a.suppress"],
  ["outgoing_webhook", "af.a.outgoing_webhook"],
  ["notify_members", "af.a.notify_members"],
];
const TESTS: [string, MessageKey][] = [
  ["field_compare", "af.t.field_compare"],
  ["label_has", "af.t.label_has"],
  ["random_split", "af.t.random_split"],
  ["ai_yes_no", "af.t.ai_yes_no"],
];

// One editor for add and edit: the visible fields follow the chosen kind and type.
export function StepForm({ action, labels, campaigns, initial = {}, submitLabel }: { action: (fd: FormData) => Promise<void>; labels: Opt[]; campaigns: Opt[]; initial?: StepInitial; submitLabel: string }) {
  const t = useT();
  const [kind, setKind] = useState(initial.kind ?? "action");
  const [type, setType] = useState(initial.type ?? (kind === "condition" ? "field_compare" : "add_label"));
  const pick = (k: string) => {
    setKind(k);
    setType(k === "condition" ? "field_compare" : "add_label");
  };
  const labelSelect = (
    <Field label={t("af.label")}>
      <Select name="label_id" defaultValue={initial.label_id ?? ""} required>
        <option value="" disabled>
          {t("af.pickLabel")}
        </option>
        {labels.map((l) => (
          <option key={l.id} value={l.id}>
            {l.name}
          </option>
        ))}
      </Select>
    </Field>
  );
  const campaignSelect = (required: boolean) => (
    <Field label={t("af.campaign")}>
      <Select name="campaign_id" defaultValue={initial.campaign_id ?? ""} required={required}>
        <option value="">{required ? t("af.pickCampaign") : t("af.anyCampaign")}</option>
        {campaigns.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </Select>
    </Field>
  );
  return (
    <form action={action} className="flex flex-col gap-3 text-sm">
      <input type="hidden" name="kind" value={kind} />
      <Field label={t("af.step")}>
        <Select value={kind} onChange={(e) => pick(e.target.value)}>
          <option value="action">{t("af.k.action")}</option>
          <option value="condition">{t("af.k.condition")}</option>
          <option value="wait">{t("af.k.wait")}</option>
        </Select>
      </Field>
      {kind !== "wait" && (
        <Field label={kind === "action" ? t("af.action") : t("af.condition")}>
          <Select name="type" value={type} onChange={(e) => setType(e.target.value)}>
            {(kind === "action" ? ACTIONS : TESTS).map(([v, l]) => (
              <option key={v} value={v}>
                {t(l)}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {kind === "wait" && (
        <div className="grid grid-cols-2 gap-2">
          <Field label={t("af.waitFor")}>
            <Input name="amount" type="number" min={1} max={43200} defaultValue={initial.amount ?? "1"} required />
          </Field>
          <Field label={t("af.unit")}>
            <Select name="unit" defaultValue={initial.unit ?? "days"}>
              <option value="minutes">{t("af.u.minutes")}</option>
              <option value="hours">{t("af.u.hours")}</option>
              <option value="days">{t("af.u.days")}</option>
            </Select>
          </Field>
        </div>
      )}
      {(type === "add_label" || type === "remove_label" || type === "label_has") && kind !== "wait" && labelSelect}
      {kind === "action" && type === "update_field" && (
        <div className="grid grid-cols-2 gap-2">
          <Field label={t("af.fieldHint")}>
            <Input name="field" defaultValue={initial.field ?? ""} maxLength={60} required />
          </Field>
          <Field label={t("af.newValue")}>
            <Input name="value" defaultValue={initial.value ?? ""} maxLength={500} />
          </Field>
        </div>
      )}
      {kind === "action" && type === "enroll_campaign" && campaignSelect(true)}
      {kind === "action" && type === "stop_enrollment" && campaignSelect(false)}
      {kind === "action" && type === "suppress" && (
        <Field label={t("af.reason")}>
          <Input name="reason" defaultValue={initial.reason ?? ""} maxLength={200} />
        </Field>
      )}
      {kind === "action" && type === "outgoing_webhook" && (
        <Field label={t("af.note")}>
          <Input name="note" defaultValue={initial.note ?? ""} maxLength={120} />
        </Field>
      )}
      {kind === "action" && type === "notify_members" && (
        <Field label={t("af.message")}>
          <Input name="message" defaultValue={initial.message ?? ""} maxLength={300} required />
        </Field>
      )}
      {kind === "condition" && type === "field_compare" && (
        <div className="grid grid-cols-3 gap-2">
          <Field label={t("af.field")}>
            <Input name="field" defaultValue={initial.field ?? ""} placeholder={t("af.fieldPh")} maxLength={60} required />
          </Field>
          <Field label={t("af.is")}>
            <Select name="op" defaultValue={initial.op ?? "eq"}>
              <option value="eq">{t("af.op.eq")}</option>
              <option value="neq">{t("af.op.neq")}</option>
              <option value="contains">{t("af.op.contains")}</option>
              <option value="empty">{t("af.op.empty")}</option>
              <option value="not_empty">{t("af.op.not_empty")}</option>
            </Select>
          </Field>
          <Field label={t("af.value")}>
            <Input name="value" defaultValue={initial.value ?? ""} maxLength={200} />
          </Field>
        </div>
      )}
      {kind === "condition" && type === "random_split" && (
        <Field label={t("af.percent")}>
          <Input name="percent" type="number" min={1} max={99} defaultValue={initial.percent ?? "50"} required />
        </Field>
      )}
      {kind === "condition" && type === "ai_yes_no" && (
        <Field label={t("af.question")}>
          <Input name="question" defaultValue={initial.question ?? ""} maxLength={300} required />
        </Field>
      )}
      <div>
        <Button type="submit">{submitLabel}</Button>
      </div>
    </form>
  );
}
