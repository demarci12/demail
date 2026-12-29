import Papa from "papaparse";
import { normalizeTimezone } from "@/lib/timezone";

export const CONTACT_FIELDS = ["email", "first_name", "last_name", "company", "phone", "timezone"] as const;
export type ContactField = (typeof CONTACT_FIELDS)[number];
// A column maps to a core field, to a whole name that is split in two, to a custom field under its own header, or is ignored.
export const COLUMN_TARGETS = [...CONTACT_FIELDS, "full_name", "full_name_last", "subscribed", "unsubscribed", "custom", "ignore"] as const;
export type ColumnTarget = (typeof COLUMN_TARGETS)[number];

export function mappingIssue(headers: string[], targets: ColumnTarget[]) {
  if (headers.length !== targets.length || headers.some(h => !h.trim() || h === "__proto__" || h === "__parsed_extra") ||
      new Set(headers).size !== headers.length) return "columns";
  if (!targets.includes("email")) return "email";
  const used = new Set<string>();
  for (const target of targets) {
    if (target === "custom" || target === "ignore" || target === "subscribed" || target === "unsubscribed") continue;
    const fields = target === "full_name" || target === "full_name_last" ? ["first_name", "last_name"] : [target];
    for (const field of fields) {
      if (used.has(field)) return "duplicate";
      used.add(field);
    }
  }
  return null;
}

export type ImportRow = Partial<Record<ContactField, string>> & { custom?: Record<string, string> };

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const GUESSES: Record<ContactField, string[]> = {
  email: ["email", "e-mail", "email address", "mail"],
  first_name: ["first name", "firstname", "first_name", "given name"],
  last_name: ["last name", "lastname", "last_name", "surname", "family name"],
  company: ["company", "organization", "organisation", "company name"],
  phone: ["phone", "phone number", "mobile", "tel", "telephone"],
  timezone: ["timezone", "time zone", "time_zone"],
};

function csvHeader(text: string): { offset: number; delimiter?: string; mixed: boolean } {
  const counts = new Map([[",", 0], [";", 0], ["\t", 0], ["|", 0], ["\x1e", 0], ["\x1f", 0]]);
  let quoted = false;
  let content = false;
  let offset = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"') {
      quoted = !quoted;
    } else if (!quoted && (char === "\n" || char === "\r")) {
      if (content) break;
      for (const delimiter of counts.keys()) counts.set(delimiter, 0);
      offset = i + 1;
    } else if (!quoted && counts.has(char)) {
      counts.set(char, counts.get(char)! + 1);
    } else if (char.trim()) {
      content = true;
    }
  }
  let delimiter: string | undefined;
  let highest = 0;
  let candidates = 0;
  for (const [candidate, count] of counts) {
    if (count > 0) candidates++;
    if (count > highest) {
      delimiter = candidate;
      highest = count;
    }
  }
  return { offset, delimiter, mixed: candidates > 1 };
}

// One CSV block for export: objects become JSON, null becomes empty, and escapeFormulae keeps a spreadsheet from running a cell as a formula.
export function rowsToCsv(columns: readonly string[], rows: Record<string, unknown>[], header = true, delimiter = ","): string {
  const cell = (value: unknown) => (value === null || value === undefined ? "" : typeof value === "object" ? JSON.stringify(value) : String(value));
  return Papa.unparse(
    { fields: [...columns], data: rows.map((row) => columns.map((column) => cell(row[column]))) },
    { escapeFormulae: true, newline: "\r\n", header, delimiter },
  );
}

// For files people open in Excel: the mark makes it read accents as UTF-8, and a Hungarian Excel splits columns at semicolons.
export const excelDelimiter = (locale: string) => (locale === "hu" ? ";" : ",");
export const forExcel = (csv: string) => `\uFEFF${csv}`;

// Excel on a Hungarian (or other Central European) Windows saves CSV as Windows-1250, not UTF-8.
export function decodeCsvBytes(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1250").decode(bytes);
  }
}

export async function readCsvFile(file: Blob): Promise<string> {
  return decodeCsvBytes(new Uint8Array(await file.arrayBuffer()));
}

export async function parseCsv(file: File): Promise<{ headers: string[]; rows: Record<string, string>[] }> {
  const { headers, rows } = parseCsvText(await readCsvFile(file));
  return { headers, rows };
}

export function parseCsvText(text: string) {
  const { offset, delimiter, mixed } = csvHeader(text);
  const input = text.slice(offset);
  const options = {
    delimiter: mixed ? undefined : delimiter,
    header: true,
    skipEmptyLines: true,
    transformHeader: (h: string) => h.trim(),
  };
  let parsed = Papa.parse<Record<string, string>>(input, options);
  if (mixed && parsed.errors.some((error) => error.code === "UndetectableDelimiter")) {
    parsed = Papa.parse<Record<string, string>>(input, { ...options, delimiter });
  }
  return { headers: parsed.meta.fields ?? [], rows: parsed.data, errors: parsed.errors, duplicateHeaders: !!parsed.meta.renamedHeaders };
}

