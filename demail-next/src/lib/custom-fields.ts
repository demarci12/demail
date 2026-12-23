import { OPENING_LINE_FIELD } from "@/lib/research/field";

export const CUSTOM_PREFIX = "custom:";
const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

// What the contact form shows: the contact's own text fields first, then the ones other contacts have. The opening line has its own card.
export function editableCustomFields(current: unknown, known: readonly string[]): { name: string; value: string }[] {
  const own = record(current);
  const names = Object.keys(own).filter((name) => typeof own[name] === "string" && name !== OPENING_LINE_FIELD);
  return [...names, ...known.filter((name) => !(name in own))].map((name) => ({ name, value: String(own[name] ?? "") }));
}

// Submitted fields over what is stored now: an emptied field is removed, and anything the form did not show stays. Null when a value is too long.
export function applyCustomFields(current: unknown, form: Iterable<[string, unknown]>): Record<string, unknown> | null {
  const next = { ...record(current) };
  for (const [key, raw] of form) {
    if (!key.startsWith(CUSTOM_PREFIX) || typeof raw !== "string") continue;
    const name = key.slice(CUSTOM_PREFIX.length);
    const value = raw.trim();
    if (!name || name.length > 100 || name === OPENING_LINE_FIELD || value.length > 1000) return null;
    if (name in next && typeof next[name] !== "string") continue;
    if (value) next[name] = value;
    else delete next[name];
  }
  return next;
}
