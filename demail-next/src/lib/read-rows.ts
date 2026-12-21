const PAGE = 1000;
type Page<T> = { data: T[] | null; error: unknown };

// The database answers with at most 1,000 rows however many are asked for, so a total counted from rows reads page after page.
// The query needs an order that never ties, or rows could be skipped or read twice. A failed page fails the whole read.
export async function readRows<T>(page: (from: number, to: number) => PromiseLike<Page<T>>, cap = 50_000): Promise<Page<T>> {
  const rows: T[] = [];
  for (let from = 0; from < cap; from += PAGE) {
    const { data, error } = await page(from, Math.min(from + PAGE, cap) - 1);
    if (error || !data) return { data: null, error };
    rows.push(...data);
    if (data.length < PAGE) break;
  }
  return { data: rows, error: null };
}
