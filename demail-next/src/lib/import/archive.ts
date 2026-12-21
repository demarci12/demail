// Reads a workspace export in the browser. The file is untrusted: every size is capped and enforced while inflating, and checksums are verified.
import { Inflate } from "fflate";
import Papa from "papaparse";
import { z } from "zod";
import { EXPORT_TABLES } from "@/lib/export/workspace";

export type ArchiveError = "not_export" | "damaged" | "version" | "too_large";
export class ArchiveFailure extends Error {
  constructor(readonly code: ArchiveError) {
    super(code);
  }
}
const fail = (code: ArchiveError): never => {
  throw new ArchiveFailure(code);
};

export const LIMITS = { file: 1024 * 1024 * 1024, entries: 500, directory: 1024 * 1024, manifest: 1024 * 1024, table: 100 * 1024 * 1024, total: 200 * 1024 * 1024 };

// Tables an import reads and the most rows it takes from each; everything else in the file is never unpacked.
export const IMPORT_TABLES = {
  suppressed_recipients: 500_000,
  suppressed_domains: 50_000,
  contacts: 200_000,
  labels: 5_000,
  contact_labels: 1_000_000,
  email_templates: 5_000,
  campaigns: 2_000,
  campaign_steps: 50_000,
  campaign_step_variants: 100_000,
  segments: 2_000,
  pipelines: 500,
  pipeline_stages: 5_000,
  deals: 100_000,
  deal_tasks: 200_000,
} as const;
export type ImportTable = keyof typeof IMPORT_TABLES;
export type RawRow = Record<string, string | null>;
// complete is false when the export says so, or when the rows found do not match what it promised.
export type TableData = { rows: RawRow[]; complete: boolean };
export type Archive = { workspace: string; exportedAt: string; tables: Record<ImportTable, TableData> };

const manifestSchema = z.object({
  format: z.literal("demail-workspace-export"),
  version: z.number(),
  workspace: z.object({ name: z.string().max(500) }),
  exported_at: z.string().max(40),
  files: z.array(z.object({ file: z.string().max(200).nullable(), table: z.string().max(100), rows: z.number().int().min(0), status: z.enum(["complete", "partial", "unavailable"]) })).max(LIMITS.entries),
});

type Entry = { name: string; method: number; crc: number; packed: number; size: number; offset: number };
const read = async (file: Blob, from: number, to: number) => new Uint8Array(await file.slice(from, to).arrayBuffer());
const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

// The central directory at the end of the ZIP lists every file; ZIP64, encrypted and repeated entries are refused.
async function directory(file: Blob): Promise<Map<string, Entry>> {
  const tail = await read(file, Math.max(0, file.size - 65_557), file.size);
  const tailView = view(tail);
  let end = tail.length - 22;
  while (end >= 0 && tailView.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) return fail(tail.length >= 4 && tailView.getUint32(0, true) === 0x04034b50 || file.size > 65_557 ? "damaged" : "not_export");
  const count = tailView.getUint16(end + 10, true);
  const size = tailView.getUint32(end + 12, true);
  const offset = tailView.getUint32(end + 16, true);
  if (count > LIMITS.entries || size > LIMITS.directory) return fail("too_large");
  if (offset + size > file.size) return fail("damaged");
  const bytes = await read(file, offset, offset + size);
  const v = view(bytes);
  const entries = new Map<string, Entry>();
  let at = 0;
  for (let i = 0; i < count; i++) {
    if (at + 46 > bytes.length || v.getUint32(at, true) !== 0x02014b50) return fail("damaged");
    const nameLength = v.getUint16(at + 28, true);
    const next = at + 46 + nameLength + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
    if (next > bytes.length) return fail("damaged");
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    const entry = { name, method: v.getUint16(at + 10, true), crc: v.getUint32(at + 16, true), packed: v.getUint32(at + 20, true), size: v.getUint32(at + 24, true), offset: v.getUint32(at + 42, true) };
    if (entries.has(name) || v.getUint16(at + 8, true) & 1 || (entry.method !== 0 && entry.method !== 8)) return fail("damaged");
    entries.set(name, entry);
    at = next;
  }
  return entries;
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

async function unpack(file: Blob, entry: Entry, limit: number): Promise<string> {
  if (entry.size > limit || entry.packed > limit) return fail("too_large");
  const head = await read(file, entry.offset, entry.offset + 30);
  if (head.length < 30 || view(head).getUint32(0, true) !== 0x04034b50) return fail("damaged");
  const start = entry.offset + 30 + view(head).getUint16(26, true) + view(head).getUint16(28, true);
  if (start + entry.packed > file.size) return fail("damaged");
  const out = new Uint8Array(entry.size);
  let written = 0;
  let crc = 0xffffffff;
  const take = (chunk: Uint8Array) => {
    // The size the directory promised is the ceiling, whatever the data inflates to.
    if (written + chunk.length > out.length) return fail("damaged");
    out.set(chunk, written);
    written += chunk.length;
    for (let i = 0; i < chunk.length; i++) crc = CRC[(crc ^ chunk[i]) & 0xff] ^ (crc >>> 8);
  };
  const STEP = 16 * 1024;
  let finished = entry.method === 0;
  const inflate = new Inflate((chunk, final) => {
    take(chunk);
    if (final) finished = true;
  });
  try {
    for (let at = 0; at < entry.packed; at += STEP * 64) {
      const block = await read(file, start + at, start + Math.min(entry.packed, at + STEP * 64));
      if (entry.method === 0) take(block);
      else for (let i = 0; i < block.length; i += STEP) inflate.push(block.subarray(i, i + STEP), at + i + STEP >= entry.packed);
    }
  } catch (error) {
    if (error instanceof ArchiveFailure) throw error;
    return fail("damaged");
  }
  if (!finished || written !== entry.size || (crc ^ 0xffffffff) >>> 0 !== entry.crc) return fail("damaged");
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(out);
  } catch {
    return fail("damaged");
  }
}

