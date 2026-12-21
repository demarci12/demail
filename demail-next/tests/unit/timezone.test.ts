import { describe, expect, test } from "vitest";
import { contactUpdate } from "@/lib/api/schemas";
import { readTimezones } from "@/lib/csv";
import { leadTimezone, normalizeTimezone, timezoneState } from "@/lib/timezone";

describe("timezone names", () => {
  test.each([
    ["Europe/Budapest", "Europe/Budapest"],
    [" america/new york ", "America/New_York"],
    ["utc", "UTC"],
    ["UTC+2", null],
    ["+02:00", null],
    ["EST", null],
    ["Europe/Atlantis", null],
    ["", null],
  ])("%j reads as %j", (value, name) => expect(normalizeTimezone(value)).toBe(name));
});

test("the switch decides whose clock is used, with set before guessed before campaign", () => {
  const on = { timezone: "Europe/Budapest", lead_local_time: true };
  expect(leadTimezone(on, { timezone: "Asia/Tokyo", timezone_guess: "Europe/Paris" })).toBe("Asia/Tokyo");
  expect(leadTimezone(on, { timezone: null, timezone_guess: "Europe/Paris" })).toBe("Europe/Paris");
  expect(leadTimezone(on, { timezone: null, timezone_guess: null })).toBe("Europe/Budapest");
  expect(leadTimezone({ ...on, lead_local_time: false }, { timezone: "Asia/Tokyo" })).toBe("Europe/Budapest");
  expect(leadTimezone({ timezone: "Europe/Budapest" }, { timezone: "Asia/Tokyo" })).toBe("Europe/Budapest");
  expect([{ timezone: "UTC" }, { timezone_guess: "UTC" }, {}].map(timezoneState)).toEqual(["known", "guessed", "missing"]);
});

test("an import keeps the row, drops an unreadable timezone and counts it", () => {
  const { rows, unreadable } = readTimezones([{ email: "a@b.co", timezone: "europe/budapest" }, { email: "c@d.co", timezone: "CET" }, { email: "e@f.co" }]);
  expect(rows.map((row) => row.timezone)).toEqual(["Europe/Budapest", undefined, undefined]);
  expect(unreadable).toBe(1);
});

test("the API sets, clears and refuses a contact timezone, and leaves it alone when absent", () => {
  expect(contactUpdate.parse({ timezone: "asia/tokyo" })).toEqual({ timezone: "Asia/Tokyo" });
  expect(contactUpdate.parse({ timezone: null })).toEqual({ timezone: null });
  expect(contactUpdate.parse({ phone: "1" })).not.toHaveProperty("timezone");
  expect(contactUpdate.safeParse({ timezone: "UTC+2" }).success).toBe(false);
  expect(contactUpdate.safeParse({}).success).toBe(false);
});
