import { describe, expect, test } from "vitest";
import { strToU8, zipSync, type Zippable } from "fflate";
import { rowsToCsv } from "@/lib/csv";
import { EXPORT_TABLES } from "@/lib/export/workspace";
import { ArchiveFailure, IMPORT_TABLES, LIMITS, readArchive, type ImportTable } from "@/lib/import/archive";
import { batches, contactsAllowed, kindsFor, prepare } from "@/lib/import/plan";
import { BATCH_BYTES, ROWS } from "@/lib/import/rows";

type Rows = Partial<Record<ImportTable, Record<string, unknown>[]>>;
const NAMES = Object.keys(IMPORT_TABLES) as ImportTable[];
const ID = "11111111-1111-4111-8111-111111111111";
const id = (n: number) => `22222222-2222-4222-8222-${String(n).padStart(12, "0")}`;
function build(rows: Rows = {}, change: { manifest?: object; files?: Zippable; drop?: ImportTable[] } = {}) {
  const files: Zippable = {};
  const listed = [];
  for (const table of NAMES) {
    if (change.drop?.includes(table)) continue;
    files[`${table}.csv`] = strToU8(`${rowsToCsv(EXPORT_TABLES.find((t) => t.table === table)!.columns, rows[table] ?? [])}\r\n`);
    listed.push({ file: `${table}.csv`, table, rows: rows[table]?.length ?? 0, status: "complete" });
  }
  files["manifest.json"] = strToU8(JSON.stringify({ format: "demail-workspace-export", version: 1, workspace: { name: "W" }, exported_at: "2026-01-01T00:00:00Z", files: listed, ...change.manifest }));
  return zipSync({ ...files, ...change.files });
}
const blob = (bytes: Uint8Array) => new Blob([bytes as Uint8Array<ArrayBuffer>]);
const code = async (bytes: Uint8Array) => {
  try {
    await readArchive(blob(bytes));
  } catch (e) {
    return e instanceof ArchiveFailure ? e.code : e;
  }
  return "read";
};
// Offset of the central directory record of one file.
function record(bytes: Uint8Array, name: string) {
  const v = new DataView(bytes.buffer, bytes.byteOffset);
  let at = v.getUint32(bytes.length - 6, true);
  while (new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + v.getUint16(at + 28, true))) !== name) at += 46 + v.getUint16(at + 28, true) + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  return { v, at };
}

describe("files that are refused", () => {
  test("not an export", async () => {
    expect(await code(new Uint8Array(0))).toBe("not_export");
    expect(await code(strToU8("just some text, not a zip file at all"))).toBe("not_export");
    expect(await code(zipSync({ "a.txt": strToU8("hi") }))).toBe("not_export");
    expect(await code(build({}, { manifest: { format: "other" } }))).toBe("not_export");
  });
  test("another version", async () => expect(await code(build({}, { manifest: { version: 2 } }))).toBe("version"));
  test("cut short or altered", async () => {
    const good = build({ labels: [{ id: ID, name: "x" }] });
    expect(await code(good)).toBe("read");
    expect(await code(good.slice(0, good.length - 40))).toBe("damaged");
    const flipped = good.slice();
    flipped[60] ^= 0xff;
    expect(await code(flipped)).toBe("damaged");
    expect(await code(build({}, { manifest: { files: "x" } }))).toBe("damaged");
  });
  test("a file that unpacks to more than it promises", async () => {
    const bomb = build({}, { files: { "contacts.csv": new Uint8Array(20 * 1024 * 1024) } });
    const { v, at } = record(bomb, "contacts.csv");
    v.setUint32(at + 24, 1000, true);
    expect(await code(bomb)).toBe("damaged");
  });
  test("a file that promises too much is not unpacked", async () => {
    const bytes = build();
    const { v, at } = record(bytes, "contacts.csv");
    v.setUint32(at + 24, LIMITS.table + 1, true);
    expect(await code(bytes)).toBe("too_large");
  });
  test("too many files", async () => {
    const many = Object.fromEntries(Array.from({ length: LIMITS.entries + 1 }, (_, i) => [`x${i}`, new Uint8Array(0)]));
    expect(await code(build({}, { files: many }))).toBe("too_large");
  });
});