// The exact inverse of the export's formula guard: it only prefixes cells that this pattern matches.
const GUARDED = /^'(?=[=+\-@\t\r].*$)/;
function parseTable(table: ImportTable, text: string): { rows: RawRow[]; clean: boolean } {
  const { data } = Papa.parse<string[]>(text, { delimiter: ",", newline: "\r\n", skipEmptyLines: true, preview: IMPORT_TABLES[table] + 2 });
  const [header, ...body] = data;
  const columns = EXPORT_TABLES.find((t) => t.table === table)!.columns;
  if (!header || header.length > 200) return fail("damaged");
  if (body.length > IMPORT_TABLES[table]) return fail("too_large");
  const index = columns.map((column) => [column, header.indexOf(column)] as const);
  const rows = body.filter((cells) => cells.length === header.length).map((cells) =>
    Object.fromEntries(index.map(([column, i]) => [column, i < 0 || cells[i] === "" ? null : cells[i].replace(GUARDED, "")])));
  return { rows, clean: rows.length === body.length };
}

export async function readArchive(file: Blob): Promise<Archive> {
  if (file.size > LIMITS.file) return fail("too_large");
  if (file.size < 22) return fail("not_export");
  const entries = await directory(file);
  const manifestEntry = entries.get("manifest.json");
  if (!manifestEntry) return fail("not_export");
  let raw: unknown;
  try {
    raw = JSON.parse(await unpack(file, manifestEntry, LIMITS.manifest));
  } catch (error) {
    if (error instanceof ArchiveFailure) throw error;
    return fail("damaged");
  }
  if ((raw as { format?: unknown } | null)?.format !== "demail-workspace-export") return fail("not_export");
  if ((raw as { version?: unknown }).version !== 1) return fail("version");
  const parsed = manifestSchema.safeParse(raw);
  if (!parsed.success) return fail("damaged");
  const manifest = parsed.data;

  const tables = {} as Record<ImportTable, TableData>;
  let left = LIMITS.total;
  for (const table of Object.keys(IMPORT_TABLES) as ImportTable[]) {
    const listed = manifest.files.filter((f) => f.table === table);
    const entry = entries.get(`${table}.csv`);
    if (listed.length !== 1 || !entry) {
      if (listed.some((f) => f.status !== "unavailable")) return fail("damaged");
      tables[table] = { rows: [], complete: false };
      continue;
    }
    const { rows, clean } = parseTable(table, await unpack(file, entry, Math.min(LIMITS.table, left)));
    left -= entry.size;
    tables[table] = { rows, complete: clean && listed[0].status === "complete" && listed[0].rows === rows.length };
  }
  return { workspace: manifest.workspace.name, exportedAt: manifest.exported_at, tables };
}
