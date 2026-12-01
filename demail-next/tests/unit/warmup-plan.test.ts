import { describe, expect, test } from "vitest";
import { coldCeiling } from "@/lib/send/ramp";
import { applyPlacementCut, dailyTarget, inWorkday, intoWorkday, MIN_GAP_MS, placementFreezeUntil, warmupBaseTarget, WARMUP_START_SHARE } from "@/lib/warmup/plan";

const at = (s: string) => new Date(s);
const START = "2026-03-02T08:00:00Z";
const day = (n: number) => new Date(Date.parse("2026-03-02T09:00:00Z") + n * 86_400_000);

// Ported from warmupramp/ramp_test.go (Target) and the warmup volume policy: base 10, +1 per day, max 40.
describe("dailyTarget", () => {
  test("day 0 gives 10", () => expect(dailyTarget(START, day(0), "UTC", "healthy")).toBe(10));
  test("day 5 gives 15", () => expect(dailyTarget(START, day(5), "UTC", "healthy")).toBe(15));
  test("day 30 reaches the ceiling of 40", () => expect(dailyTarget(START, day(30), "UTC", "healthy")).toBe(40));
  test("day 500 stays at 40", () => expect(dailyTarget(START, day(500), "UTC", "healthy")).toBe(40));
  test("a mailbox that has not started counts as day 0", () => expect(dailyTarget(null, day(9), "UTC", "healthy")).toBe(10));
  test("clock skew (now before the start) floors at day 0", () => expect(dailyTarget(START, day(-3), "UTC", "healthy")).toBe(10));
  test("watch keeps full volume", () => expect(dailyTarget(START, day(5), "UTC", "watch")).toBe(15));
  test("a throttled mailbox is cut by 50%, never below 1", () => {
    expect(dailyTarget(START, day(10), "UTC", "throttled")).toBe(10);
    expect(dailyTarget(START, day(0), "UTC", "throttled")).toBe(5);
  });
  test("a throttled mailbox holds the ramp where it was when the band changed", () => {
    const changed = day(10).toISOString();
    expect(dailyTarget(START, day(50), "UTC", "throttled", changed)).toBe(10);
  });
  test("the day count follows the mailbox's own timezone", () => {
    // 23:30 UTC on 2026-03-02 is already 2026-03-03 in Tokyo.
    expect(dailyTarget("2026-03-02T00:00:00Z", at("2026-03-02T23:30:00Z"), "Asia/Tokyo", "healthy")).toBe(11);
    expect(dailyTarget("2026-03-02T00:00:00Z", at("2026-03-02T23:30:00Z"), "UTC", "healthy")).toBe(10);
  });
  test("constants keep the Go policy numbers", () => {
    expect(MIN_GAP_MS).toBe(240_000);
    expect(WARMUP_START_SHARE).toBe(0.6);
  });
});

const m = { timezone: "UTC", warmup_start: "09:00", warmup_end: "17:00" };
describe("warmup workday", () => {
  test("weekday morning and afternoon are inside", () => {
    expect(inWorkday(at("2026-03-04T10:00:00Z"), m)).toBe(true);
    expect(inWorkday(at("2026-03-04T13:00:00Z"), m)).toBe(true);
  });
  test("the lunch break 12:00 to 13:00 is outside", () => {
    expect(inWorkday(at("2026-03-04T12:00:00Z"), m)).toBe(false);
    expect(inWorkday(at("2026-03-04T12:59:00Z"), m)).toBe(false);
  });
  test("the end is exclusive and weekends are outside", () => {
    expect(inWorkday(at("2026-03-04T17:00:00Z"), m)).toBe(false);
    expect(inWorkday(at("2026-03-07T10:00:00Z"), m)).toBe(false);
  });
  test("uses the mailbox timezone", () => {
    const ny = { ...m, timezone: "America/New_York" };
    expect(inWorkday(at("2026-03-04T15:00:00Z"), ny)).toBe(true); // 10:00 in New York
    expect(inWorkday(at("2026-03-04T10:00:00Z"), ny)).toBe(false); // 05:00 in New York
  });
  test("intoWorkday moves lunch to 13:00 and a Friday evening to Monday 09:00", () => {
    expect(intoWorkday(at("2026-03-04T12:30:00Z"), m)?.toISOString()).toBe("2026-03-04T13:00:00.000Z");
    expect(intoWorkday(at("2026-03-06T17:30:00Z"), m)?.toISOString()).toBe("2026-03-09T09:00:00.000Z");
  });
  test("a time already inside is returned as it is", () => {
    expect(intoWorkday(at("2026-03-04T10:00:00Z"), m)?.toISOString()).toBe("2026-03-04T10:00:00.000Z");
  });
  test("a workday made only of lunch has no window", () => {
    expect(intoWorkday(at("2026-03-04T10:00:00Z"), { ...m, warmup_start: "12:00", warmup_end: "13:00" })).toBeNull();
  });
});

describe("placement adjustment", () => {
  test("a healthy mailbox cuts its target for 48 hours while the hold lasts 72 hours", () => {
    const latest_at = day(10).toISOString();
    const recent = { latest_at, frozen_ms: 86_400_000 };
    expect(dailyTarget(START, day(11), "UTC", "healthy", null, recent)).toBe(15);
    expect(dailyTarget(START, day(11), "UTC", "watch", null, recent)).toBe(20);
    expect(dailyTarget(START, day(11), "UTC", "throttled", null, recent)).toBe(10);
    expect(dailyTarget(START, day(12), "UTC", "healthy", null, { ...recent, frozen_ms: 2 * 86_400_000 })).toBe(15);
    expect(dailyTarget(START, day(12.5), "UTC", "healthy", null, { ...recent, frozen_ms: 2.5 * 86_400_000 })).toBe(20);
    expect(placementFreezeUntil(recent, day(12.5))).toEqual(day(13));
    expect(placementFreezeUntil(recent, day(13))).toBeNull();
  });

  test("rounds the cut to a whole message and retains a positive heartbeat", () => {
    expect([0, 1, 2, 20].map(applyPlacementCut)).toEqual([0, 1, 2, 15]);
  });
});

describe("gaps: warmup volume policy", () => {
  test("TestTargetClampsToBaseCeilingAndCampaignCap", () => {
    expect([0, 5, 500].map((days) => warmupBaseTarget(true, days, false))).toEqual([10, 15, 40]);
    expect(warmupBaseTarget(false, 500, false)).toBe(5);
    expect(dailyTarget(START, day(500), "UTC", "healthy", null, undefined, true)).toBe(5);
    expect(dailyTarget(START, day(500), "UTC", "throttled", null, undefined, true)).toBe(2);
  });
  test("TestColdCeilingClimbsAndClamps", () => {
    expect(coldCeiling(50, 0, 100)).toBe(5);
    expect(coldCeiling(50, 2, 100)).toBe(15);
    expect(coldCeiling(50, 90, 0)).toBe(5);
    expect(coldCeiling(50, 90, 2)).toBe(7);
    expect(coldCeiling(12, 90, 100)).toBe(12);
  });
});