describe("contacts and block lists", () => {
  const allowed = async (bytes: Uint8Array) => contactsAllowed(await readArchive(blob(bytes)));
  const files = (status: string, rows = 0) => NAMES.map((table) => ({ file: `${table}.csv`, table, rows: table === "suppressed_recipients" ? rows : 0, status: table === "suppressed_recipients" ? status : "complete" }));
  test("need both lists whole", async () => {
    expect(await allowed(build())).toBe(true);
    expect(await allowed(build({}, { drop: ["suppressed_domains"] }))).toBe(false);
    expect(await allowed(build({}, { manifest: { files: files("partial") } }))).toBe(false);
    expect(await allowed(build({}, { manifest: { files: files("complete", 1) } }))).toBe(false);
  });
  test("a listed but missing file counts as damage", async () => {
    expect(await code(build({}, { drop: ["suppressed_recipients"], manifest: { files: files("complete") } }))).toBe("damaged");
  });
  test("without them the contact batches are gone, other data stays", async () => {
    const a = await readArchive(blob(build({ labels: [{ id: ID, name: "x" }] }, { drop: ["suppressed_domains"] })));
    expect(kindsFor(["contacts"], a).size).toBe(0);
    expect(kindsFor(["contacts", "templates"], a)).toEqual(new Set(["templates"]));
  });
  test("odd details never drop a block, only an address no contact could have does", async () => {
    const a = await readArchive(blob(build({ suppressed_recipients: [
      { id: ID, email: " Stop@X.com ", reason: "r".repeat(900), source: "odd", expires_at: "whenever" }, { id: ID, email: "no address" }, { id: ID, email: "old@x.com", source: "manual", expires_at: "2020-01-01 00:00:00+00" },
    ] })));
    const p = prepare(a, Date.parse("2026-01-01"));
    expect(p.blocked).toMatchObject({ rows: [{ email: "stop@x.com", source: "import", expires_at: null }], skipped: 2 });
  });
  test("a block needs nothing but its address", () => {
    expect(ROWS.blocked.parse({ email: "a@x.com" })).toEqual({ email: "a@x.com", reason: null, source: "import", expires_at: null });
    expect(ROWS.domains.parse({ domain: "x.com" })).toEqual({ domain: "x.com", reason: null });
    expect(ROWS.contacts.parse({ id: ID, email: "a@x.com", custom_fields: {} })).toMatchObject({ subscribed: false, first_name: null });
  });
  test("only a plain true keeps a contact subscribed", async () => {
    const contacts = ["true", "false", "", "yes"].map((subscribed, n) => ({ id: id(n), email: `c${n}@x.com`, custom_fields: {}, subscribed }));
    const p = prepare(await readArchive(blob(build({ contacts }))), 0);
    expect((p.contacts.rows as { subscribed: boolean }[]).map((r) => r.subscribed)).toEqual([true, false, false, false]);
    expect(p.unsubscribed.rows).toHaveLength(3);
  });
});

test("cells with quotes, line breaks and leading signs come back as written", async () => {
  const texts = ["=1+1", "- a\n- b", "a,\"b\"\r\nc", "'plain", "@x", "+36", "árvíztűrő", "-"];
  const rows = texts.map((name, n) => ({ id: id(n), name }));
  const a = await readArchive(blob(build({ labels: rows })));
  expect(a.tables.labels.rows.map((r) => r.name)).toEqual(texts);
});

test("blocks go first and no request is larger than allowed", async () => {
  const contacts = Array.from({ length: 450 }, (_, n) => ({ id: id(n), email: `c${n}@x.com`, custom_fields: n < 20 ? Object.fromEntries(Array.from({ length: 50 }, (_, k) => [`f${k}`, "é".repeat(1900)])) : {}, subscribed: true }));
  const a = await readArchive(blob(build({ contacts, suppressed_recipients: [{ id: ID, email: "s@x.com", source: "manual" }], suppressed_domains: [{ id: ID, domain: "y.com" }], email_templates: [{ id: ID, name: "t", subject: "s", body_plain: "b" }] })));
  const work = batches(prepare(a, 0), kindsFor(["templates", "contacts", "blocks"], a));
  const kinds = work.map((b) => b.kind);
  expect(kinds.slice(0, 2)).toEqual(["blocked", "domains"]);
  expect(kinds.lastIndexOf("domains")).toBeLessThan(kinds.indexOf("contacts"));
  expect(work.filter((b) => b.kind === "contacts").reduce((n, b) => n + b.rows.length, 0)).toBe(450);
  for (const b of work) expect(new TextEncoder().encode(JSON.stringify(b.rows)).length).toBeLessThan(BATCH_BYTES + 1000);
});

test("a segment with an unknown field and a campaign with an empty email are left out", async () => {
  const p = prepare(await readArchive(blob(build({
    segments: [{ id: ID, name: "s", rules: { match: "all", conditions: [{ field: "password", op: "is", value: "x" }] } }],
    campaigns: [{ id: ID, name: "c", stop_on_reply: true, timezone: "UTC", send_days: 62, send_start: "08:00:00", send_end: "18:00:00", unsubscribe_header: true, track_opens: true, track_clicks: true, skip_holidays: false, esp_matching: false, lead_local_time: false }],
    campaign_steps: [{ id: ID, campaign_id: ID, position: 0, type: "email", subject: "", body_plain: "x" }],
  }))), 0);
  expect(p.segments).toMatchObject({ rows: [], skipped: 1 });
  expect(p.campaigns).toMatchObject({ rows: [], skipped: 1 });
});
