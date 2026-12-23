import { expect, test } from "vitest";
import { filtersToRules, rulesOrNull } from "@/lib/segments/filters";

test("no contact filter is sent as null, a chosen one as a rule document", () => {
  expect(rulesOrNull(filtersToRules({}))).toBeNull();
  expect(rulesOrNull(filtersToRules({ company: "  ", subscribed: "maybe", label: "x" }))).toBeNull();
  expect(rulesOrNull(filtersToRules({ company: "Acme" }))).toEqual({ match: "all", conditions: [{ field: "company", op: "contains", value: "Acme" }] });
});
