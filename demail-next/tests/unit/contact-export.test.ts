import { expect, test } from "vitest";
import { prepareContactCsv } from "@/lib/api/contact-import";
import { applyMapping, decodeCsvBytes, excelDelimiter, forExcel, guessMapping, leaveOutUnsubscribed, parseCsvText } from "@/lib/csv";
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
    { email: "anna@example.com", first_name: "Anna", last_name: "Kovács", company: "Kis; és Társa, Kft.", phone: "+36 1 234 5678", custom: { "Beosztás": "igazgató", company_custom: "régi", opening_line: "Szép honlap" } },
    { email: "bo@example.com", custom: { "Város": "Pécs" } },
  ]);
  const mailable = leaveOutUnsubscribed(rows, guessMapping(headers, rows));
  expect(mailable.left).toEqual(["bo@example.com"]);
  expect(mailable.rows.map((r) => r.email)).toEqual(["anna@example.com"]);
});
test.each([
  ["Subscribed", "yes", true], ["Subscribed", "FALSE", false], ["Feliratkozott", "nem", false], ["Subscription Status", "unsubscribed", false], ["Subscription Status", "subscribed", true],
  ["Unsubscribed", "", true], ["Unsubscribed", "no", true], ["Opted Out", "true", false], ["Leiratkozás dátuma", "2026-01-05", false], ["Notes", "unsubscribed", true],
])("column %s with %j: imported %s", (header, value, kept) => {
  // The same person listed twice is out when either row says so.
  const rows = [{ Email: "a@b.hu", [header]: value }, { Email: "A@b.hu", [header]: "" }, { Email: "c@d.hu", [header]: "" }];
  const result = leaveOutUnsubscribed(rows, guessMapping(["Email", header]));
  expect(result).toEqual(kept ? { rows, left: [] } : { rows: [rows[2]], left: ["a@b.hu"] });
  const api = prepareContactCsv(`Email,${header}\na@b.hu,${value}\nc@d.hu,\n`);
  expect([api.rows.map((r) => r.email), api.unsubscribed]).toEqual(kept ? [["a@b.hu", "c@d.hu"], 0] : [["c@d.hu"], 1]);
});
test("the API's export keeps its fixed columns", () => {
  expect(contactsToCsv(contacts).split("\r\n")[0]).toBe("email,first_name,last_name,company,phone,subscribed,verify_status,created_at,timezone");
});
