import { describe, expect, test } from "vitest";
import { applyMapping, guessMapping, splitName } from "@/lib/csv";

describe("guessMapping", () => {
  test("knows Hungarian headers, whatever the accents, case and punctuation", () => {
    expect(guessMapping(["Vezetéknév", "KERESZTNÉV", "E-mail cím", "Cégnév", "Telefonszám", "Megjegyzés"])).toEqual({
      "Vezetéknév": "last_name", "KERESZTNÉV": "first_name", "E-mail cím": "email", "Cégnév": "company", "Telefonszám": "phone", "Megjegyzés": "custom",
    });
  });
  test("gives a field to one column only and keeps the other as a custom field", () => {
    expect(guessMapping(["Work Email", "Email", "Mobile", "Phone"])).toEqual({ "Work Email": "custom", Email: "email", Mobile: "custom", Phone: "phone" });
  });
  test("a single name column is split, unless separate name columns exist", () => {
    expect(guessMapping(["Név", "Email"])["Név"]).toBe("full_name_last");
    expect(guessMapping(["Name", "Email"]).Name).toBe("full_name");
    expect(guessMapping(["Name", "First name", "Email"]).Name).toBe("custom");
  });
  test("a name column full of businesses is the company", () => {
    expect(guessMapping(["Név", "Email"], [{ "Név": "Kovács Kft.", Email: "" }])["Név"]).toBe("company");
    expect(guessMapping(["Name", "Company", "Email"], [{ Name: "Acme Ltd", Company: "", Email: "" }]).Name).toBe("custom");
  });
});

describe("splitName", () => {
  test.each([
    ["Kovács Anna", true, { first_name: "Anna", last_name: "Kovács" }],
    ["Kovács Anna Mária", true, { first_name: "Anna Mária", last_name: "Kovács" }],
    ["Dr. Kovács Anna", true, { first_name: "Anna", last_name: "Dr. Kovács" }],
    ["Dr. Kovács", true, { last_name: "Dr. Kovács" }],
    ["Ada van Dyke", false, { first_name: "Ada", last_name: "van Dyke" }],
    ["Smith, John", false, { first_name: "John", last_name: "Smith" }],
    ["Anna", true, { first_name: "Anna" }],
    ["  ", true, {}],
  ])("%s", (name, lastFirst, expected) => expect(splitName(name, lastFirst)).toEqual(expected));
  test("separate name columns win over the whole name", () => {
    expect(applyMapping([{ N: "Kovács Anna", F: "Panni" }, { N: "Kovács Anna", F: "" }], { N: "full_name_last", F: "first_name" })).toEqual([
      { first_name: "Panni" }, { first_name: "Anna", last_name: "Kovács" },
    ]);
  });
});
