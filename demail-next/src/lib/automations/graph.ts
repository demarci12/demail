import { z } from "zod";

export const TRIGGER_TYPES = ["contact_created", "label_added", "form_submitted", "reply_received", "email_opened", "link_clicked", "campaign_completed", "inbound_webhook"] as const;
export type TriggerType = (typeof TRIGGER_TYPES)[number];
export const INTENT_VALUES = ["interested", "meeting", "question", "not_interested", "unsubscribe", "out_of_office", "referral", "other"] as const;
export const CONTACT_FIELDS = ["email", "first_name", "last_name", "company", "phone"] as const;
export const MAX_NODES = 40;
export const MAX_WAIT_MINUTES = 60 * 24 * 30;

const uuid = z.string().uuid();
const nodeId = z.string().regex(/^[a-z0-9_]{1,24}$/);
const next = nodeId.nullable();
// A field is a contact column or custom.<key>.
const field = z.string().regex(/^(email|first_name|last_name|company|phone|custom\.[a-z0-9_]{1,40})$/);
const text = (max: number) => z.string().trim().min(1).max(max);

const trigger = z.discriminatedUnion("type", [
  z.object({ type: z.literal("contact_created") }).strict(),
  z.object({ type: z.literal("label_added"), label_id: uuid.optional() }).strict(),
  z.object({ type: z.literal("form_submitted"), form_id: uuid.optional() }).strict(),
  z.object({ type: z.literal("reply_received"), intent: z.enum(INTENT_VALUES).optional(), campaign_id: uuid.optional() }).strict(),
  z.object({ type: z.literal("email_opened"), campaign_id: uuid.optional() }).strict(),
  z.object({ type: z.literal("link_clicked"), campaign_id: uuid.optional() }).strict(),
  z.object({ type: z.literal("campaign_completed"), campaign_id: uuid.optional() }).strict(),
  z.object({ type: z.literal("inbound_webhook") }).strict(),
]);

const test = z.discriminatedUnion("type", [
  z.object({ type: z.literal("field_compare"), field, op: z.enum(["eq", "neq", "contains", "empty", "not_empty"]), value: z.string().max(200).optional() }).strict(),
  z.object({ type: z.literal("label_has"), label_id: uuid }).strict(),
  z.object({ type: z.literal("random_split"), percent: z.number().int().min(1).max(99) }).strict(),
  z.object({ type: z.literal("ai_yes_no"), question: text(300) }).strict(),
]);

const action = z.discriminatedUnion("type", [
  z.object({ type: z.literal("add_label"), label_id: uuid }).strict(),
  z.object({ type: z.literal("remove_label"), label_id: uuid }).strict(),
  z.object({ type: z.literal("update_field"), field: z.string().regex(/^(first_name|last_name|company|phone|custom\.[a-z0-9_]{1,40})$/), value: z.string().max(500) }).strict(),
  z.object({ type: z.literal("enroll_campaign"), campaign_id: uuid }).strict(),
  z.object({ type: z.literal("stop_enrollment"), campaign_id: uuid.optional() }).strict(),
  z.object({ type: z.literal("suppress"), reason: text(200).optional() }).strict(),
  z.object({ type: z.literal("outgoing_webhook"), note: text(120).optional() }).strict(),
  z.object({ type: z.literal("notify_members"), message: text(300) }).strict(),
]);

const node = z.discriminatedUnion("kind", [
  z.object({ id: nodeId, kind: z.literal("action"), action, next }).strict(),
  z.object({ id: nodeId, kind: z.literal("wait"), minutes: z.number().int().min(1).max(MAX_WAIT_MINUTES), next }).strict(),
  z.object({ id: nodeId, kind: z.literal("condition"), test, yes: next, no: next }).strict(),
]);

export const graphSchema = z
  .object({ version: z.literal(1), trigger, start: next, nodes: z.array(node).max(MAX_NODES) })
  .strict()
  .superRefine((g, ctx) => {
    const ids = new Set<string>();
    for (const n of g.nodes) {
      if (ids.has(n.id)) ctx.addIssue({ code: "custom", message: `Duplicate step id ${n.id}.` });
      ids.add(n.id);
    }
    const refs = (n: Node) => (n.kind === "condition" ? [n.yes, n.no] : [n.next]);
    if (g.start !== null && !ids.has(g.start)) ctx.addIssue({ code: "custom", message: "The first step does not exist." });
    for (const n of g.nodes) for (const r of refs(n)) if (r !== null && !ids.has(r)) ctx.addIssue({ code: "custom", message: `Step ${n.id} points at a missing step.` });
    // The graph must be acyclic so a run always ends.
    const state = new Map<string, 1 | 2>();
    const byId = new Map(g.nodes.map((n) => [n.id, n]));
    const visit = (id: string): boolean => {
      if (state.get(id) === 2) return false;
      if (state.get(id) === 1) return true;
      state.set(id, 1);
      const n = byId.get(id);
      const loops = n ? refs(n).some((r) => r !== null && visit(r)) : false;
      state.set(id, 2);
      return loops;
    };
    if (g.nodes.some((n) => visit(n.id))) ctx.addIssue({ code: "custom", message: "Steps may not loop back." });
  });

export type Graph = z.infer<typeof graphSchema>;
export type Node = Graph["nodes"][number];
export type Action = z.infer<typeof action>;
export type Test = z.infer<typeof test>;

export function parseGraph(raw: unknown): { ok: true; graph: Graph } | { ok: false; message: string } {
  const r = graphSchema.safeParse(raw);
  if (r.success) return { ok: true, graph: r.data };
  const issue = r.error.issues[0];
  return { ok: false, message: `${issue.path.join(".") || "graph"}: ${issue.message}`.slice(0, 200) };
}

export const emptyGraph = (type: TriggerType): Graph => ({ version: 1, trigger: { type }, start: null, nodes: [] });
