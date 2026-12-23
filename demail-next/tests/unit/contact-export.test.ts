import { expect, test } from "vitest";
import { applyMapping, decodeCsvBytes, excelDelimiter, forExcel, guessMapping, parseCsvText } from "@/lib/csv";
import { contactsToCsv } from "@/lib/segments/csv";

const contacts = [
  { email: "anna@example.com", first_name: "Anna", last_name: "Kovács", company: "Kis; és Társa, Kft.", phone: "+36 1 234 5678", subscribed: true, verify_status: "valid", created_at: "2026-12-01", timezone: null, custom_fields: { opening_line: "Szép honlap", "Beosztás": "igazgató", company: "régi" } },
  { email: "bo@example.com", first_name: null, last_name: null, company: null, phone: null, subscribed: false, verify_status: null, created_at: "2026-12-02", timezone: null, custom_fields: { "Város": "Pécs" } },
];

test.each(["hu", "en"])("an exported list comes back in unchanged (%s)", (locale) => {
  const file = new TextEncoder().encode(forExcel(contactsToCsv(contacts, { custom: true, delimiter: excelDelimiter(locale) })));
  expect([...file.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  const { headers, rows } = parseCsvText(decodeCsvBytes(file));
  expect(headers.slice(9)).toEqual(["Beosztás", "company_custom", "Város", "opening_line"]);
  expect(applyMapping(rows, guessMapping(headers, rows))).toEqual([
    { email: "anna@example.com", first_name: "Anna", last_name: "Kovács", company: "Kis; és Társa, Kft.", phone: "+36 1 234 5678", custom: { subscribed: "true", "Beosztás": "igazgató", company_custom: "régi", opening_line: "Szép honlap" } },
    { email: "bo@example.com", custom: { subscribed: "false", "Város": "Pécs" } },
  ]);
});
test("the API's export keeps its fixed columns", () => {
  expect(contactsToCsv(contacts).split("\r\n")[0]).toBe("email,first_name,last_name,company,phone,subscribed,verify_status,created_at,timezone");
});
