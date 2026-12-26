const PAGE = 1000;
type Page<T> = { data: T[] | null; error: unknown; count: number | null };

// Totals need complete rows. Ask for the exact count on the first request only.
// The query must use a deterministic, unique order. Separate pages are not a transaction snapshot.
export async function readRows<T>(
  page: (from: number, to: number, options: { count?: "exact" }) => PromiseLike<Page<T>>,
  cap = 50_000,
): Promise<{ data: T[] | null; error: unknown }> {
  const rows: T[] = [];
  let total = 0;
  const incomplete = { data: null, error: { code: "incomplete_rows" } };
  if (!Number.isSafeInteger(cap) || cap <= 0) return incomplete;
  do {
    const from = rows.length;
    const to = Math.min(from + PAGE, from === 0 ? cap : total) - 1;
    const { data, error, count } = await page(from, to, from === 0 ? { count: "exact" } : {});
    if (error) return { data: null, error };
    if (from === 0) {
      if (count === null || !Number.isSafeInteger(count) || count < 0 || count > cap) return incomplete;
      total = count;
    }
    if (!data || (count !== null && count !== total) || data.length !== Math.min(to + 1, total) - from) {
      return incomplete;
    }
    rows.push(...data);
  } while (rows.length < total);
  return { data: rows, error: null };
}
