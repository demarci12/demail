import { describe, expect, test } from "vitest";
import { applyMapping, EMAIL_PATTERN, guessTarget, mergeDuplicateContacts, parseCsv } from "@/lib/csv";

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

describe("CSV import", () => {
  test("normalizes BOM headers and parses quoted commas, quotes and newlines", async () => {
    const file = new File(['\ufeffemail, note\r\nada@example.com,"Smith, ""Ada""\nLondon"\r\n'], "contacts.csv");
    await expect(parseCsv(file)).resolves.toEqual({
      headers: ["email", "note"],
      rows: [{ email: "ada@example.com", note: 'Smith, "Ada"\nLondon' }],
    });
  });

  test("uses the semicolon header even with leading blank lines, commas and ragged rows", async () => {
    const file = new File(['\ufeff,,\n   \nemail;"Note, long"\nada@example.com;Smith, Ada\nbo@example.com\n'], "contacts.csv");
    await expect(parseCsv(file)).resolves.toEqual({
      headers: ["email", "Note, long"],
      rows: [
        { email: "ada@example.com", "Note, long": "Smith, Ada" },
        { email: "bo@example.com" },
      ],
    });
  });

  test("infers the delimiter across rows when a header contains more than one candidate", async () => {
    const file = new File(["email;Company, Inc\nada@example.com;Acme\nbo@example.com;Beta\n"], "contacts.csv");
    await expect(parseCsv(file)).resolves.toEqual({
      headers: ["email", "Company, Inc"],
      rows: [
        { email: "ada@example.com", "Company, Inc": "Acme" },
        { email: "bo@example.com", "Company, Inc": "Beta" },
      ],
    });
  });

  test("merges repeated addresses before import batches and keeps the last nonblank values", () => {
    const first = { email: " ADA@example.com ", first_name: "Ada", company: "Old", custom: { City: "London", Title: "Lead" } };
    const rows = [
      first,
      ...Array.from({ length: 2_000 }, (_, i) => ({ email: `row${i}@example.com` })),
      { email: "ada@EXAMPLE.com", first_name: "", company: "New", custom: { City: " ", Title: "Founder" } },
      { email: "invalid" },
      { email: "invalid" },
    ];
    const result = mergeDuplicateContacts(rows);
    expect(result.skipped).toBe(1);
    expect(result.rows).toHaveLength(2_003);
    expect(result.rows[0]).toEqual({
      email: "ada@example.com", first_name: "Ada", company: "New", custom: { City: "London", Title: "Founder" },
    });
    expect(result.rows.slice(-2)).toEqual([{ email: "invalid" }, { email: "invalid" }]);
    expect(first.company).toBe("Old");
  });
});
