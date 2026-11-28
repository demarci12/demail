import { describe, expect, test } from "vitest";
import { applyMapping, EMAIL_PATTERN, guessTarget } from "@/lib/csv";

describe("guessTarget", () => {
  test.each([
    ["Email", "email"],
    ["  E-Mail ", "email"],
    ["Email Address", "email"],
    ["First Name", "first_name"],
    ["firstname", "first_name"],
    ["Given name", "first_name"],
    ["Surname", "last_name"],
    ["Family Name", "last_name"],
    ["Organisation", "company"],
    ["Company Name", "company"],
    ["Mobile", "phone"],
    ["Telephone", "phone"],
  ])("%s maps to %s", (header, target) => expect(guessTarget(header)).toBe(target));
  test("an unknown header becomes a custom field", () => expect(guessTarget("Job title")).toBe("custom"));
});

describe("applyMapping", () => {
  const rows = [
    { Mail: " ada@x.com ", Name: "Ada", Title: "CEO", Junk: "zzz", Empty: "" },
    { Mail: "bo@x.com", Name: "", Title: "", Junk: "q", Empty: "" },
  ];
  const mapping = { Mail: "email", Name: "first_name", Title: "custom", Junk: "ignore", Empty: "custom" } as const;
  test("trims values and files core fields, custom fields under their own header", () => {
    expect(applyMapping(rows, mapping)[0]).toEqual({ email: "ada@x.com", first_name: "Ada", custom: { Title: "CEO" } });
  });
  test("ignored columns and blank values leave nothing, and no empty custom bag", () => {
    expect(applyMapping(rows, mapping)[1]).toEqual({ email: "bo@x.com" });
  });
  test("a column missing from a row counts as blank", () => {
    expect(applyMapping([{}], { Mail: "email" })).toEqual([{}]);
  });
  test("every row yields one output row, in order", () => {
    expect(applyMapping(rows, mapping)).toHaveLength(2);
  });
});

describe("EMAIL_PATTERN", () => {
  test.each(["a@b.co", "first.last+tag@sub.example.org"])("accepts %s", (e) => expect(EMAIL_PATTERN.test(e)).toBe(true));
  test.each(["", "a@b", "a b@c.de", "@b.co", "a@@b.co", "a@b.c o"])("refuses %j", (e) => expect(EMAIL_PATTERN.test(e)).toBe(false));
});

describe("gaps: CSV import", () => {
  test.todo("TestParseCSV: quoted fields, embedded commas and newlines, a BOM and semicolon delimiters (parseCsv needs a File; test it in a jsdom or Node File harness)");
  test.todo("duplicate emails inside one file are merged case-insensitively before import");
});
