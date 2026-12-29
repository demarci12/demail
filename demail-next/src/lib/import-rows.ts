import { z } from "zod";
import { validateDisplayName } from "./input";
import { excelDelimiter, forExcel, importEmail, rowsToCsv, mergeDuplicateContacts, readTimezones, type ImportRow } from "./csv";

export const importRow = z.object({
    email: z.string().max(320).optional(),
    first_name: z.string().max(200).optional(),
    last_name: z.string().max(200).optional(),
    company: z.string().max(200).optional(),
    phone: z.string().max(200).optional(),
    timezone: z.string().max(200).optional(),
    custom: z.record(z.string().max(100), z.string().max(1000)).optional(),
  });

export function normalizeImportRows(rows: ImportRow[]) {
  return mergeDuplicateContacts(readTimezones(rows).rows.map((row) => ({
    ...row,
    first_name: validateDisplayName(row.first_name, "person", true) || undefined,
    last_name: validateDisplayName(row.last_name, "person", true) || undefined,
  })));
}

export function partitionImport(rows: ImportRow[]) {
  const valid: ImportRow[] = [];
  const rejected: { row: ImportRow; reason: "invalid_email" | "field_too_long" }[] = [];
  for (const row of rows) {
    if (!importEmail(row.email)) rejected.push({ row, reason: "invalid_email" });
    else if (!importRow.safeParse(row).success) rejected.push({ row, reason: "field_too_long" });
    else valid.push(row);
  }
  return { valid, rejected };
}

// Only mapped fields are included. Never copy ignored columns or opted-out rows.
export function rejectionReport(rejected: ReturnType<typeof partitionImport>["rejected"], locale: string) {
  return forExcel(rowsToCsv(["reason","email","first_name","last_name","company","phone","timezone","custom"],
    rejected.map(({ row, reason }) => ({ ...row, reason })), true, excelDelimiter(locale)));
}