export function guessTarget(header: string): ColumnTarget {
  const h = header.trim().toLowerCase();
  for (const field of CONTACT_FIELDS) if (GUESSES[field].includes(h)) return field;
  return "custom";
}

// What people and other tools call these columns, in English and Hungarian, best match first. Compared without accents, case or punctuation.
const NAMES: [ColumnTarget, string[]][] = [
  ["email", ["email", "e mail", "email address", "e mail address", "email cim", "e mail cim", "work email", "business email", "primary email", "ceges email", "ceges e mail", "mail", "emailcim", "kapcsolattarto email"]],
  ["first_name", ["first name", "firstname", "given name", "keresztnev", "utonev"]],
  ["last_name", ["last name", "lastname", "surname", "family name", "vezeteknev", "csaladnev"]],
  ["company", ["company", "company name", "organization", "organisation", "organization name", "account name", "business name", "ceg", "cegnev", "ceg neve", "vallalkozas", "vallalkozas neve", "munkahely"]],
  ["phone", ["phone", "phone number", "mobile", "mobile phone", "mobile number", "work phone", "tel", "telephone", "telefon", "telefonszam", "telefon szam", "mobil", "mobilszam", "mobiltelefon"]],
  ["timezone", ["timezone", "time zone", "idozona"]],
  ["unsubscribed", ["unsubscribed", "unsubscribed at", "unsubscribe date", "unsubscribe time", "opted out", "opt out", "optout", "opted out of email", "leiratkozott", "leiratkozas", "leiratkozas datuma"]],
  ["subscribed", ["subscribed", "subscription status", "subscription", "email marketing status", "email subscription status", "feliratkozott", "feliratkozva"]],
];
const WHOLE_NAMES: [ColumnTarget, string[]][] = [
  ["full_name_last", ["teljes nev", "nev", "kapcsolattarto", "kapcsolattarto neve"]],
  ["full_name", ["full name", "fullname", "contact name", "name"]],
];
const BUSINESS = /(^|[\s,])(kft|bt|zrt|nyrt|kkt|llc|ltd|inc|gmbh|corp)\.?$/i;
const plain = (header: string) => header.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

const subscriptionColumns = new Map<string, "subscribed" | "unsubscribed">();
for (const [target, names] of NAMES) {
  if (target === "subscribed" || target === "unsubscribed") for (const name of names) subscriptionColumns.set(name, target);
}
export function subscriptionColumn(header: string) {
  return subscriptionColumns.get(plain(header));
}

// First guess for the import screen. Each field gets at most one column, so a second e-mail or phone column is kept as a custom field.
export function guessMapping(headers: string[], rows: Record<string, string>[] = []): Record<string, ColumnTarget> {
  const mapping: Record<string, ColumnTarget> = Object.fromEntries(headers.map((h) => [h, "custom"]));
  const find = (names: string[]) => {
    for (const name of names) {
      const header = headers.find((h) => mapping[h] === "custom" && plain(h) === name);
      if (header !== undefined) return header;
    }
  };
  for (const [target, names] of NAMES) {
    const header = find(names);
    if (header !== undefined) mapping[header] = target;
  }
  // Any opt-out wins, even when a file contains multiple aliases for the same flag.
  for (const h of headers) mapping[h] = subscriptionColumn(h) ?? mapping[h];
  // Written by our own export; they say nothing new about the contact.
  for (const h of headers) if (mapping[h] === "custom" && (h === "verify_status" || h === "created_at")) mapping[h] = "ignore";
  const taken = new Set(Object.values(mapping));
  for (const [target, names] of WHOLE_NAMES) {
    const header = find(names);
    if (header === undefined) continue;
    // A list of businesses often calls the company column just "name".
    if (rows.some((row) => BUSINESS.test((row[header] ?? "").trim()))) {
      if (!taken.has("company")) mapping[header] = "company";
    } else if (!taken.has("first_name") && !taken.has("last_name")) {
      mapping[header] = target;
    }
    break;
  }
  return mapping;
}

const TITLE = /^(dr|prof|ifj|id|özv|mr|mrs|ms)\.?$/i;
// "Kovács Anna" or "Anna Kovacs" in two; "Kovács, Anna" is always last name first. A title stays with the last name.
export function splitName(name: string, lastFirst: boolean): { first_name?: string; last_name?: string } {
  const comma = name.indexOf(",");
  if (comma > 0 && name.slice(comma + 1).trim()) return { first_name: name.slice(comma + 1).trim(), last_name: name.slice(0, comma).trim() };
  const words = name.replace(/,/g, " ").trim().split(/\s+/).filter(Boolean);
  let titles = 0;
  while (titles < words.length - 1 && TITLE.test(words[titles])) titles++;
  const title = words.slice(0, titles);
  const [head, ...rest] = words.slice(titles);
  if (!head) return {};
  // One word after a title is a last name ("Dr. Kovács"); one word alone is what people are called.
  if (!rest.length) return titles ? { last_name: words.join(" ") } : { first_name: head };
  return lastFirst
    ? { first_name: rest.join(" "), last_name: [...title, head].join(" ") }
    : { first_name: head, last_name: [...title, ...rest].join(" ") };
}

