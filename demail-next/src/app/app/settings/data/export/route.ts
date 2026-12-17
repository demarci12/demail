import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Zip, ZipDeflate, strToU8 } from "fflate";
import { getOrgContext } from "@/lib/org";
import { recordAudit } from "@/lib/audit";
import { rowsToCsv } from "@/lib/csv";
import { EXCLUDED_COLUMNS, EXCLUDED_TABLES, EXPORT_TABLES, type ExportTable } from "@/lib/export/workspace";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;
const PAGE = 1000;
const line = (block: string) => strToU8(block.endsWith("\r\n") ? block : `${block}\r\n`);

type FileEntry = { file: string | null; table: string; rows: number; status: "complete" | "partial" | "unavailable" };

// The whole workspace as one ZIP of CSV files plus manifest.json, streamed page by page under the caller's own RLS.
export async function GET() {
  const { supabase, user, org, canManage } = await getOrgContext();
  if (!canManage) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  // Some exported tables are not in the hand-written types, so reads go through an untyped client.
  const db = supabase as unknown as SupabaseClient;
  const exportedAt = new Date().toISOString();
  await recordAudit({ orgId: org.id, actor: user.id, action: "workspace.exported", targetType: "organization", targetId: org.id, metadata: { tables: EXPORT_TABLES.length } });

  const queue: Uint8Array[] = [];
  let zipError: Error | null = null;
  const zip = new Zip((err, chunk) => {
    if (err) zipError = err;
    else queue.push(chunk);
  });

  const page = (spec: ExportTable, from: number) => {
    let q = db.from(spec.table).select(spec.columns.join(","));
    const scope = spec.scope ?? "org";
    if (scope === "self") q = q.eq("id", org.id);
    if (scope === "org" || scope === "member") q = q.eq("organization_id", org.id);
    if (scope === "member" || scope === "user") q = q.eq("user_id", user.id);
    for (const column of spec.order) q = q.order(column, { ascending: true });
    return q.range(from, from + PAGE - 1);
  };

  async function* build(): AsyncGenerator<Uint8Array> {
    const files: FileEntry[] = [];
    for (const spec of EXPORT_TABLES) {
      const entry: FileEntry = { file: null, table: spec.table, rows: 0, status: "complete" };
      let file: ZipDeflate | null = null;
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await page(spec, from);
        if (error) {
          entry.status = file ? "partial" : "unavailable";
          break;
        }
        const rows = (data ?? []) as unknown as Record<string, unknown>[];
        if (!file) {
          file = new ZipDeflate(`${spec.table}.csv`, { level: 6 });
          zip.add(file);
          entry.file = `${spec.table}.csv`;
          file.push(line(rowsToCsv(spec.columns, rows)));
        } else if (rows.length) {
          file.push(line(rowsToCsv(spec.columns, rows, false)));
        }
        entry.rows += rows.length;
        if (zipError) throw zipError;
        yield* queue.splice(0);
        if (rows.length < PAGE) break;
      }
      file?.push(new Uint8Array(0), true);
      files.push(entry);
      yield* queue.splice(0);
    }
    const manifest = {
      format: "demail-workspace-export",
      version: 1,
      workspace: { id: org.id, name: org.name },
      exported_at: exportedAt,
      exported_by: user.id,
      files,
      excluded_tables: EXCLUDED_TABLES,
      excluded_columns: EXCLUDED_COLUMNS,
      notes: [
        "CSV files are UTF-8 with a header row and CRLF line endings.",
        "List and object values (custom fields, rules, graphs, answers) are written as JSON text.",
        "A cell that starts with = + - @ or a tab is prefixed with ' so a spreadsheet never runs it as a formula.",
        "Uploaded form files are listed in form_files.csv but the files themselves are not in the archive.",
        "notifications.csv and notification_settings.csv hold only the exporting user's own rows.",
      ],
    };
    const manifestFile = new ZipDeflate("manifest.json", { level: 6 });
    zip.add(manifestFile);
    manifestFile.push(strToU8(JSON.stringify(manifest, null, 2)), true);
    zip.end();
    if (zipError) throw zipError;
    yield* queue.splice(0);
  }

  const chunks = build();
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { value, done } = await chunks.next();
        if (done) controller.close();
        else controller.enqueue(value);
      } catch (err) {
        console.error("workspace export failed", err instanceof Error ? err.name : "unknown");
        controller.error(err);
      }
    },
    async cancel() {
      await chunks.return(undefined);
    },
  });
  const filename = `workspace-export-${exportedAt.slice(0, 10)}.zip`;
  return new Response(stream, {
    headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}
