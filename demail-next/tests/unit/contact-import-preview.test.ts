import Papa from "papaparse";
import { contactOrigin } from "@/lib/contact-origin";
import { expect, test, vi } from "vitest";
import { checkedContactCsv, prepareContactCsv, reviewContactCsv } from "@/lib/api/contact-import";
import { mergeDuplicateContacts, parseCsvText, guessMapping, leaveOutUnsubscribed, mappingIssue, type ColumnTarget } from "@/lib/csv";

test("rejects stale column selections, duplicated fields, invalid headers and missing email before writing", () => {
  expect(mappingIssue(["Email", "Name"], ["email"])).toBe("columns");
  expect(mappingIssue(["Email", "Email"], ["email","ignore"])).toBe("columns");
  expect(mappingIssue(["Email", "__proto__"], ["email","custom"])).toBe("columns");
  expect(mappingIssue(["Email", " "], ["email","ignore"])).toBe("columns");
  expect(mappingIssue(["Name"], ["first_name"])).toBe("email");
  for (const target of ["first_name", "last_name", "full_name_last"] as const) {
    expect(mappingIssue(["Email","Name","Extra"], ["email","full_name",target])).toBe("duplicate");
  }
  expect(() => prepareContactCsv("email,name\na@example.org,Anna",["email"])).toThrow("one target");
  expect(() => prepareContactCsv("email,unsubscribed\na@example.org,yes",["email","ignore"])).toThrow("subscription");
});

test("preview binds exact source, workspace and mapping without returning raw cells", () => {
  const csv = "\uFEFF\n\nAddress,Name,City,Cíty,Notes\nA@example.org,Kovács Anna,Győr,Pécs,private\na@example.org,,Eger,,discard";
  const targets: ColumnTarget[] = ["email","full_name_last","custom","custom","ignore"];
  const input = { csv, targets };
  const { preview } = reviewContactCsv("org",input);
  expect(preview).toMatchObject({ input_rows: 2, eligible_before_workspace_checks: 1, duplicates: 1, columns: targets });
  expect(JSON.stringify(preview)).not.toMatch(/Anna|example.org|private|Eger/);
  expect(checkedContactCsv("org",input,preview.preview_id).rows).toEqual([
    expect.objectContaining({ email: "a@example.org", first_name: "Anna", last_name: "Kovács", custom: { City: "Eger", "Cíty": "Pécs" } }),
  ]);
  expect(() => checkedContactCsv("other",input,preview.preview_id)).toThrow("changed");
  expect(() => checkedContactCsv("org",{ ...input, csv: csv+"!" },preview.preview_id)).toThrow("changed");
  expect(() => checkedContactCsv("org",input)).toThrow("Preview");
});
test("an opt-out survives a malformed duplicate and wins over a later subscription", () => {
  const csv = "email,subscribed,opt out,company\na@example.org,yes,true\nA@example.org,yes,false,Company\nb@example.org,no,false,Company";
  const { preview, prepared } = reviewContactCsv("org",{csv});
  expect(preview).toMatchObject({ input_rows: 3, invalid: 1, unsubscribed: 2, eligible_before_workspace_checks: 0 });
  expect(prepared.rows).toEqual([]);
  expect(checkedContactCsv("org",{csv})).toEqual(prepared);
});

test("a CSV parser's renamed duplicate cannot hide a second opt-out column", () => {
  expect(() => prepareContactCsv("email,opt out,opt out\na@example.org,no,yes")).toThrow("distinct");
});

test("spreadsheet escaping cannot split one opted-out contact into two identities", () => {
  const csv = "email,unsubscribed\n'+a@example.test,yes\n+a@example.test,no";
  expect(prepareContactCsv(csv)).toMatchObject({ rows: [], unsubscribed: 1 });
});

test("dashboard and agent imports honor every subscription alias across duplicate addresses", () => {
  const headers = ["Email","Opt out","Leiratkozott","Subscribed","Subscription status"];
  const mapping = guessMapping(headers);
  const targets = headers.map(h => mapping[h]);
  expect(targets).toEqual(["email","unsubscribed","unsubscribed","subscribed","subscribed"]);
  expect(mappingIssue(headers,targets)).toBeNull();
  const lines = ["a@example.org,no,yes,yes,yes","A@example.org,no,no,yes,yes","b@example.org,no,no,yes,no","c@example.org,no,no,yes,yes"];
  const rows = lines.map(line => Object.fromEntries(headers.map((h,i) => [h,line.split(",")[i]])));
  expect(leaveOutUnsubscribed(rows, {...mapping,Leiratkozott:"ignore"})).toEqual({rows:[rows[3]], left:["a@example.org","b@example.org"]});
  const csv = [headers.join(","),...lines].join("\n");
  for (const selection of [targets,undefined]) {
    expect(prepareContactCsv(csv,selection)).toMatchObject({unsubscribed:2,rows:[{email:"c@example.org"}]});
  }
});

test("duplicate policy binds preview to commit, preserves order and never overrides opt-outs", () => {
  const csv = ["email,company,phone,unsubscribed","A@example.org,Old,,","b@example.org,Keep,,","a@example.org,,123,",
    "c@example.org,,,yes","c@example.org,,,no"].join("\n");
  for (const duplicate_policy of ["merge","first","last"] as const) {
    const input = { csv, duplicate_policy };
    const {preview} = reviewContactCsv("org",input);
    expect(preview).toMatchObject({duplicates:1,unsubscribed:1,eligible_before_workspace_checks:2});
    expect(() => checkedContactCsv("org",input)).toThrow("Preview");
    expect(() => checkedContactCsv("org",{csv},preview.preview_id)).toThrow("changed");
    const rows = checkedContactCsv("org",input,preview.preview_id).rows;
    expect(rows.map(r => r.email)).toEqual(["a@example.org","b@example.org"]);
    expect(rows[0].company).toBe(duplicate_policy === "last" ? undefined : "Old");
    expect(rows[0].phone).toBe(duplicate_policy === "first" ? undefined : "123");
  }
});

test("handles sparse cells and ambiguous delimiters without losing headers", () => {
  expect(guessMapping(["Name"],[{}]).Name).toBe("full_name");
  expect(leaveOutUnsubscribed([{}], {Email:"email",Left:"unsubscribed"}).left).toEqual([]);
  expect(parseCsvText("email;name;city,region\na@example.com\nb@example.com").headers).toEqual(["email","name","city,region"]);
  expect(parseCsvText("").headers).toEqual([]);
});

test("missing parser metadata and blank custom updates cannot invent columns or clear values", () => {
  const parse = vi.spyOn(Papa,"parse").mockReturnValueOnce({meta:{},data:[],errors:[]} as never);
  try { expect(parseCsvText("")).toMatchObject({headers:[],rows:[]}); }
  finally { parse.mockRestore(); }
  const email = "a@example.org";
  const first = {email,custom:{City:"Budapest"}};
  expect(mergeDuplicateContacts([first,{email,custom:{City:" "}}]).rows).toEqual([first]);
});

test("origin requires evidence outside review and rejects future acquisition dates", () => {
  const origin = {source:"Fair",permission:"consent",country:"hu",collected_on:"2024-02-29"};
  expect(contactOrigin.safeParse(origin).success).toBe(false);
  expect(contactOrigin.parse({...origin,reference:"ticket-1"}).country).toBe("HU");
  expect(contactOrigin.safeParse({...origin,permission:"review",collected_on:"9999-12-31"}).success).toBe(false);
});
