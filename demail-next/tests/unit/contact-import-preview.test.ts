import { expect, test } from "vitest";
import { checkedContactCsv, prepareContactCsv, reviewContactCsv } from "@/lib/api/contact-import";
import { mappingIssue, type ColumnTarget } from "@/lib/csv";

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
