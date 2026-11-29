import type { Test } from "./graph";

export type ContactFacts = { email: string; first_name: string | null; last_name: string | null; company: string | null; phone: string | null; custom_fields: Record<string, unknown> };

export function fieldValue(c: ContactFacts, field: string): string {
  if (field.startsWith("custom.")) {
    const v = c.custom_fields[field.slice(7)];
    return v === null || v === undefined ? "" : String(v);
  }
  return String((c as unknown as Record<string, unknown>)[field] ?? "");
}

// Pure conditions. random_split and ai_yes_no are decided by the caller and passed in as a boolean.
export function evalTest(test: Exclude<Test, { type: "label_has" | "random_split" | "ai_yes_no" }>, c: ContactFacts): boolean {
  const have = fieldValue(c, test.field).trim().toLowerCase();
  const want = (test.value ?? "").trim().toLowerCase();
  switch (test.op) {
    case "eq":
      return have === want;
    case "neq":
      return have !== want;
    case "contains":
      return want !== "" && have.includes(want);
    case "empty":
      return have === "";
    case "not_empty":
      return have !== "";
  }
}

export const randomSplit = (percent: number, rand: () => number = Math.random) => rand() * 100 < percent;

// The per-contact loop guard, mirrored in SQL (automation_dispatch): at most `max` runs of one automation per contact in 24 hours.
export function loopGuardAllows(startedAt: Date[], max: number, now = new Date()): boolean {
  const since = now.getTime() - 24 * 3600_000;
  return startedAt.filter((d) => d.getTime() > since).length < max;
}

export const MAX_STEPS_PER_TICK = 25;
export const MAX_ATTEMPTS = 5;
