import Papa from "papaparse";
import { normalizeTimezone } from "@/lib/timezone";

export const CONTACT_FIELDS = ["email", "first_name", "last_name", "company", "phone", "timezone"] as const;
export type ContactField = (typeof CONTACT_FIELDS)[number];
// A column maps to a core field, to a custom field under its own header, or is ignored.
export type ColumnTarget = ContactField | "custom" | "ignore";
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
      counts.set(char, (counts.get(char) ?? 0) + 1);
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
export function rowsToCsv(columns: readonly string[], rows: Record<string, unknown>[], header = true): string {
  const cell = (value: unknown) => (value === null || value === undefined ? "" : typeof value === "object" ? JSON.stringify(value) : String(value));
  return Papa.unparse(
    { fields: [...columns], data: rows.map((row) => columns.map((column) => cell(row[column]))) },
    { escapeFormulae: true, newline: "\r\n", header },
  );
}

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
  return { headers: parsed.meta.fields ?? [], rows: parsed.data, errors: parsed.errors };
}

export function guessTarget(header: string): ColumnTarget {
  const h = header.trim().toLowerCase();
  for (const field of CONTACT_FIELDS) if (GUESSES[field].includes(h)) return field;
  return "custom";
}

export function applyMapping(rows: Record<string, string>[], mapping: Record<string, ColumnTarget>): ImportRow[] {
  return rows.map((row) => {
    const out: ImportRow = {};
    for (const [header, target] of Object.entries(mapping)) {
      const raw = row[header] ?? "";
      if (!raw.trim() || target === "ignore") continue;
      const value = target === "first_name" || target === "last_name" ? raw : raw.trim();
      if (target === "custom") (out.custom ??= {})[header] = value;
      else out[target] = value;
    }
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

export function mergeDuplicateContacts(rows: ImportRow[]): { rows: ImportRow[]; skipped: number } {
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
