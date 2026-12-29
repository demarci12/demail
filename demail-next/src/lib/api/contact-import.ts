import type { ContactOrigin } from "@/lib/contact-origin";
import { canonicalJson, requestHash } from "./idempotency";
import { mappingIssue, type DuplicatePolicy, type ColumnTarget, applyMapping, subscriptionColumn, guessTarget, importEmail, leaveOutUnsubscribed, mergeDuplicateContacts, parseCsvText, readTimezones, type ImportRow } from "@/lib/csv";
import { validateDisplayName } from "@/lib/input";
import { ApiError } from "./errors";
import { isUuid } from "./pagination";
import { dbFail, notFound } from "./handler";
import type { ScopedDb } from "./scope";

export function prepareContactCsv(csv: string, selected?: ColumnTarget[], policy?: DuplicatePolicy) {
  const { headers, rows, errors, duplicateHeaders } = parseCsvText(csv);
  const targets = selected ?? headers.map(guessTarget);
  const issue = mappingIssue(headers, targets);
  if (duplicateHeaders || issue === "columns") throw new ApiError(400, "invalid_request", "Provide one target per CSV column and use distinct, non-empty headers.");
  if (issue === "email") throw new ApiError(400, "invalid_request", "Include an email column in the CSV.");
  if (issue) throw new ApiError(400, "invalid_request", "Use one column per contact field. Full names occupy both name fields.");
  if (rows.length === 0 || rows.length > 500) throw new ApiError(400, "invalid_request", "Include 1 to 500 CSV rows per request.");
  if (errors.some((error) => error.type === "Quotes")) throw new ApiError(400, "invalid_request", "Fix the CSV quotation marks before importing.");

  const malformed = new Set(errors.filter((error) => error.type === "FieldMismatch").map((error) => error.row));
  // Explicit mappings cannot silently bypass a recognized opt-out column.
  const columns = headers.map((header, i) => {
    const target = targets[i];
    const mark = subscriptionColumn(header);
    if (mark) {
      if (selected && target !== mark) throw new ApiError(400, "invalid_request", "Keep each subscription column mapped to its original meaning.");
      return mark;
    }
    return target;
  });
  const mapping = Object.fromEntries(headers.map((header, i) => [header, columns[i]]));
  // A malformed duplicate with an opt-out still takes precedence over a valid row.
  const mailable = leaveOutUnsubscribed(rows, mapping);
  const excluded = new Set(rows.filter((_, i) => malformed.has(i)));
  const zones = readTimezones(applyMapping(mailable.rows.filter(row => !excluded.has(row)), mapping));
  const merged = mergeDuplicateContacts(zones.rows, policy);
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
  return { columns, input_rows: rows.length, rows: accepted, unsubscribed: mailable.left.length, invalid, duplicates: merged.skipped, unreadable_timezones: zones.unreadable };
}

type CsvInput = { csv: string; duplicate_policy?: DuplicatePolicy; targets?: ColumnTarget[]; origin?: ContactOrigin };

export function reviewContactCsv(orgId: string, input: CsvInput) {
  const prepared = prepareContactCsv(input.csv, input.targets, input.duplicate_policy);
  const { rows, ...counts } = prepared;
  const preview_id = requestHash("preview_contacts_csv", orgId, canonicalJson({ input, prepared }));
  return { prepared, preview: { ...counts, eligible_before_workspace_checks: rows.length, preview_id } };
}

export function checkedContactCsv(orgId: string, input: CsvInput, previewId?: string) {
  if ((input.targets || input.duplicate_policy) && !previewId) throw new ApiError(400, "invalid_request", "Preview these settings with preview_contacts_csv first.");
  const { prepared, preview } = reviewContactCsv(orgId, input);
  if (previewId && previewId !== preview.preview_id) throw new ApiError(409, "conflict", "The import changed. Run preview_contacts_csv again.");
  return prepared;
}

export async function importContactCsv(db: ScopedDb, prepared: ReturnType<typeof prepareContactCsv>, origin?: ContactOrigin) {
  const { rows, unsubscribed, invalid, duplicates, unreadable_timezones } = prepared;
  if (!rows.length) return { created: 0, updated: 0, suppressed: unsubscribed, invalid, duplicates, unreadable_timezones };
  const { data, error } = await db.importContactBatch(rows, origin);
  if (error || !data?.[0]) dbFail(error ?? {});
  const { created, updated, skipped } = data[0];
  return { created, updated, suppressed: skipped + unsubscribed, invalid, duplicates, unreadable_timezones };
}

// Report committed work only. The browser may have stopped or still be uploading.
export async function getContactImport(db: ScopedDb, id: string) {
  if (!isUuid(id)) notFound("Contact import");
  const { data, error } = await db.contactImportStatus(id);
  if (error) dbFail(error);
  if (!data) notFound("Contact import");
  const total = data.hashes.length;
  return {
    id: data.id, status: data.next_batch === total ? "completed" : "incomplete",
    completed_batches: data.next_batch, total_batches: total, last_checkpoint: data.touched_at,
    created: data.created, updated: data.updated, skipped: data.skipped, blocked: data.blocked, tagged: data.tagged,
  };
}
