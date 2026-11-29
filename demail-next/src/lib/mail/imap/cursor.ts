// Per-folder UID cursor stored in mailbox_sync_state.cursor as JSON. Pure.
export type FolderCursor = { validity: number; uid: number };
export type ImapCursor = { v: 1; f: Record<string, FolderCursor> };

export function parseCursor(raw: string | null): ImapCursor {
  if (!raw) return { v: 1, f: {} };
  try {
    const o = JSON.parse(raw) as ImapCursor;
    if (o && o.v === 1 && o.f && typeof o.f === "object") return o;
  } catch {
    // An unreadable cursor is treated as a first run.
  }
  return { v: 1, f: {} };
}

export const serializeCursor = (c: ImapCursor) => JSON.stringify(c);

export type Plan =
  // First run: remember where the folder ends, read nothing.
  | { mode: "baseline"; cursor: FolderCursor }
  // The server renumbered the folder: UIDs are void, so look back a bounded window once.
  | { mode: "since"; cursor: FolderCursor }
  // Normal run: read UIDs above the stored one.
  | { mode: "range"; from: number; cursor: FolderCursor };

export function planFolder(stored: FolderCursor | undefined, uidValidity: number, uidNext: number): Plan {
  const end = Math.max(0, uidNext - 1);
  if (!stored) return { mode: "baseline", cursor: { validity: uidValidity, uid: end } };
  if (stored.validity !== uidValidity) return { mode: "since", cursor: { validity: uidValidity, uid: end } };
  return { mode: "range", from: stored.uid + 1, cursor: stored };
}

// Takes the lowest `limit` UIDs above `last` (servers return the highest one for `n:*` even when it is not above n).
// The cursor moves to the highest UID taken, so a capped run continues where it stopped next tick.
export function takeUids(found: number[], last: number, limit: number): { uids: number[]; uid: number; capped: boolean } {
  const fresh = [...new Set(found)].filter((u) => u > last).sort((a, b) => a - b);
  const uids = fresh.slice(0, Math.max(0, limit));
  return { uids, uid: uids.length ? uids[uids.length - 1] : last, capped: fresh.length > uids.length };
}

// For the `since` mode the newest `limit` are kept: older mail is not worth the budget.
export function newestUids(found: number[], limit: number): number[] {
  return [...new Set(found)].sort((a, b) => a - b).slice(-Math.max(0, limit));
}
