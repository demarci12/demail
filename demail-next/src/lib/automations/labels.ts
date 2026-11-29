import type { Node, TriggerType } from "./graph";

export const TRIGGER_LABELS: Record<TriggerType, string> = {
  contact_created: "A contact is created",
  label_added: "A label is added to a contact",
  form_submitted: "A form is submitted",
  reply_received: "A reply is received",
  email_opened: "An email is opened",
  link_clicked: "A link is clicked",
  campaign_completed: "A campaign completes",
  inbound_webhook: "An inbound webhook is called",
};

export function describeNode(n: Node, name: (kind: "label" | "campaign", id: string) => string): string {
  if (n.kind === "wait") return `Wait ${n.minutes % 1440 === 0 ? `${n.minutes / 1440} day(s)` : n.minutes % 60 === 0 ? `${n.minutes / 60} hour(s)` : `${n.minutes} minute(s)`}`;
  if (n.kind === "condition") {
    const t = n.test;
    if (t.type === "field_compare") return `If ${t.field} ${t.op.replace("_", " ")}${t.value ? ` "${t.value}"` : ""}`;
    if (t.type === "label_has") return `If the contact has label ${name("label", t.label_id)}`;
    if (t.type === "random_split") return `Random split, ${t.percent}% yes`;
    return `Ask AI: ${t.question}`;
  }
  const a = n.action;
  switch (a.type) {
    case "add_label":
      return `Add label ${name("label", a.label_id)}`;
    case "remove_label":
      return `Remove label ${name("label", a.label_id)}`;
    case "update_field":
      return `Set ${a.field} to "${a.value}"`;
    case "enroll_campaign":
      return `Enroll in ${name("campaign", a.campaign_id)}`;
    case "stop_enrollment":
      return a.campaign_id ? `Stop enrollment in ${name("campaign", a.campaign_id)}` : "Stop all enrollments";
    case "suppress":
      return "Add to the suppression list";
    case "outgoing_webhook":
      return "Send an outgoing webhook (automation.fired)";
    case "notify_members":
      return `Notify members: ${a.message}`;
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
