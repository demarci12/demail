import type { MessageKey, Translate } from "@/lib/i18n";
import type { Node, TriggerType } from "./graph";

export const TRIGGER_KEYS: Record<TriggerType, MessageKey> = {
  contact_created: "at.contact_created",
  label_added: "at.label_added",
  form_submitted: "at.form_submitted",
  reply_received: "at.reply_received",
  email_opened: "at.email_opened",
  link_clicked: "at.link_clicked",
  campaign_completed: "at.campaign_completed",
  inbound_webhook: "at.inbound_webhook",
};

const OP_KEYS: Record<string, MessageKey> = { eq: "af.op.eq", neq: "af.op.neq", contains: "af.op.contains", empty: "af.op.empty", not_empty: "af.op.not_empty" };

export function describeNode(n: Node, name: (kind: "label" | "campaign", id: string) => string, t: Translate): string {
  if (n.kind === "wait") {
    if (n.minutes % 1440 === 0) return t("an.waitDays", { n: n.minutes / 1440 });
    if (n.minutes % 60 === 0) return t("an.waitHours", { n: n.minutes / 60 });
    return t("an.waitMinutes", { n: n.minutes });
  }
  if (n.kind === "condition") {
    const c = n.test;
    if (c.type === "field_compare") {
      const op = OP_KEYS[c.op] ? t(OP_KEYS[c.op]) : c.op;
      return c.value ? t("an.ifFieldValue", { field: c.field, op, value: c.value }) : t("an.ifField", { field: c.field, op });
    }
    if (c.type === "label_has") return t("an.ifLabel", { label: name("label", c.label_id) });
    if (c.type === "random_split") return t("an.split", { n: c.percent });
    return t("an.ai", { q: c.question });
  }
  const a = n.action;
  switch (a.type) {
    case "add_label":
      return t("an.addLabel", { label: name("label", a.label_id) });
    case "remove_label":
      return t("an.removeLabel", { label: name("label", a.label_id) });
    case "update_field":
      return t("an.setField", { field: a.field, value: a.value });
    case "enroll_campaign":
      return t("an.enroll", { campaign: name("campaign", a.campaign_id) });
    case "stop_enrollment":
      return a.campaign_id ? t("an.stopIn", { campaign: name("campaign", a.campaign_id) }) : t("an.stopAll");
    case "suppress":
      return t("an.suppress");
    case "outgoing_webhook":
      return t("an.webhook");
    case "notify_members":
      return t("an.notify", { message: a.message });
  }
}

// The editor's initial values for a step.
export function nodeInitial(n: Node): Record<string, string> {
  if (n.kind === "wait") {
    const unit = n.minutes % 1440 === 0 ? "days" : n.minutes % 60 === 0 ? "hours" : "minutes";
    return { kind: "wait", amount: String(n.minutes / (unit === "days" ? 1440 : unit === "hours" ? 60 : 1)), unit };
  }
  const body = n.kind === "action" ? n.action : n.test;
  return { kind: n.kind, ...Object.fromEntries(Object.entries(body).map(([k, v]) => [k, String(v)])) };
}
