import { readSheet, sheetToTable } from "@/lib/xlsx";
import { unzipSync, strFromU8 } from "fflate";
import { beforeEach, expect, test, vi } from "vitest";
import { GET } from "@/app/app/contacts/export/route";
import { buildContactDownload } from "@/lib/segments/download";
import { readDownload } from "@/lib/segments/read-download";
import { parseCsvText } from "@/lib/csv";

const db = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn(), confirmed: true }));
vi.mock("@/lib/org", () => ({ getOrgContext: () => ({ org: { id: "org" }, confirmed: db.confirmed, supabase: db }) }));
vi.mock("@/lib/i18n/server", () => ({ getLocale: () => "en" }));
const url = "https://app.example.org/app/contacts/export";
const id = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const signal = new AbortController().signal;
const query = (search = "") => GET(new Request(url+search));
const contact = { email: "hello@example.org", company: "=2+3", internal: "secret", custom_fields: { company: "one", company_custom: "two" } };
function chain(data: unknown, error = false) {
  return {
    select() { return this; }, in: vi.fn().mockReturnThis(), range() { return this; }, eq: vi.fn().mockReturnThis(),
    abortSignal: vi.fn().mockReturnThis(), maybeSingle() { return this; }, data, error,
  };
}
beforeEach(() => {
  db.confirmed = true;
  db.rpc.mockReset();
  db.from.mockReset();
});

