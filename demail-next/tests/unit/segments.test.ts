import { describe, expect, test } from "vitest";
import { contactsToCsv } from "@/lib/segments/csv";
import { describeRules, readRules, rulesFromForm, rulesSchema, EMPTY_RULES } from "@/lib/segments/rules";
import { translator } from "@/lib/i18n";

function form(rows: [string, string, string][], match = "all") {
  const f = new FormData();
  f.set("match", match);
  for (const [field, op, value] of rows) {
    f.append("field", field);
    f.append("op", op);
    f.append("value", value);
  }
  return f;
}
const LABEL = "6f1c1b0e-3d2a-4c55-9d2b-0a1b2c3d4e5f";

describe("rulesFromForm", () => {
  test("reads rows and match mode", () => {
    expect(rulesFromForm(form([["company", "contains", " acme "]], "any"))).toEqual({ rules: { match: "any", conditions: [{ field: "company", op: "contains", value: "acme" }] } });
  });
  test("anything but any means all", () => {
    expect(rulesFromForm(form([], "weird"))).toEqual({ rules: EMPTY_RULES });
  });
  test("drops blank rows but keeps is_empty rows", () => {
    const r = rulesFromForm(form([["", "", ""], ["company", "contains", ""], ["phone", "is_empty", ""]]));
    expect(r).toEqual({ rules: { match: "all", conditions: [{ field: "phone", op: "is_empty", value: "" }] } });
  });
  test("a label name becomes its id, case-insensitive", () => {
    const r = rulesFromForm(form([["label", "has", "VIP"]]), [{ id: LABEL, name: "vip" }]);
    expect(r).toEqual({ rules: { match: "all", conditions: [{ field: "label", op: "has", value: LABEL }] } });
  });
  test("an unknown label name is an error", () => {
    expect(rulesFromForm(form([["label", "has", "ghost"]]))).toHaveProperty("error");
  });
  test.each([["subscribed", "true"], ["Yes", "true"], ["unsubscribed", "false"], ["NO", "false"]])("subscription word %s", (word, stored) => {
    const r = rulesFromForm(form([["subscribed", "is", word]]));
    expect(r).toEqual({ rules: { match: "all", conditions: [{ field: "subscribed", op: "is", value: stored }] } });
  });
  test.each([
    ["operator that does not fit", [["subscribed", "contains", "x"]]],
    ["bad verification value", [["verify_status", "is", "maybe"]]],
    ["bad date", [["created_at", "before", "31/12/2026"]]],
    ["unknown field", [["shoe_size", "equals", "9"]]],
  ] as const)("rejects %s", (_n, rows) => {
    expect(rulesFromForm(form(rows as unknown as [string, string, string][]))).toHaveProperty("error");
  });
  test("accepts a valid date and verification value", () => {
    expect(rulesFromForm(form([["created_at", "after", "2026-01-31"], ["verify_status", "is", "unverified"]]))).toHaveProperty("rules");
  });
  test("reads at most 10 rows", () => {
    const rows = Array.from({ length: 12 }, () => ["company", "contains", "a"] as [string, string, string]);
    const r = rulesFromForm(form(rows));
    expect("rules" in r && r.rules.conditions).toHaveLength(10);
  });
});

describe("readRules", () => {
  test("falls back to match-everything for stored junk", () => {
    expect(readRules({ match: "sometimes" })).toEqual(EMPTY_RULES);
    expect(readRules(null)).toEqual(EMPTY_RULES);
  });
  test("passes a valid rule set through", () => {
    const rules = { match: "any", conditions: [{ field: "email", op: "not_empty", value: "" }] };
    expect(readRules(rules)).toEqual(rules);
  });
  test("more than 10 conditions is not valid", () => {
    const c = { field: "company", op: "contains", value: "a" };
    expect(rulesSchema.safeParse({ match: "all", conditions: Array(11).fill(c) }).success).toBe(false);
  });
});

describe("describeRules", () => {
  const t = translator("en");
  test("empty rules read as all contacts", () => {
    expect(describeRules(EMPTY_RULES, new Map(), t)).toBe(t("sg.all.contacts"));
  });
  test("joins conditions with the match word and names deleted labels", () => {
    const rules = { match: "any" as const, conditions: [{ field: "label" as const, op: "has" as const, value: LABEL }, { field: "company" as const, op: "equals" as const, value: "Acme" }] };
    const text = describeRules(rules, new Map(), t);
    expect(text).toContain(t("sg.deleted"));
    expect(text).toContain('"Acme"');
    expect(text).toContain(t("sg.or"));
    expect(describeRules(rules, new Map([[LABEL, "VIP"]]), t)).toContain('"VIP"');
  });
});

describe("contactsToCsv", () => {
  test("writes the header, CRLF rows, and blanks for missing values", () => {
    const csv = contactsToCsv([{ email: "a@b.co", first_name: null, subscribed: true }]);
    const [head, row] = csv.split("\r\n");
    expect(head).toBe("email,first_name,last_name,company,phone,subscribed,verify_status,created_at,timezone");
    expect(row).toBe("a@b.co,,,,,true,,,");
  });
  test("defuses spreadsheet formulas", () => {
    const csv = contactsToCsv([{ email: "a@b.co", company: "=HYPERLINK(\"http://x\")", phone: "+36 1" }]);
    expect(csv).not.toMatch(/,=HYPERLINK/);
    expect(csv).toContain("'=HYPERLINK");
  });
  test("quotes commas and quotes", () => {
    expect(contactsToCsv([{ email: "a@b.co", company: 'Acme, "Inc"' }])).toContain('"Acme, ""Inc"""');
  });
  test("no rows still yields the header", () => {
    expect(contactsToCsv([]).trim()).toBe("email,first_name,last_name,company,phone,subscribed,verify_status,created_at,timezone");
  });
});
