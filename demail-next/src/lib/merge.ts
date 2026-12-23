// Merge fields: {{first_name}}, {{company|your company}} or an imported column as it was named, {{Job title}}. Plain lookup and replace, no eval.
export const TOKEN = /\{\{\s*([\p{L}\p{N}_][^{}|\n]{0,99}?)\s*(?:\|([^{}]*))?\}\}/gu;
export const MERGE_FIELDS = ["first_name", "last_name", "company", "email", "phone"] as const;
// {{First Name}} or {{Company}} means the built-in field; any other name is a custom field and must match exactly.
const canonical = (name: string) => {
  const plain = name.toLowerCase().replace(/[\s-]+/g, "_");
  return (MERGE_FIELDS as readonly string[]).includes(plain) ? plain : name;
};
export type MergeData = Record<string, string | null | undefined>;
export type RenderResult = { ok: true; text: string } | { ok: false; missing: string[] };
export const SAMPLE_CONTACT: MergeData = {
  email: "alex@example.com",
  first_name: "Alex",
  last_name: "Rivera",
  company: "Example Co",
  phone: "+1 555 0100",
};
type ContactLike = {
  email: string;
  first_name: string | null;
  last_name: string | null;
  company: string | null;
  phone: string | null;
  custom_fields: unknown;
};
// Builds the lookup table for one contact, with custom fields as extra keys.
export function contactData(c: ContactLike): MergeData {
  const data: MergeData = {};
  if (c.custom_fields && typeof c.custom_fields === "object" && !Array.isArray(c.custom_fields)) {
    for (const [k, v] of Object.entries(c.custom_fields)) if (typeof v === "string") data[k] = v;
  }
  return { ...data, email: c.email, first_name: c.first_name, last_name: c.last_name, company: c.company, phone: c.phone };
}
// Names of the custom fields found on some contacts, most used first, as they can be written in an email.
export function customFieldNames(contacts: { custom_fields: unknown }[], skip: readonly string[] = [], max = 12): string[] {
  const uses = new Map<string, number>();
  for (const { custom_fields } of contacts) {
    if (!custom_fields || typeof custom_fields !== "object" || Array.isArray(custom_fields)) continue;
    for (const [name, value] of Object.entries(custom_fields)) {
      if (typeof value !== "string" || !value.trim() || skip.includes(name) || (MERGE_FIELDS as readonly string[]).includes(name)) continue;
      if (requiredFields(`{{${name}}}`)[0] === name) uses.set(name, (uses.get(name) ?? 0) + 1);
    }
  }
  return [...uses].sort((a, b) => b[1] - a[1]).slice(0, max).map(([name]) => name);
}
// A field that is empty and has no fallback is an error, so a blank is never sent.
export function renderTemplate(template: string, data: MergeData, escape: (value: string) => string = (v) => v): RenderResult {
  const missing = new Set<string>();
  const text = template.replace(TOKEN, (_all, typed: string, fallback: string | undefined) => {
    const name = canonical(typed);
    const raw = Object.hasOwn(data, name) ? data[name] : null;
    const value = raw?.trim();
    if (value) return escape(value);
    if (fallback !== undefined) return escape(fallback.trim());
    missing.add(name);
    return "";
  });
  return missing.size > 0 ? { ok: false, missing: [...missing] } : { ok: true, text };
}
// Names of tokens with no fallback, in first-seen order; these must hold a value for every contact.
export function requiredFields(template: string): string[] {
  const names = new Set<string>();
  for (const m of template.matchAll(TOKEN)) if (m[2] === undefined) names.add(canonical(m[1]));
  return [...names];
}
export function requiredEmailFields(...templates: (string | null)[]): string[] {
  return [...new Set(templates.flatMap((template) => requiredFields(template ?? "")))];
}
export function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export function renderEmailPreview(subjectTemplate: string, bodyTemplate: string, data: MergeData, htmlTemplate?: string | null) {
  const subject = renderTemplate(subjectTemplate, data);
  const body = renderTemplate(bodyTemplate, data);
  const html = htmlTemplate ? renderTemplate(htmlTemplate, data, escapeHtml) : null;
  const missing = [...new Set([subject, body, html].flatMap((part) => part && !part.ok ? part.missing : []))];
  return { subject: subject.ok ? subject.text : null, body: body.ok ? body.text : null, missing };
}
