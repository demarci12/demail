import { describe, expect, test } from "vitest";
import { decodeCsvBytes, excelDelimiter, forExcel } from "@/lib/csv";
import { guessMapping, readMailboxSheet, readMailboxTable, sampleCsv } from "@/lib/mailbox-import/rows";

describe("a mailbox list from Excel", () => {
  test("with a header row, an empty line above it and Hungarian names", () => {
    const table = readMailboxSheet([[], ["Postafiók", "Név", "Jelszó", "SMTP kiszolgáló", "SMTP port"], ["anna@example.com", "Kovács Anna", "abcd efgh; ijkl", "smtp.example.com", "587"], ["", ""]]);
    expect(table.rows).toEqual([{ "Postafiók": "anna@example.com", "Név": "Kovács Anna", "Jelszó": "abcd efgh; ijkl", "SMTP kiszolgáló": "smtp.example.com", "SMTP port": "587" }]);
    expect(Object.values(table.mapping)).toEqual(["email", "name", "password", "smtp_host", "smtp_port"]);
  });
  test("without a header row nobody is lost, and empty columns do not shift the password", () => {
    const table = readMailboxSheet([["", "a@example.com", "", "p,w;1"], ["", "b@example.com", "", "=pw:2"]]);
    expect(table.rows).toEqual([{ 1: "a@example.com", 2: "p,w;1" }, { 1: "b@example.com", 2: "=pw:2" }]);
    expect(table.mapping).toEqual({ 1: "email", 2: "password" });
  });
  test("one column of address:password lines", () => {
    expect(readMailboxSheet([["a@example.com:x:1"], ["b@example.com:y"]]).rows).toEqual([{ email: "a@example.com", password: "x:1" }, { email: "b@example.com", password: "y" }]);
  });
  test("an empty sheet has no rows", () => expect(readMailboxSheet([[], [""]]).rows).toEqual([]));
});
test("column names are recognised with and without accents", () => {
  expect(guessMapping(["E-mail cim", "Jelszo", "Vezetéknév", "KERESZTNEV", "Felhasználónév", "Bemelegítés"])).toEqual({
    "E-mail cim": "email", Jelszo: "password", "Vezetéknév": "last_name", KERESZTNEV: "first_name", "Felhasználónév": "username", "Bemelegítés": "ignore",
  });
});
test.each(["hu", "en"])("the sample file reads back in (%s)", (locale) => {
  const text = decodeCsvBytes(new TextEncoder().encode(forExcel(sampleCsv(excelDelimiter(locale)))));
  const { rows, mapping } = readMailboxTable(text);
  expect(rows.map((r) => r.email)).toEqual(["anna@example.com", "peter@example.org"]);
  expect(Object.values(mapping)).not.toContain("ignore");
});