const NO = /^(0|n|no|nem|false|hamis|-)$/i;
const LEFT = /unsubscribed|opted[ _-]?out|non[ _-]?subscribed|cleaned|bounced|complained|leiratkozott/i;
const optedOut = (target: ColumnTarget, value: string) =>
  target === "unsubscribed" ? value !== "" && !NO.test(value) : target === "subscribed" && value !== "" && (NO.test(value) || LEFT.test(value));

// Our exports put an apostrophe before cells a spreadsheet could run as a formula, such as "+36 1 234".
const importedCell = (value: string) => value.replace(/^'(?=[=+\-@\t\r])/, "");

// Takes out everyone the file marks as unsubscribed, on any of their rows, so an import never makes them mailable again.
export function leaveOutUnsubscribed(rows: Record<string, string>[], mapping: Record<string, ColumnTarget>): { rows: Record<string, string>[]; left: string[] } {
  const marks = Object.entries(mapping).map(([h, target]) => [h, subscriptionColumn(h) ?? target] as const).filter(([, target]) => target === "subscribed" || target === "unsubscribed");
  if (marks.length === 0) return { rows, left: [] };
  const emails = Object.keys(mapping).filter((header) => mapping[header] === "email");
  const emailOf = (row: Record<string, string>) => importEmail(emails.map((header) => importedCell(row[header] ?? "")).filter((v) => v.trim()).at(-1));
  const out = new Set(rows.filter((row) => marks.some(([header, target]) => optedOut(target, (row[header] ?? "").trim()))).map(emailOf));
  out.delete("");
  return { rows: rows.filter((row) => !out.has(emailOf(row))), left: [...out] };
}

export function applyMapping(rows: Record<string, string>[], mapping: Record<string, ColumnTarget>): ImportRow[] {
  return rows.map((row) => {
    const out: ImportRow = {};
    let whole: ReturnType<typeof splitName> = {};
    for (const [header, target] of Object.entries(mapping)) {
      const raw = importedCell(row[header] ?? "");
      if (!raw.trim() || target === "ignore" || target === "subscribed" || target === "unsubscribed") continue;
      const value = target === "first_name" || target === "last_name" ? raw : raw.trim();
      if (target === "full_name" || target === "full_name_last") whole = splitName(raw, target === "full_name_last");
      else if (target === "custom") (out.custom ??= {})[header] = value;
      else out[target] = value;
    }
    // Separate name columns win over a whole name.
    if (!out.first_name && !out.last_name) Object.assign(out, whole);
    return out;
  });
}

// Unreadable timezones are dropped, never guessed at; the caller shows how many.
export function readTimezones(rows: ImportRow[]): { rows: ImportRow[]; unreadable: number } {
  let unreadable = 0;
  const out = rows.map((row) => {
    if (!row.timezone?.trim()) return row;
    const timezone = normalizeTimezone(row.timezone) ?? undefined;
    if (!timezone) unreadable++;
    return { ...row, timezone };
  });
  return { rows: out, unreadable };
}

export function importEmail(email?: string): string {
  const address = (email ?? "").trim().toLowerCase();
  return address.length <= 320 && EMAIL_PATTERN.test(address) ? address : "";
}

export const DUPLICATE_POLICIES = ["merge", "first", "last"] as const;
export type DuplicatePolicy = (typeof DUPLICATE_POLICIES)[number];

export function mergeDuplicateContacts(rows: ImportRow[], policy: DuplicatePolicy = "merge"): { rows: ImportRow[]; skipped: number } {
  const merged: ImportRow[] = [];
  const byEmail = new Map<string, ImportRow>();
  let skipped = 0;
  for (const row of rows) {
    const email = importEmail(row.email);
    if (!email) {
      merged.push(row);
      continue;
    }
    const first = byEmail.get(email);
    if (!first) {
      const contact = { ...row, email };
      byEmail.set(email, contact);
      merged.push(contact);
      continue;
    }
    skipped++;
    if (policy === "first") continue;
    if (policy === "last") {
      // Replace the whole row without changing the order of distinct addresses.
      for (const key of Object.keys(first) as (keyof ImportRow)[]) delete first[key];
      Object.assign(first, row, { email });
      continue;
    }
    for (const field of CONTACT_FIELDS) {
      if (field !== "email" && row[field]?.trim()) first[field] = row[field];
    }
    if (row.custom) {
      const custom = Object.fromEntries(Object.entries(row.custom).filter(([, value]) => value.trim()));
      if (Object.keys(custom).length) first.custom = { ...first.custom, ...custom };
    }
  }
  return { rows: merged, skipped };
}
