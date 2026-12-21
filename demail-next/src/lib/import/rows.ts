// Row shapes one import request may carry. The browser uses them to build batches and the server checks every row with them again.
import { z } from "zod";
import { importEmail } from "@/lib/csv";
import { cleanText, validateDisplayName } from "@/lib/input";
import { rulesSchema } from "@/lib/segments/rules";
import { normalizeTimezone } from "@/lib/timezone";

// Optional, so a file without the column still counts: a missing reason must never cost a block.
const anything = z.unknown().optional();
const id = z.uuid().transform((v) => v.toLowerCase());
const bool = z.union([z.boolean(), z.enum(["true", "false"]).transform((v) => v === "true")]);
const text = (max: number, multiline = false) => z.string().max(max).transform((v) => v.replaceAll("\u0000", "")).transform((v) => (multiline ? v : v.trim()));
const required = (max: number, multiline = false) => text(max, multiline).refine((v) => v.trim().length > 0);
const optional = (max: number, multiline = false) => text(max, multiline).nullish().transform((v) => v || null);
// Text that cannot be right is dropped, so one odd phone number does not cost the contact.
const lenient = (max: number) => anything.transform((v) => (typeof v === "string" ? cleanText(v, max) || null : null));
const whole = (min: number, max: number) => z.coerce.number().int().min(min).max(max);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((v) => !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v));
const instant = z.string().max(40).refine((v) => /^\d{4}-\d{2}-\d{2}[T ]/.test(v) && !Number.isNaN(Date.parse(v))).transform((v) => new Date(v).toISOString());
const color = z.string().regex(/^#[0-9a-f]{6}$/i).catch("#0284c7");
const json = (v: unknown) => {
  if (typeof v !== "string") return v;
  try {
    return JSON.parse(v) as unknown;
  } catch {
    return undefined;
  }
};
const email = z.string().max(400).transform(importEmail).refine((v) => v.length >= 3);
const names = z.array(required(60)).max(200);

// Only an unreadable address can fail here: any other odd value falls back to the stricter reading, a permanent block.
export const blockedRow = z.object({
  email,
  reason: lenient(300),
  source: z.enum(["unsubscribe", "bounce", "complaint", "manual", "import"]).catch("import"),
  expires_at: instant.nullable().catch(null),
});
export const domainRow = z.object({
  domain: z.string().transform((v) => v.trim().toLowerCase()).refine((v) => v.length >= 3 && v.length <= 253 && !/[@\s]/.test(v)),
  reason: lenient(300),
});
// blocked marks people the file also blocks: that step has already unsubscribed them when this one runs.
export const unsubscribedRow = z.object({ email, blocked: z.boolean().default(false) });
export const labelRow = z.object({ id, name: required(60), color });
export const contactRow = z.object({
  id,
  email,
  first_name: anything.transform((v) => validateDisplayName(v, "person", true) || null),
  last_name: anything.transform((v) => validateDisplayName(v, "person", true) || null),
  company: lenient(200),
  phone: lenient(200),
  timezone: anything.transform((v) => (typeof v === "string" ? normalizeTimezone(v) : null)),
  custom_fields: z.preprocess(json, z.record(z.string().max(100), z.union([z.string().max(2000), z.number(), z.boolean(), z.null()])).refine((v) => Object.keys(v).length <= 200)),
  // Anything but a plain "true" keeps the contact unsubscribed.
  subscribed: anything.transform((v) => v === true || v === "true"),
  invalid: z.boolean().default(false),
  labels: names.default([]),
});
export const templateRow = z.object({ id, name: required(120), category: optional(40), subject: required(500), body_plain: required(20_000, true) });

const variantRow = z.object({ id, label: z.string().regex(/^[B-Z]$/), subject: required(500), body_plain: required(20_000, true), active: bool });
const action = z.enum(["next", "end", "step"]).nullish().transform((v) => v ?? null);
const stepRow = z.object({
  id,
  position: whole(0, 10_000),
  type: z.enum(["email", "wait", "branch"]),
  name: optional(200),
  subject: optional(500),
  body_plain: optional(20_000, true),
  wait_seconds: whole(1, 366 * 86_400).nullish().transform((v) => v ?? null),
  branch_condition: z.enum(["opened", "clicked", "replied", "visited_site", "always"]).nullish().transform((v) => v ?? null),
  branch_path: z.string().min(1).max(300).startsWith("/").nullish().transform((v) => v ?? null),
  yes_action: action,
  yes_step_id: id.nullish().transform((v) => v ?? null),
  no_action: action,
  no_step_id: id.nullish().transform((v) => v ?? null),
  promote_winner: bool.nullish().transform((v) => v ?? false),
  promote_min_sample: whole(30, 100_000).nullish().transform((v) => v ?? 100),
  variants: z.array(variantRow).max(25),
}).refine((s) =>
  s.type === "email" ? !!s.subject && !!s.body_plain?.trim() : s.type === "wait" ? s.wait_seconds !== null : !!s.branch_condition && !!s.yes_action && !!s.no_action);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/).transform((v) => v.slice(0, 5));
