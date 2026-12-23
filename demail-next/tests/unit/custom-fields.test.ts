import { expect, test } from "vitest";
import { applyCustomFields, editableCustomFields } from "@/lib/custom-fields";

const stored = { "Beosztás": "igazgató", opening_line: "Szép honlap", score: 5 };
test("shows the contact's own fields, then those other contacts have", () => {
  expect(editableCustomFields(stored, ["Beosztás", "Város"])).toEqual([{ name: "Beosztás", value: "igazgató" }, { name: "Város", value: "" }]);
  expect(editableCustomFields(null, [])).toEqual([]);
});
test("saves changes, removes emptied fields and leaves the rest alone", () => {
  expect(applyCustomFields(stored, [["email", "a@b.hu"], ["custom:Beosztás", " "], ["custom:Város", " Pécs "], ["custom:score", "9"]])).toEqual({ opening_line: "Szép honlap", score: 5, "Város": "Pécs" });
  expect(applyCustomFields(stored, [])).toEqual(stored);
});
test("refuses the opening line, nameless fields and overlong values", () => {
  for (const [name, value] of [["custom:opening_line", "x"], ["custom:", "x"], ["custom:Város", "x".repeat(1001)]] as const) expect(applyCustomFields(stored, [[name, value]])).toBeNull();
});
