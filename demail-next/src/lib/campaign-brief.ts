import { z } from "zod";
import { campaignTemplates, type TemplateEmail } from "./campaign-templates";
import { copyIssues, placeholders } from "./copy-check";
import { renderEmailPreview, SAMPLE_CONTACT } from "./merge";

const slot = /\[[^\[\]\n]+\]/gu;
export function briefFields(emails: TemplateEmail[]) {
  return [...new Set(emails.flatMap(e => [e.subject, e.body].flatMap(text =>
    text.replace(/\{\{[^{}]*\}\}/g, "").match(slot) ?? [])))];
}

// Replace literal bracketed blanks in one pass. Leave merge tags and fallback text intact.
export function fillBrief(emails: TemplateEmail[], answers: Map<string, string>) {
  const fill = (text: string) => text.replace(/\{\{[^{}]*\}\}|\[[^\[\]\n]+\]/gu,
    token => token.startsWith("[") ? answers.get(token) ?? token : token);
  return emails.map(e => ({ ...e, subject: fill(e.subject), body: fill(e.body) }));
}

export const briefValue = z.string().trim().min(1).max(240)
  .refine(text => !/[\[\]{}\r\n]/u.test(text) && !placeholders(text).length, "Use finished text without brackets, merge tags or line breaks");

const input = z.strictObject({
  campaign_id: z.uuid().optional(),
  locale: z.enum(["en", "hu"]),
  goal: z.enum(["meeting", "intro", "followup"]),
  answers: z.array(z.strictObject({ field: z.string().min(1).max(80), value: briefValue })).max(12).optional(),
});
function starter({ locale, goal }: z.infer<typeof input>) {
  return campaignTemplates(locale).find(t => t.id === goal)!.emails;
}

export const campaignBrief = input.superRefine((request, ctx) => {
  const available = new Set(briefFields(starter(request)));
  request.answers?.forEach(({ field }, index) => {
    if (!available.delete(field)) ctx.addIssue({ code: "custom", path: ["answers", index, "field"], message: "Use each exact field from this template only once" });
  });
});

export function planCampaignSequence(request: z.infer<typeof campaignBrief>) {
  const templates = starter(request);
  const fields = briefFields(templates);
  const answers = new Map(request.answers?.map(({ field, value }) => [field, value]));
  const missing = fields.filter(f => !answers.has(f));
  const emails = fillBrief(templates, answers);
  const previews = emails.map(({ subject, body, waitDays }, i) => ({
    wait_days: waitDays,
    ...renderEmailPreview(subject, body, SAMPLE_CONTACT),
    checks: copyIssues({ subject, body, first: !i }),
  }));
  const ready = !missing.length && previews.every(e => !e.missing.length && !e.checks.some(c => c.kind === "code" || c.kind === "placeholder"));
  const steps: ({ type: "email"; step: { subject: string; body_plain: string } } |
    { type: "wait"; step: { amount: number; unit: "days" } })[] = [];
  if (ready) {
    for (const { subject, body, waitDays } of emails) {
      if (waitDays) steps.push({ type: "wait", step: { amount: waitDays, unit: "days" } });
      steps.push({ type: "email", step: { subject, body_plain: body } });
    }
  }
  return {
    goal: request.goal, locale: request.locale, fields, missing,
    sample_previews: previews, steps,
    status: ready ? "review_copy" : "needs_input",
    next_action: ready ? "verify_copy_and_claims" : "complete_brief",
    requires_human_launch_approval: true,
  };
}
