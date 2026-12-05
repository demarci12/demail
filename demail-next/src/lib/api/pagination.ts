import { ApiError } from "./errors";

export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;

export const isUuid = (s: string) => UUID.test(s);

// An opaque keyset position: the last row's created_at and id.
export type Cursor = { t: string; id: string };

export const encodeCursor = (c: Cursor) => Buffer.from(JSON.stringify([c.t, c.id])).toString("base64url");

export function decodeCursor(raw: string): Cursor {
  const bad = () => new ApiError(400, "invalid_cursor", "The cursor is not valid. Use the next_cursor of a previous response unchanged.");
  if (raw.length > 200) throw bad();
  try {
    const v: unknown = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    if (!Array.isArray(v) || v.length !== 2 || typeof v[0] !== "string" || typeof v[1] !== "string") throw bad();
    if (!ISO.test(v[0]) || Number.isNaN(Date.parse(v[0])) || !UUID.test(v[1])) throw bad();
    return { t: v[0], id: v[1] };
  } catch (e) {
    throw e instanceof ApiError ? e : bad();
  }
}

export function parseLimit(raw: string | null): number {
  const bad = () => new ApiError(400, "invalid_limit", `limit must be a whole number from 1 to ${MAX_LIMIT}.`);
  if (raw === null) return DEFAULT_LIMIT;
  if (!/^\d{1,4}$/.test(raw)) throw bad();
  const n = Number(raw);
  if (n < 1 || n > MAX_LIMIT) throw bad();
  return n;
}

// PostgREST or-filter for rows after the cursor, ordered by (created_at, id) ascending. Inputs are validated by decodeCursor.
export const afterCursorFilter = (c: Cursor) => `created_at.gt.${c.t},and(created_at.eq.${c.t},id.gt.${c.id})`;

export const olderThreadFilter = (c: Cursor) => `last_message_at.lt.${c.t},and(last_message_at.eq.${c.t},id.lt.${c.id})`;

// rows holds limit + 1 rows when more exist.
export function pageOf<T extends { created_at: string; id: string }>(rows: T[], limit: number) {
  const more = rows.length > limit;
  const data = more ? rows.slice(0, limit) : rows;
  const last = data[data.length - 1];
  return { data, pagination: { limit, has_more: more, next_cursor: more && last ? encodeCursor({ t: last.created_at, id: last.id }) : null } };
}