test("export requires confirmation and refuses invalid or repeated filters before reading", async () => {
  db.confirmed = false;
  expect((await query()).status).toBe(403);
  db.confirmed = true;
  for (const search of ["?label=no","?segment=", "?company=%20","?verify=bad","?format=pdf","?q=a&q=b","?extra=1"]) {
    expect((await query(search)).status).toBe(400);
  }
  expect(db.rpc).not.toHaveBeenCalled();
});
test("a missing or invalid saved segment never falls back to all contacts", async () => {
  db.from.mockReturnValueOnce(chain(null,true)).mockReturnValueOnce(chain(null)).mockReturnValueOnce(chain({ rules: {} }));
  for (const status of [500,404,400]) expect((await query("?segment="+id)).status).toBe(status);
  expect(db.rpc).not.toHaveBeenCalled();
});
test("JSON keeps custom fields and uses both workspace filters without leaking internal columns", async () => {
  const rules = { match: "all", conditions: [{ field: "company", op: "equals", value: "Team" }] };
  const lookup = chain({ rules });
  db.from.mockReturnValue(lookup);
  db.rpc.mockReturnValueOnce(chain([contact])).mockReturnValueOnce(chain([]));
  const result = await readDownload(await query("?format=json&segment="+id+"&subscribed=no&q=hello"),"json");
  expect(lookup.eq).toHaveBeenCalledWith("organization_id","org");
  expect(db.rpc).toHaveBeenCalledWith("contacts_search", { p_org: "org", p_q: "hello", p_rules: rules,
    p_extra: { match: "all", conditions: [{ field: "subscribed", op: "is", value: "false" }] } });
  expect(result).toMatchObject({ filename: "contacts.json", count: 1, partial: false });
  expect(JSON.parse(await result.blob.text())).toEqual([{ email: contact.email, company: contact.company, custom_fields: contact.custom_fields }]);
});
test("CSV has one safe header, distinct custom names and Excel-safe values across pages", async () => {
  db.rpc.mockReturnValueOnce(chain(Array(500).fill(contact))).mockReturnValueOnce(chain([{ email: "last@example.org", custom_fields: { later: "yes" } }])).mockReturnValueOnce(chain([]));
  const result = await readDownload(await query(),"csv");
  expect(result).toMatchObject({ filename: "contacts.csv", count: 501, partial: false });
  const { rows, errors } = parseCsvText(await result.blob.text());
  expect(errors).toEqual([]);
  expect(rows).toHaveLength(501);
  expect(rows[0]).toMatchObject({ company: "'=2+3", company_custom: "one", company_custom_custom: "two" });
  expect(rows[500]).toMatchObject({ email: "last@example.org", later: "yes" });
});
test("database failure on a later page produces an error instead of a partial download", async () => {
  db.rpc.mockReturnValueOnce(chain([contact])).mockReturnValueOnce(chain(null,true));
  const response = await query();
  expect(response.status).toBe(500);
  await expect(readDownload(response,"csv")).rejects.toThrow("Invalid");
});
test.each([50000,50001])("row cap is explicit at %i input rows", async total => {
  const response = await buildContactDownload(async (offset,size) =>
    Array.from({ length: Math.min(total-offset,size) },(_,i) => ({ email: (i+offset)+"@example.org" })), "json", ",", signal);
  const result = await readDownload(response,"json");
  expect(result.partial).toBe(total > 50000);
  expect(result.filename).toBe(total > 50000 ? "contacts-partial.json" : "contacts.json");
  expect(result.count).toBe(50000);
  expect(JSON.parse(await result.blob.text()).at(-1)).toEqual({ email: "49999@example.org" });
});
test("custom-field overflow marks CSV partial while JSON retains all values", async () => {
  const custom_fields = Object.fromEntries(Array.from({ length: 201 }, (_,i) => ["field"+i,i]));
  const read = async (offset: number) => offset ? [] : [{ custom_fields }];
  const csv = await buildContactDownload(read,"csv",",",signal);
  expect(csv.headers.get("x-export-fields-truncated")).toBe("true");
  expect(await readDownload(csv,"csv")).toMatchObject({ partial: true, filename: "contacts-partial.csv" });
  const json = await readDownload(await buildContactDownload(read,"json",",",signal),"json");
  expect(JSON.parse(await json.blob.text())).toEqual([{ custom_fields }]);
});
test("cancel stops subsequent pages and interrupts response encoding", async () => {
  const controller = new AbortController();
  const read = vi.fn(async () => { controller.abort(); return [contact]; });
  await expect(buildContactDownload(read,"csv",",",controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  expect(read).toHaveBeenCalledOnce();
  const second = new AbortController();
  const response = await buildContactDownload(async offset => offset ? [] : Array(501).fill(contact),"csv",",",second.signal);
  second.abort();
  await expect(response.blob()).rejects.toMatchObject({ name: "AbortError" });
});
test("zero is a valid count but absent metadata, HTML, and empty downloads fail", async () => {
  const response = await buildContactDownload(async () => [],"json",",",signal);
  expect(await readDownload(response,"json")).toMatchObject({ count: 0, partial: false });
  const headers = new Headers(response.headers);
  await expect(readDownload(new Response("", { headers }),"json")).rejects.toThrow("Empty");
  await expect(readDownload(new Response("<html>", { headers: { "content-type": "text/html" } }),"csv")).rejects.toThrow();
  headers.delete("x-export-rows");
  await expect(readDownload(new Response("[]", { headers }),"json")).rejects.toThrow();
});

test("a single oversized contact fails before returning any successful download", async () => {
  const oversized = { custom_fields: { text: "x".repeat(24 * 1024 * 1024) } };
  await expect(buildContactDownload(async () => [oversized], "json", ",", signal)).rejects.toThrow("size limit");
});

test("Excel keeps literal formulas, Unicode, leading zeros and columns after Z across pages", async () => {
  const values = Object.fromEntries(Array.from({ length: 30 }, (_,i) => ["field"+i,"00"+i]));
  const row = { ...contact, first_name: "Ági & <Anna> _x000A_\nNext", custom_fields: values };
  db.rpc.mockReturnValueOnce(chain(Array(251).fill(row))).mockReturnValueOnce(chain([]));
  const result = await readDownload(await query("?format=xlsx"),"xlsx");
  expect(result).toMatchObject({ filename: "contacts.xlsx", count: 251, partial: false });
  const bytes = new Uint8Array(await result.blob.arrayBuffer());
  const files = unzipSync(bytes);
  expect(strFromU8(files["xl/worksheets/sheet1.xml"])).not.toContain("<f>");
  const { rows } = sheetToTable(readSheet(bytes));
  expect(rows).toHaveLength(251);
  expect(rows[250]).toMatchObject({ first_name: row.first_name, company: "=2+3", field29: "0029" });
});
test("Excel refuses to silently truncate oversized cell values", async () => {
  const response = await buildContactDownload(async offset => offset ? [] : [{ custom_fields: { text: "a".repeat(32768) } }],"xlsx",",",signal);
  await expect(response.blob()).rejects.toThrow("Excel limit");
});

test("stale workspace and empty or malformed selections never default to everyone", async () => {
  for (const selection of ["","wrong", Array(51).fill(id).join(",")]) {
    expect((await GET(new Request(url, { headers: { "x-export-selection": selection } }))).status).toBe(400);
  }
  expect((await GET(new Request(url, { headers: { "x-export-workspace": "other" } }))).status).toBe(409);
  expect(db.rpc).not.toHaveBeenCalled();
});
test("selected IDs are deduplicated and filtered, and a disappeared result fails the download", async () => {
  const page = chain([contact]);
  db.rpc.mockReturnValueOnce(page).mockReturnValue(chain([]));
  const selected = () => GET(new Request(url+"?company=Team", { headers: {
    "x-export-workspace": "org", "x-export-selection": id+","+id.toUpperCase(),
  } }));
  expect((await selected()).status).toBe(200);
  expect(page.in).toHaveBeenCalledWith("id",[id]);
  expect(db.rpc).toHaveBeenCalledWith("contacts_search",expect.objectContaining({ p_org: "org", p_rules: expect.objectContaining({ conditions: [expect.objectContaining({ value: "Team" })] }) }));
  expect((await selected()).status).toBe(409);
});
test("deleted exclusion labels never broaden a segment, even when removed during a download", async () => {
  const segment = chain({ rules: { match: "all", conditions: [{ field: "label", op: "not_has", value: id }] } });
  const found = chain([{ id }]);
  const missing = chain([]);
  db.from.mockReturnValueOnce(segment).mockReturnValueOnce(missing);
  expect((await query("?segment="+id)).status).toBe(409);
  expect(missing.eq).toHaveBeenCalledWith("organization_id","org");
  expect(db.rpc).not.toHaveBeenCalled();
  db.from.mockReturnValueOnce(segment).mockReturnValueOnce(found).mockReturnValueOnce(missing);
  db.rpc.mockReturnValueOnce(chain([contact])).mockReturnValue(chain([]));
  expect((await query("?segment="+id)).status).toBe(409);
  db.from.mockReturnValue(found);
  expect((await query("?label="+id)).status).toBe(200);
});
