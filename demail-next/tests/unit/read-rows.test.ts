import { describe, expect, test } from "vitest";
import { readRows } from "@/lib/read-rows";

const table = (n: number) => async (from: number, to: number) => ({ data: Array.from({ length: n }, (_, i) => i).slice(from, Math.min(to + 1, from + 1000)), error: null });

describe("readRows", () => {
  test("reads past the 1,000 rows one answer holds", async () => {
    for (const n of [0, 999, 1000, 2500]) expect((await readRows(table(n))).data).toEqual(Array.from({ length: n }, (_, i) => i));
  });
  test("stops at its cap", async () => expect((await readRows(table(5000), 1500)).data).toHaveLength(1500));
  test("a failed page never passes for a full answer", async () => {
    const page = async (from: number) => (from === 0 ? { data: Array(1000).fill(0), error: null } : { data: null, error: { code: "x" } });
    expect(await readRows(page)).toEqual({ data: null, error: { code: "x" } });
  });
});
