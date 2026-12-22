// Fills public.overture_places with one country's businesses from the newest Overture Maps release.
// Needs the duckdb command line tool, NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.
//   node scripts/import-overture.mjs --dry-run      reads the newest release and prints counts, writes nothing
//   node scripts/import-overture.mjs                imports the newest release
//   node scripts/import-overture.mjs 2026-12-16.0   imports that release; Overture keeps only the last two online
import { execFileSync } from "node:child_process";
import { createReadStream, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { createClient } from "@supabase/supabase-js";

const COUNTRY = "HU";
const BOX = { west: 16.1, south: 45.7, east: 22.95, north: 48.6 };
const BATCH = 1000;
const MIN_CONFIDENCE = 0.5;

const dryRun = process.argv.includes("--dry-run");
const release = process.argv.slice(2).find((a) => a !== "--dry-run") ?? (await newestRelease());
if (!/^\d{4}-\d{2}-\d{2}\.\d+$/.test(release)) throw new Error("Give the Overture release like 2026-12-16.0, or leave it out for the newest");

const dir = mkdtempSync(path.join(tmpdir(), "overture-"));
const file = path.join(dir, "places.ndjson");
const sql = `
install httpfs; load httpfs; set s3_region = 'us-west-2';
copy (
  select id,
    left(trim(names.primary), 200) as name,
    left(taxonomy.primary, 120) as category,
    taxonomy.hierarchy as hierarchy,
    left(nullif(concat_ws(', ', addresses[1].freeform, concat_ws(' ', addresses[1].postcode, addresses[1].locality)), ''), 300) as address,
    (bbox.ymin + bbox.ymax) / 2 as latitude,
    (bbox.xmin + bbox.xmax) / 2 as longitude,
    case when length(websites[1]) <= 500 then websites[1] end as website,
    case when length(phones[1]) <= 40 then phones[1] end as phone,
    case when length(emails[1]) <= 320 and emails[1] like '%_@_%._%' then lower(trim(emails[1])) end as email,
    '${release}' as release
  from read_parquet('s3://overturemaps-us-west-2/release/${release}/theme=places/type=place/*')
  where bbox.xmin between ${BOX.west} and ${BOX.east} and bbox.ymin between ${BOX.south} and ${BOX.north}
    and addresses[1].country = '${COUNTRY}'
    and confidence >= ${MIN_CONFIDENCE}
    and coalesce(operating_status, 'open') = 'open'
    and taxonomy.primary is not null and trim(names.primary) <> ''
) to '${file}' (format json);`;

try {
  execFileSync("duckdb", ["-c", sql], { stdio: ["ignore", "inherit", "inherit"] });
  const count = { rows: 0, website: 0, email: 0, phone: 0 };
  const lines = () => createInterface({ input: createReadStream(file), crlfDelay: Infinity });
  for await (const line of lines()) {
    const row = JSON.parse(line);
    count.rows++;
    for (const key of ["website", "email", "phone"]) if (row[key]) count[key]++;
  }
  console.log(release, count);
  if (!dryRun) await store(lines(), count.rows);
} finally {
  rmSync(dir, { recursive: true, force: true });
}

async function newestRelease() {
  const res = await fetch("https://overturemaps-us-west-2.s3.amazonaws.com/?list-type=2&prefix=release/&delimiter=/");
  if (!res.ok) throw new Error(`Overture's release list answered HTTP ${res.status}`);
  const names = [...(await res.text()).matchAll(/<Prefix>release\/(\d{4}-\d{2}-\d{2}\.\d+)\/<\/Prefix>/g)].map((m) => m[1]).sort();
  if (!names.length) throw new Error("No Overture release found");
  return names.at(-1);
}

async function store(rows, total) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY");
  const table = () => createClient(url, key, { auth: { persistSession: false } }).from("overture_places");
  const { count: before, error } = await table().select("id", { count: "exact", head: true });
  if (error) throw new Error(error.message);
  // A half-read release must not replace a good one.
  if (total < Math.max(1000, (before ?? 0) / 2)) throw new Error(`Only ${total} businesses read, ${before} stored. Nothing was changed.`);
  let batch = [];
  const flush = async () => {
    if (!batch.length) return;
    const { error: failed } = await table().upsert(batch, { onConflict: "id" });
    if (failed) throw new Error(failed.message);
    batch = [];
  };
  for await (const line of rows) {
    batch.push(JSON.parse(line));
    if (batch.length === BATCH) await flush();
  }
  await flush();
  // Businesses that left the data go only after every new row is in.
  const { error: stale, count: removed } = await table().delete({ count: "exact" }).neq("release", release);
  if (stale) throw new Error(stale.message);
  console.log(`Stored ${total}, removed ${removed ?? 0} that are no longer listed.`);
}
