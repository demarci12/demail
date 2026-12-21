import { applyMapping, guessTarget, importEmail, mergeDuplicateContacts, parseCsvText, readTimezones, type ImportRow } from "@/lib/csv";
import { validateDisplayName } from "@/lib/input";
import { ApiError } from "./errors";
import { dbFail } from "./handler";
import type { ScopedDb } from "./scope";

export function prepareContactCsv(csv: string) {
  const { headers, rows, errors } = parseCsvText(csv);
  const targets = headers.map(guessTarget);
  if (!targets.includes("email")) throw new ApiError(400, "invalid_request", "Include an email column in the CSV.");
  const mapped = targets.filter((target) => target !== "custom");
  if (new Set(mapped).size !== mapped.length) throw new ApiError(400, "invalid_request", "Use one column per contact field.");
  if (rows.length === 0 || rows.length > 500) throw new ApiError(400, "invalid_request", "Include 1 to 500 CSV rows per request.");
  if (errors.some((error) => error.type === "Quotes")) throw new ApiError(400, "invalid_request", "Fix the CSV quotation marks before importing.");

  const malformed = new Set(errors.filter((error) => error.type === "FieldMismatch").map((error) => error.row));
  const mapping = Object.fromEntries(headers.map((header, i) => [header, targets[i]]));
  const zones = readTimezones(applyMapping(rows.filter((_, i) => !malformed.has(i)), mapping));
  const merged = mergeDuplicateContacts(zones.rows);
  let invalid = malformed.size;
  const accepted: ImportRow[] = [];
  for (const row of merged.rows) {
    const email = importEmail(row.email);
    if (!email || (row.company?.length ?? 0) > 200 || (row.phone?.length ?? 0) > 200 ||
      Object.entries(row.custom ?? {}).some(([field, value]) => field.length > 100 || value.length > 1000)) {
      invalid++;
      continue;
    }
    accepted.push({
      ...row,
      email,
      first_name: validateDisplayName(row.first_name, "person", true) || undefined,
      last_name: validateDisplayName(row.last_name, "person", true) || undefined,
    });
  }
  return { rows: accepted, invalid, duplicates: merged.skipped, unreadable_timezones: zones.unreadable };
}

export async function importContactCsv(db: ScopedDb, prepared: ReturnType<typeof prepareContactCsv>) {
  const { rows, invalid, duplicates, unreadable_timezones } = prepared;
  if (!rows.length) return { created: 0, updated: 0, suppressed: 0, invalid, duplicates, unreadable_timezones };
  const { data, error } = await db.importContactBatch(rows);
  if (error || !data?.[0]) dbFail(error ?? {});
  const { created, updated, skipped } = data[0];
  return { created, updated, suppressed: skipped, invalid, duplicates, unreadable_timezones };
}
