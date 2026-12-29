import Papa from "papaparse";
import { OPENING_LINE_FIELD } from "@/lib/research/field";

export const EXPORT_COLUMNS = ["email", "first_name", "last_name", "company", "phone", "subscribed", "verify_status", "created_at", "timezone"] as const;
const MAX_CUSTOM = 200;

const customOf = (row: Record<string, unknown>) => {
  const custom = row.custom_fields;
  return custom && typeof custom === "object" && !Array.isArray(custom) ? (custom as Record<string, unknown>) : {};
};

// escapeFormulae prefixes a quote to any cell that starts with = + - @ tab or CR, so a spreadsheet never runs imported text as a formula.
// With custom, every custom field found gets its own column after the fixed ones, the opening line last.
export function contactsToCsv(rows: Record<string, unknown>[], { custom = false, delimiter = "," }: { custom?: boolean; delimiter?: string } = {}): string {
  return encodeContactPage(rows, custom ? exportFields(rows).names : [], delimiter, true);
}

export function exportFields(rows: Record<string, unknown>[], limit = MAX_CUSTOM) {
  const keys = new Set<string>();
  for (const row of rows) {
    for (const key of Object.keys(customOf(row))) {
      keys.add(key);
      if (keys.size > limit) break;
    }
    if (keys.size > limit) break;
  }
  const names = [...keys].slice(0, limit);
  names.sort((a, b) => Number(a === OPENING_LINE_FIELD) - Number(b === OPENING_LINE_FIELD));
  return { names, truncated: keys.size > limit };
}

export function contactTable(rows: Record<string, unknown>[], names: string[]) {
  const cell = (v: unknown) => (v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));
  const used = new Set<string>(EXPORT_COLUMNS);
  const header = names.map(name => {
    let candidate = name;
    while (used.has(candidate)) candidate += "_custom";
    used.add(candidate);
    return candidate;
  });
  return {
    fields: [...EXPORT_COLUMNS, ...header],
    data: rows.map(row => {
      const custom = customOf(row);
      return [...EXPORT_COLUMNS.map(key => cell(row[key])), ...names.map(name => cell(Object.hasOwn(custom, name) ? custom[name] : null))];
    }),
  };
}

export function encodeContactPage(rows: Record<string, unknown>[], names: string[], delimiter: string, includeHeader: boolean) {
  return Papa.unparse(contactTable(rows, names), { header: includeHeader, escapeFormulae: true, newline: "\r\n", delimiter });
}
