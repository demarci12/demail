import { describe, expect, test } from "vitest";
import { isInWindow, localDayStart, nextWindowStart, parseTime, type Window } from "@/lib/send/schedule";

const MON_FRI = 0b0111110;
const w = (over: Partial<Window> = {}): Window => ({ timezone: "UTC", sendDays: MON_FRI, start: "09:00", end: "17:00", ...over });
const at = (s: string) => new Date(s);

test("parseTime", () => {
  expect(parseTime("09:30")).toBe(570);
  expect(parseTime("00:00")).toBe(0);
});

describe("isInWindow", () => {
  test("inside on a weekday", () => expect(isInWindow(at("2026-03-04T12:00:00Z"), w())).toBe(true)); // Wednesday
  test("start is inclusive, end is exclusive", () => {
    expect(isInWindow(at("2026-03-04T09:00:00Z"), w())).toBe(true);
    expect(isInWindow(at("2026-03-04T17:00:00Z"), w())).toBe(false);
    expect(isInWindow(at("2026-03-04T08:59:00Z"), w())).toBe(false);
  });
  test("a disabled day is outside", () => expect(isInWindow(at("2026-03-07T12:00:00Z"), w())).toBe(false)); // Saturday
  test("uses the window's own timezone", () => {
    const tokyo = w({ timezone: "Asia/Tokyo" });
    expect(isInWindow(at("2026-03-04T01:00:00Z"), tokyo)).toBe(true); // 10:00 in Tokyo
    expect(isInWindow(at("2026-03-04T12:00:00Z"), tokyo)).toBe(false); // 21:00 in Tokyo
  });
  test("the weekday follows local time, not UTC", () => {
    // 23:30 UTC on Sunday is already Monday 08:30 in Sydney.
    expect(isInWindow(at("2026-03-01T22:30:00Z"), w({ timezone: "Australia/Sydney", start: "08:00" }))).toBe(true);
  });
  test("an unknown timezone is read as UTC instead of throwing", () => {
    expect(isInWindow(at("2026-03-04T12:00:00Z"), w({ timezone: "Mars/Olympus" }))).toBe(true);
  });
});

describe("nextWindowStart", () => {
  test("inside the window returns now", () => {
    const now = at("2026-03-04T12:00:00Z");
    expect(nextWindowStart(now, w())).toEqual(now);
  });
  test("before the window waits for today's start", () => {
    expect(nextWindowStart(at("2026-03-04T06:00:00Z"), w())).toEqual(at("2026-03-04T09:00:00Z"));
  });
  test("after the window waits for the next enabled day", () => {
    expect(nextWindowStart(at("2026-03-06T18:00:00Z"), w())).toEqual(at("2026-03-09T09:00:00Z")); // Friday night to Monday
  });
  test("no day enabled gives null", () => expect(nextWindowStart(at("2026-03-04T12:00:00Z"), w({ sendDays: 0 }))).toBeNull());
  test("converts the local start to UTC", () => {
    expect(nextWindowStart(at("2026-03-04T00:00:00Z"), w({ timezone: "America/New_York" }))).toEqual(at("2026-03-04T14:00:00Z")); // EST, UTC-5
  });
  test("follows a daylight saving change", () => {
    // New York moves to daylight time on 2026-03-08; Monday 9:00 is then 13:00 UTC.
    expect(nextWindowStart(at("2026-03-07T20:00:00Z"), w({ timezone: "America/New_York" }))).toEqual(at("2026-03-09T13:00:00Z"));
  });
  test("skipDay passes over holidays", () => {
    const skip = (y: number, m: number, d: number) => y === 2026 && m === 3 && d === 9;
    expect(nextWindowStart(at("2026-03-07T12:00:00Z"), w(), skip)).toEqual(at("2026-03-10T09:00:00Z"));
  });
  test("skipDay on every day ends in null instead of looping", () => {
    expect(nextWindowStart(at("2026-03-04T12:00:00Z"), w(), () => true)).toBeNull();
  });
});

test("localDayStart is local midnight in UTC", () => {
  expect(localDayStart(at("2026-03-04T12:00:00Z"), "UTC")).toEqual(at("2026-03-04T00:00:00Z"));
  expect(localDayStart(at("2026-03-04T03:00:00Z"), "America/New_York")).toEqual(at("2026-03-03T05:00:00Z"));
});
