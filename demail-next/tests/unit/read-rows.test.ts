import { describe, expect, test, vi } from "vitest";
import { readRows } from "@/lib/read-rows";

const table = (n: number) => vi.fn(async (from: number, to: number, options: { count?: "exact" }) => ({
  data: Array.from({ length: Math.min(n, to + 1) - from }, (_, i) => i + from),
  error: null, count: options.count ? n : null,
}));

describe("complete report reads", () => {
  test.each([0, 999, 1000, 1500, 2000, 2500])("reads %i rows without an extra page", async n => {
    const page = table(n);
    const { data } = await readRows(page);
    expect(data).toEqual(Array.from({ length: n }, (_, i) => i));
    expect(page).toHaveBeenCalledTimes(Math.max(1, Math.ceil(n / 1000)));
    expect(page.mock.calls.filter(call => call[2].count)).toHaveLength(1);
  });
  test("accepts exactly the cap and rejects larger totals before loading subsequent pages", async () => {
    expect((await readRows(table(1500), 1500)).data).toHaveLength(1500);
    const tooMany = table(1501);
    expect((await readRows(tooMany, 1500)).data).toBeNull();
    expect(tooMany).toHaveBeenCalledTimes(1);
  });
  test.each([null, -1, 0, 2, NaN])("refuses a missing or inconsistent count %s", async count => {
    expect((await readRows(async () => ({ data: [1], count, error: null }))).data).toBeNull();
  });
  test("a failed or shortened second page invalidates the first", async () => {
    for (const error of [null, { code: "x" }]) {
      const first = table(1002);
      const result = await readRows((from, to, options) => from === 0 ? first(from, to, options)
        : Promise.resolve({ data: [1000], count: null, error }));
      expect(result.data).toBeNull();
      expect(result.error).toEqual(error ?? { code: "incomplete_rows" });
    }
  });
});
