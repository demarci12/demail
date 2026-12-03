import { z } from "zod";

export const stepSchema = z.object({
  name: z.string().trim().max(200).nullish().transform((v) => v || null),
  subject: z.string().trim().max(500).optional(),
  body_plain: z.string().max(20000).optional(),
  amount: z.coerce.number().int().min(1).max(365).optional(),
  unit: z.enum(["minutes", "hours", "days"]).optional(),
});
const UNIT_SECONDS = { minutes: 60, hours: 3600, days: 86400 } as const;
export function stepFields(type: "email" | "wait", formData: FormData) {
  return parseStepFields(type, {
    name: formData.get("name") ?? undefined,
    subject: formData.get("subject") ?? undefined,
    body_plain: formData.get("body_plain") ?? undefined,
    amount: formData.get("amount") ?? undefined,
    unit: formData.get("unit") ?? undefined,
  });
}

export function parseStepFields(type: "email" | "wait", input: unknown) {
  const p = stepSchema.safeParse(input);
  if (!p.success) return null;
  if (type === "email") {
    if (!p.data.subject?.trim() || !p.data.body_plain?.trim()) return null;
    return { type, name: p.data.name, subject: p.data.subject, body_plain: p.data.body_plain, wait_seconds: null };
  }
  if (!p.data.amount || !p.data.unit) return null;
  return { type, name: p.data.name, subject: null, body_plain: null, wait_seconds: p.data.amount * UNIT_SECONDS[p.data.unit] };
}
