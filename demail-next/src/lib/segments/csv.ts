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
  const names = custom ? [...new Set(rows.flatMap((r) => Object.keys(customOf(r))))].slice(0, MAX_CUSTOM) : [];
  names.sort((a, b) => Number(a === OPENING_LINE_FIELD) - Number(b === OPENING_LINE_FIELD));
  const cell = (v: unknown) => (v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));
  const header = names.map((name) => ((EXPORT_COLUMNS as readonly string[]).includes(name) ? `${name}_custom` : name));
  return Papa.unparse(
    { fields: [...EXPORT_COLUMNS, ...header], data: rows.map((r) => [...EXPORT_COLUMNS.map((c) => cell(r[c])), ...names.map((name) => cell(customOf(r)[name]))]) },
    { escapeFormulae: true, newline: "\r\n", delimiter },
  );
}
