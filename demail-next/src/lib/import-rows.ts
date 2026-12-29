import { z } from "zod";
import { validateDisplayName } from "./input";
import { mergeDuplicateContacts, readTimezones, type ImportRow } from "./csv";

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
