"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";

type Opt = { id: string; name: string };
export type StepInitial = Record<string, string>;

const ACTIONS: [string, string][] = [
  ["add_label", "Add a label"],
  ["remove_label", "Remove a label"],
  ["update_field", "Update a field"],
  ["enroll_campaign", "Enroll in a campaign"],
  ["stop_enrollment", "Stop enrollment"],
  ["suppress", "Add to suppression"],
  ["outgoing_webhook", "Send an outgoing webhook"],
  ["notify_members", "Notify members"],
];
const TESTS: [string, string][] = [
  ["field_compare", "Compare a field"],
  ["label_has", "Has a label"],
  ["random_split", "Random split"],
  ["ai_yes_no", "Ask AI (yes or no)"],
];

// One editor for add and edit: the visible fields follow the chosen kind and type.
export function StepForm({ action, labels, campaigns, initial = {}, submitLabel }: { action: (fd: FormData) => Promise<void>; labels: Opt[]; campaigns: Opt[]; initial?: StepInitial; submitLabel: string }) {
  const [kind, setKind] = useState(initial.kind ?? "action");
  const [type, setType] = useState(initial.type ?? (kind === "condition" ? "field_compare" : "add_label"));
  const pick = (k: string) => {
    setKind(k);
    setType(k === "condition" ? "field_compare" : "add_label");
  };
  const labelSelect = (
    <Field label="Label">
      <Select name="label_id" defaultValue={initial.label_id ?? ""} required>
        <option value="" disabled>
          Pick a label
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
    <Field label="Campaign">
      <Select name="campaign_id" defaultValue={initial.campaign_id ?? ""} required={required}>
        <option value="">{required ? "Pick a campaign" : "Any campaign"}</option>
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
      <Field label="Step">
        <Select value={kind} onChange={(e) => pick(e.target.value)}>
          <option value="action">Do something</option>
          <option value="condition">Check a condition (yes or no paths)</option>
          <option value="wait">Wait</option>
        </Select>
      </Field>
      {kind !== "wait" && (
        <Field label={kind === "action" ? "Action" : "Condition"}>
          <Select name="type" value={type} onChange={(e) => setType(e.target.value)}>
            {(kind === "action" ? ACTIONS : TESTS).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {kind === "wait" && (
        <div className="grid grid-cols-2 gap-2">
          <Field label="Wait for">
            <Input name="amount" type="number" min={1} max={43200} defaultValue={initial.amount ?? "1"} required />
          </Field>
          <Field label="Unit">
            <Select name="unit" defaultValue={initial.unit ?? "days"}>
              <option value="minutes">minutes</option>
              <option value="hours">hours</option>
              <option value="days">days</option>
            </Select>
          </Field>
        </div>
      )}
      {(type === "add_label" || type === "remove_label" || type === "label_has") && kind !== "wait" && labelSelect}
      {kind === "action" && type === "update_field" && (
        <div className="grid grid-cols-2 gap-2">
          <Field label="Field (first_name, company, custom.key)">
            <Input name="field" defaultValue={initial.field ?? ""} maxLength={60} required />
          </Field>
          <Field label="New value">
            <Input name="value" defaultValue={initial.value ?? ""} maxLength={500} />
          </Field>
        </div>
      )}
      {kind === "action" && type === "enroll_campaign" && campaignSelect(true)}
      {kind === "action" && type === "stop_enrollment" && campaignSelect(false)}
      {kind === "action" && type === "suppress" && (
        <Field label="Reason (optional)">
          <Input name="reason" defaultValue={initial.reason ?? ""} maxLength={200} />
        </Field>
      )}
      {kind === "action" && type === "outgoing_webhook" && (
        <Field label="Note sent with the event (optional)">
          <Input name="note" defaultValue={initial.note ?? ""} maxLength={120} />
        </Field>
      )}
      {kind === "action" && type === "notify_members" && (
        <Field label="Message">
          <Input name="message" defaultValue={initial.message ?? ""} maxLength={300} required />
        </Field>
      )}
      {kind === "condition" && type === "field_compare" && (
        <div className="grid grid-cols-3 gap-2">
          <Field label="Field">
            <Input name="field" defaultValue={initial.field ?? ""} placeholder="company or custom.key" maxLength={60} required />
          </Field>
          <Field label="Is">
            <Select name="op" defaultValue={initial.op ?? "eq"}>
              <option value="eq">equal to</option>
              <option value="neq">not equal to</option>
              <option value="contains">containing</option>
              <option value="empty">empty</option>
              <option value="not_empty">not empty</option>
            </Select>
          </Field>
          <Field label="Value">
            <Input name="value" defaultValue={initial.value ?? ""} maxLength={200} />
          </Field>
        </div>
      )}
      {kind === "condition" && type === "random_split" && (
        <Field label="Percent that take the yes path (1 to 99)">
          <Input name="percent" type="number" min={1} max={99} defaultValue={initial.percent ?? "50"} required />
        </Field>
      )}
      {kind === "condition" && type === "ai_yes_no" && (
        <Field label="Question about the contact (needs AI turned on in Settings)">
          <Input name="question" defaultValue={initial.question ?? ""} maxLength={300} required />
        </Field>
      )}
      <div>
        <Button type="submit">{submitLabel}</Button>
      </div>
    </form>
  );
}
