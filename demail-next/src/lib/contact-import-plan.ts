import type { ImportRow } from "./csv";

export type ImportProgress = {
  stale?: boolean; id: string; next_batch: number; label_id: string | null;
  created: number; updated: number; skipped: number; blocked: number; tagged: number;
};

const encoder = new TextEncoder();
export const BATCH_BYTES = 400_000;
export async function fingerprint(input: Uint8Array<ArrayBuffer> | string) {
  const digest = await crypto.subtle.digest("SHA-256", typeof input === "string" ? encoder.encode(input) : input);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

// Keep requests bounded by their actual UTF-8 size, even for wide spreadsheets.
function split(rows: ImportRow[] | string[], kind: "block" | "contacts") {
  const batches: string[] = [];
  let cells: string[] = [];
  let size = 0;
  const flush = () => {
    batches.push('{"kind":"' + kind + '","rows":[' + cells.join(",") + "]}");
    cells = [];
    size = 0;
  };
  for (const row of rows) {
    const cell = JSON.stringify(row);
    const length = encoder.encode(cell).length + 1;
    if (length > BATCH_BYTES - 40) throw new RangeError("row");
    if (cells.length >= 500 || size + length > BATCH_BYTES - 40) flush();
    cells.push(cell);
    size += length;
  }
  if (cells.length) flush();
  return batches;
}

export async function planImport(block: string[], rows: ImportRow[]) {
  const blocks = split(block,"block");
  const batches = [...blocks, ...split(rows,"contacts")];
  if (!batches.length || batches.length > 5000) throw new RangeError("batches");
  const hashes: string[] = [];
  for (const body of batches) hashes.push(await fingerprint(body));
  return { batches, hashes, blocks: blocks.length };
}

export async function continueImport(
  start: ImportProgress, batches: string[], paused: () => boolean,
  apply: (index: number, body: string) => Promise<ImportProgress>, report: (progress: ImportProgress) => void,
) {
  let current = start;
  report(current);
  while (current.next_batch < batches.length && !paused()) {
    const next = await apply(current.next_batch, batches[current.next_batch]);
    if (next.id !== start.id || next.next_batch <= current.next_batch || next.next_batch > batches.length) {
      throw new Error("Invalid checkpoint");
    }
    current = next;
    report(current);
  }
  return current;
}
