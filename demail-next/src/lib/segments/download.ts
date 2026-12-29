import { downloadTypes, type DownloadFormat } from "./read-download";
import { contactWorkbook } from "./workbook";
import { forExcel } from "@/lib/csv";
import { encodeContactPage, exportFields, EXPORT_COLUMNS } from "./csv";

type Row = Record<string, unknown>;
const encoder = new TextEncoder();
const PAGE = 500;
const MAX_ROWS = 50_000;
// Bound retained data even for a small number of contacts with large custom fields.
const MAX_BYTES = 24 * 1024 * 1024;

export async function buildContactDownload(
  read: (offset: number, size: number) => Promise<Row[]>,
  format: DownloadFormat, delimiter: string, signal: AbortSignal,
) {
  const rows: Row[] = [];
  let bytes = 0;
  let truncated = false;
  // Fetch one extra record to distinguish an exact limit from an incomplete export.
  pages: for (;;) {
    signal.throwIfAborted();
    const page = await read(rows.length, Math.min(PAGE, MAX_ROWS + 1 - rows.length));
    if (!page.length) break;
    for (const source of page) {
      const row = Object.fromEntries([...EXPORT_COLUMNS, "custom_fields"].map(key => [key, source[key]]));
      bytes += encoder.encode(JSON.stringify(row)).length;
      if (bytes > MAX_BYTES || rows.length === MAX_ROWS) {
        if (!rows.length) throw new Error("Contact exceeds the export size limit");
        truncated = true;
        break pages;
      }
      rows.push(row);
    }
  }

  const fields = format === "json" ? { names: [], truncated: false } : exportFields(rows, format === "xlsx" ? 200 - EXPORT_COLUMNS.length : undefined);
  const partial = truncated || fields.truncated;
  const filename = "contacts" + (partial ? "-partial" : "") + "." + format;
  let offset = 0;
  const body = format === "xlsx" ? contactWorkbook(rows, fields.names, signal) : new ReadableStream<Uint8Array>({
    pull(controller) {
      signal.throwIfAborted();
      const page = rows.slice(offset, offset + PAGE);
      const last = offset + page.length === rows.length;
      let text: string;
      if (format === "json") {
        text = (offset ? "," : "[") + page.map(row => JSON.stringify(row)).join(",") + (last ? "]" : "");
      } else {
        const csv = encodeContactPage(page, fields.names, delimiter, offset === 0);
        text = offset ? "\r\n" + csv : forExcel(csv);
      }
      controller.enqueue(encoder.encode(text));
      offset += page.length;
      if (last) controller.close();
    },
  });
  return new Response(body, {
    headers: {
      "Content-Type": downloadTypes[format] + (format === "xlsx" ? "" : "; charset=utf-8"),
      "Content-Disposition": 'attachment; filename="' + filename + '"',
      "Cache-Control": "private, no-store",
      "X-Export-Rows": String(rows.length),
      "X-Export-Partial": String(partial),
      "X-Export-Fields-Truncated": String(fields.truncated),
    },
  });
}