export const campaignRow = z.object({
  id,
  name: required(200),
  stop_on_reply: bool,
  daily_limit: whole(1, 1_000_000).nullish().transform((v) => v ?? null),
  timezone: z.string().transform((v) => normalizeTimezone(v) ?? "UTC"),
  send_days: whole(0, 127),
  send_start: time,
  send_end: time,
  unsubscribe_header: bool,
  track_opens: bool,
  track_clicks: bool,
  skip_holidays: bool,
  esp_matching: bool,
  lead_local_time: bool.nullish().transform((v) => v ?? false),
  steps: z.array(stepRow).max(200),
}).refine((c) => c.send_end > c.send_start)
  .refine((c) => new Set(c.steps.map((s) => s.position)).size === c.steps.length && new Set(c.steps.map((s) => s.id)).size === c.steps.length)
  .refine((c) => c.steps.every((s) => new Set(s.variants.map((v) => v.label)).size === s.variants.length));
// label_names turns the file's label ids into names, the only thing two workspaces share.
export const segmentRow = z.object({ id, name: required(80), rules: z.preprocess(json, rulesSchema), label_names: z.record(z.uuid(), required(60)).default({}) });
export const pipelineRow = z.object({
  id,
  name: required(80),
  position: whole(0, 100_000).catch(0),
  stages: z.array(z.object({ id, name: required(60), color, position: whole(0, 100_000).catch(0) })).max(200),
});
export const dealRow = z.object({
  id,
  pipeline: z.object({ id, name: required(80) }),
  stage: z.object({ id, name: required(60) }),
  contact_email: email.nullable().catch(null),
  campaign_id: id.nullish().transform((v) => v ?? null),
  name: required(160),
  value: z.coerce.number().min(0).max(999_999_999_999).nullish().transform((v) => v ?? null),
  currency: z.string().regex(/^[A-Z]{3}$/),
  status: z.enum(["open", "won", "lost"]),
  expected_close_date: day.nullable().catch(null),
  won_at: instant.nullable().catch(null),
  lost_at: instant.nullable().catch(null),
  lost_reason: lenient(500),
  notes: optional(5000, true),
});
export const taskRow = z.object({ id, deal_id: id, title: required(200), due_at: instant.nullable().catch(null), done_at: instant.nullable().catch(null) });

export const ROWS = {
  blocked: blockedRow,
  domains: domainRow,
  unsubscribed: unsubscribedRow,
  labels: labelRow,
  contacts: contactRow,
  templates: templateRow,
  campaigns: campaignRow,
  segments: segmentRow,
  pipelines: pipelineRow,
  deals: dealRow,
  tasks: taskRow,
} as const;
export type Kind = keyof typeof ROWS;
export type Row<K extends Kind> = z.output<(typeof ROWS)[K]>;
export const KINDS = Object.keys(ROWS) as Kind[];
export const BATCH: Record<Kind, number> = { blocked: 200, domains: 200, unsubscribed: 200, labels: 200, contacts: 200, templates: 20, campaigns: 1, segments: 50, pipelines: 10, deals: 100, tasks: 200 };
// Server actions take 1 MB per request; the rest is room for encoding.
export const BATCH_BYTES = 700_000;
export type Counts = { added: number; existing: number; skipped: number };
export const NO_COUNTS: Counts = { added: 0, existing: 0, skipped: 0 };
export const addCounts = (a: Counts, b: Counts): Counts => ({ added: a.added + b.added, existing: a.existing + b.existing, skipped: a.skipped + b.skipped });
