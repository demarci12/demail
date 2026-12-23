import Papa from "papaparse";

export const LEAD_COLUMNS = ["name", "category", "address", "website", "email", "email_status", "phone", "owner_name", "linkedin", "facebook", "instagram", "score", "latitude", "longitude"] as const;

// escapeFormulae quotes any cell that starts with = + - @ tab or CR, so a spreadsheet never runs scraped text as a formula.
export function leadsToCsv(rows: Record<string, unknown>[], delimiter = ","): string {
  const cell = (r: Record<string, unknown>, c: string) => {
    const socials = (r.socials ?? {}) as Record<string, string>;
    const v = c === "linkedin" || c === "facebook" || c === "instagram" ? socials[c] : r[c];
    return v === null || v === undefined ? "" : String(v);
  };
  return Papa.unparse({ fields: [...LEAD_COLUMNS], data: rows.map((r) => LEAD_COLUMNS.map((c) => cell(r, c))) }, { escapeFormulae: true, newline: "\r\n", delimiter });
}
