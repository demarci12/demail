import { z } from "zod";
import { placeholders } from "./copy-check";

export const reviewFields = "id, name, subject, body_plain, body_html, campaign_step_variants(id, label, subject, body_plain, active)";
const copyRows = z.array(z.object({
  id: z.string(), name: z.string().nullable(), subject: z.string().nullable(),
  body_plain: z.string().nullable(), body_html: z.string().nullable(),
  campaign_step_variants: z.array(z.object({
    id: z.string(), label: z.string(), subject: z.string(), body_plain: z.string(), active: z.boolean(),
  })),
}));

// Every email plus its nested variants is fetched together. An incomplete read must never look clean.
export function reviewCopy(result: { data: unknown; error: unknown; count: number | null }) {
  if (result.error || result.count === null) return null;
  const parsed = copyRows.safeParse(result.data);
  if (!parsed.success || parsed.data.length !== result.count) return null;
  return parsed.data.map(({ campaign_step_variants, ...step }) => ({
    ...step, variants: campaign_step_variants.filter(v => v.active).sort((a, b) => a.label.localeCompare(b.label)),
  }));
}

export function reviewPlaceholders(steps: NonNullable<ReturnType<typeof reviewCopy>>) {
  const found = new Set<string>();
  for (const step of steps) {
    for (const copy of [step, ...step.variants]) {
      for (const blank of placeholders(copy.subject, copy.body_plain)) found.add(blank);
    }
  }
  return [...found];
}

// A long sequence often repeats the same merge fields across many steps and variants.
// Cache within this review only, preserving per-variant output and limiting concurrent RPCs.
export async function reviewMergeFields<T extends { fields: string[] }, R>(
  checks: T[], read: (fields: string[]) => PromiseLike<R[] | null>,
) {
  const sets = new Map<string, string[]>();
  const keys = checks.map(({ fields }) => {
    const names = [...new Set(fields)].sort();
    const key = JSON.stringify(names);
    if (names.length) sets.set(key, names);
    return key;
  });
  const unique = [...sets.keys()];
  const loaded = new Map<string, R[]>([["[]", []]]);
  for (let offset = 0; offset < unique.length; offset += 5) {
    const group = unique.slice(offset, offset + 5);
    const rows = await Promise.all(group.map(key => read(sets.get(key)!)));
    for (const [index, result] of rows.entries()) {
      if (!Array.isArray(result)) return null;
      loaded.set(group[index], result);
    }
  }
  return checks.map((check, i) => ({ ...check, rows: loaded.get(keys[i])! }));
}
