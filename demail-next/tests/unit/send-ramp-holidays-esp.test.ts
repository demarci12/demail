import { describe, expect, test } from "vitest";
import { chooseSender, espFromDomain, espFromMx } from "@/lib/send/esp";
import { HOLIDAYS, HOLIDAY_COUNTRIES, contactCountry, isHoliday } from "@/lib/send/holidays";
import { rampLimit, type Ramp } from "@/lib/send/ramp";

describe("rampLimit", () => {
  const ramp: Ramp = { enabled: true, start: 10, step: 5, startedAt: "2026-03-01T00:00:00Z" };
  const day = (n: number) => new Date(Date.parse("2026-03-01T00:00:00Z") + n * 86_400_000);
  test("off means the cap", () => expect(rampLimit({ ...ramp, enabled: false }, 50, day(0))).toBe(50));
  test("starts at the start value and rises a step per full week", () => {
    expect([0, 6, 7, 13, 14, 21].map((n) => rampLimit(ramp, 100, day(n)))).toEqual([10, 10, 15, 15, 20, 25]);
  });
  test("never exceeds the mailbox cap", () => expect(rampLimit(ramp, 18, day(70))).toBe(18));
  test("a cap below the start value wins", () => expect(rampLimit(ramp, 4, day(0))).toBe(4));
  test("no start time counts as week one", () => expect(rampLimit({ ...ramp, startedAt: null }, 100, day(40))).toBe(10));
  test("a start time in the future does not go below the start value", () => expect(rampLimit(ramp, 100, day(-10))).toBe(10));
  test("the limit is at least 1", () => expect(rampLimit({ ...ramp, start: 0, step: 0 }, 100, day(0))).toBe(1));
});

describe("holidays", () => {
  const on = (c: string, y: number, m: number, d: number) => isHoliday(c, { y, m, d });
  test("Hungary: fixed days and Easter based days", () => {
    expect(on("HU", 2026, 3, 15)).toBe(true);
    expect(on("HU", 2026, 8, 20)).toBe(true);
    expect(on("HU", 2026, 4, 3)).toBe(true); // Good Friday, Easter is 5 April 2026
    expect(on("HU", 2026, 4, 6)).toBe(true); // Easter Monday
    expect(on("HU", 2026, 5, 25)).toBe(true); // Whit Monday
    expect(on("HU", 2026, 3, 16)).toBe(false);
  });
  test("Easter moves with the year", () => {
    expect(on("DE", 2027, 3, 26)).toBe(true); // Good Friday, Easter is 28 March 2027
    expect(on("DE", 2026, 3, 26)).toBe(false);
  });
  test("US: Thanksgiving is the fourth Thursday and a Saturday July 4 is observed on Friday", () => {
    expect(on("US", 2026, 11, 26)).toBe(true);
    expect(on("US", 2026, 11, 19)).toBe(false);
    expect(on("US", 2026, 7, 3)).toBe(true); // July 4 2026 is a Saturday
    expect(on("US", 2026, 5, 25)).toBe(true); // Memorial Day, last Monday of May
  });
  test("GB: Christmas on a weekend moves to the next weekday", () => {
    expect(on("GB", 2027, 12, 27)).toBe(true); // 25 Dec 2027 is a Saturday
    expect(on("GB", 2027, 12, 28)).toBe(true); // Boxing Day, 26th is a Sunday
    expect(on("GB", 2026, 8, 31)).toBe(true); // summer bank holiday
  });
  test("an unknown or missing country is never a holiday", () => {
    expect(isHoliday(null, { y: 2026, m: 12, d: 25 })).toBe(false);
    expect(isHoliday("ZZ", { y: 2026, m: 12, d: 25 })).toBe(false);
  });
  test("every listed country yields valid dates for a range of years", () => {
    for (const c of HOLIDAY_COUNTRIES) for (let y = 2024; y <= 2032; y++) {
      const days = HOLIDAYS[c](y);
      expect(days.length).toBeGreaterThanOrEqual(8);
      for (const [m, d] of days) expect(new Date(Date.UTC(y, m - 1, d)).getUTCDate()).toBe(d);
    }
  });
  describe("contactCountry", () => {
    test.each([
      [{ country: "Hungary" }, "HU"],
      [{ Country: " hu " }, "HU"],
      [{ country_code: "uk" }, "GB"],
      [{ location: "Austin, TX, United States" }, "US"],
      [{ region: "Wien, Österreich" }, "AT"],
      [{ country: "Narnia" }, null],
      [{}, null],
      [null, null],
      [[1], null],
      [{ country: 5 }, null],
    ])("%j -> %s", (custom, expected) => expect(contactCountry(custom)).toBe(expected));
  });
});

describe("esp", () => {
  test("espFromDomain knows consumer domains, case-insensitive", () => {
    expect(espFromDomain("Gmail.com")).toBe("google");
    expect(espFromDomain("outlook.com")).toBe("microsoft");
    expect(espFromDomain("acme.com")).toBeNull();
  });
  test("espFromMx reads exchange names, ignoring case and a trailing dot", () => {
    expect(espFromMx(["ASPMX.L.GOOGLE.COM."])).toBe("google");
    expect(espFromMx(["alt1.gmail-smtp-in.l.google.com"])).toBe("google");
    expect(espFromMx(["acme-com.mail.protection.outlook.com"])).toBe("microsoft");
    expect(espFromMx(["mx.zoho.eu"])).toBe("other");
    expect(espFromMx([])).toBe("other");
    expect(espFromMx(["notgoogle.com"])).toBe("other");
  });
  describe("chooseSender", () => {
    const c = (id: string, provider: string, sent: number) => ({ m: { id, provider }, sent });
    const list = [c("g1", "google", 5), c("g2", "google", 2), c("m1", "microsoft", 9)];
    test("nothing eligible gives null", () => expect(chooseSender([], null, true, "google")).toBeNull());
    test("least used wins without matching", () => expect(chooseSender(list, null, false, "microsoft")?.m.id).toBe("g2"));
    test("matching picks the least used of the same provider", () => {
      expect(chooseSender(list, null, true, "microsoft")?.m.id).toBe("m1");
      expect(chooseSender(list, null, true, "google")?.m.id).toBe("g2");
    });
    test("matching falls back to anyone when no sender shares the provider", () => {
      expect(chooseSender([c("g1", "google", 1)], null, true, "microsoft")?.m.id).toBe("g1");
    });
    test("an other or unknown recipient host does not restrict", () => {
      expect(chooseSender(list, null, true, "other")?.m.id).toBe("g2");
      expect(chooseSender(list, null, true, null)?.m.id).toBe("g2");
    });
    test("a pinned mailbox wins when it is in the pool, and is ignored when it is not", () => {
      expect(chooseSender(list, "g1", false, null)?.m.id).toBe("g1");
      expect(chooseSender(list, "m1", true, "google")?.m.id).toBe("g2");
      expect(chooseSender(list, "gone", false, null)?.m.id).toBe("g2");
    });
    test("does not reorder the input", () => {
      const copy = [...list];
      chooseSender(list, null, false, null);
      expect(list).toEqual(copy);
    });
  });
});
