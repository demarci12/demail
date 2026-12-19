import { EMAIL_PATTERN } from "@/lib/csv";
import { cleanLine } from "./draft";
import { FIELD_ALIASES, fieldKey } from "./template";
import type { BlockEntry, SourceLead } from "./types";

const MAX_FIELDS = 60;
function putCustom(custom: Record<string, string>, key: string, value: string) {
  if (key && value && Object.keys(custom).length < MAX_FIELDS) custom[key] = value;
}

// Files a tool's own fields under the names the converted templates use: a "Job Title" column fills title, a "Company Name" column fills company.
export function readFields(core: Pick<SourceLead, "first_name" | "last_name" | "company" | "phone">, custom: Record<string, string>, fields: [string, string][]) {
  for (const [name, value] of [...fields].sort(([a], [b]) => a.localeCompare(b))) {
    const key = fieldKey(name);
    const field = Object.hasOwn(FIELD_ALIASES, key) ? FIELD_ALIASES[key] : key;
    if (!key || !value || field === "email") continue;
    if (Object.hasOwn(core, field)) core[field as keyof typeof core] ||= value;
    else {
      const target = field && !field.includes(":") ? field : key;
      if (!Object.hasOwn(custom, target)) putCustom(custom, target, value);
    }
  }
}

// Removes what Postgres cannot store and bounds the size; line breaks in a personalization stay.
const cleanValue = (v: string) => v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").toWellFormed().slice(0, 5000).trim();

// A row ready for the import, or null when the address is not one.
export function cleanLead(l: SourceLead): SourceLead | null {
  if (!EMAIL_PATTERN.test(l.email) || l.email.length > 320 || cleanLine(l.email, 320) !== l.email) return null;
  return {
    ...l,
    first_name: cleanLine(l.first_name.toWellFormed(), 200),
    last_name: cleanLine(l.last_name.toWellFormed(), 200),
    company: cleanLine(l.company.toWellFormed(), 200),
    phone: cleanLine(l.phone.toWellFormed(), 60),
    custom: Object.fromEntries(Object.entries(l.custom).map(([k, v]) => [k, cleanValue(v)]).filter(([, v]) => v)),
  };
}

// "*.acme.com" and "@acme.com" both block the domain; an entry with a mailbox name blocks that address.
export function cleanBlock(e: BlockEntry): BlockEntry | null {
  const value = e.value.trim().toLowerCase().replace(/^\*?[.@]+/, "");
  if (value.includes("@")) return EMAIL_PATTERN.test(value) && value.length <= 320 ? { value, domain: false } : null;
  return /^[^\s@/:]+\.[^\s@/:.]+$/.test(value) && value.length <= 253 ? { value, domain: true } : null;
}
