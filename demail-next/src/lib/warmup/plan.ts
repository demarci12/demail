import { localDayStart, nextWindowStart, isInWindow, parseTime, type Window } from "@/lib/send/schedule";
export const WARMUP_START_SHARE = 0.6;
export const MIN_GAP_MS = 4 * 60_000;
const WEEKDAYS = 0b0111110;
const NOON = 12 * 60;
const ONE = 13 * 60;
export type Band = "healthy" | "watch" | "throttled" | "paused";
export type PlacementSignal = { frozen_ms: number; latest_at: string | null };
type Workday = { timezone: string; warmup_start: string; warmup_end: string };
const SOFT_SIGNAL_MS = 48 * 3_600_000;
const HOLD_MS = 72 * 3_600_000;
const ACTIVE_CAMPAIGN_CAP = 5;

export function warmupBaseTarget(enabled: boolean, days: number, inCampaign: boolean): number {
  if (!enabled) return ACTIVE_CAMPAIGN_CAP;
  return Math.min(inCampaign ? ACTIVE_CAMPAIGN_CAP : 40, 10 + Math.max(0, days));
}

export function placementFreezeUntil(signal: PlacementSignal | undefined, now: Date): Date | null {
  if (!signal?.latest_at) return null;
  const until = new Date(Date.parse(signal.latest_at) + HOLD_MS);
  return until > now ? until : null;
}

export function applyPlacementCut(target: number): number {
  return target > 0 ? Math.max(1, Math.round(target * 0.75)) : target;
}

// Compute the daily target from the mailbox's local calendar and elapsed placement holds.
export function dailyTarget(startedAt: string | null, now: Date, timezone: string, band: Band, bandChangedAt?: string | null, placement?: PlacementSignal, inCampaign = false): number {
  const bandRef = band === "throttled" && bandChangedAt ? Math.min(now.getTime(), Date.parse(bandChangedAt)) : now.getTime();
  const ref = new Date(bandRef - (placement?.frozen_ms ?? 0));
  const from = startedAt ? localDayStart(new Date(startedAt), timezone).getTime() : localDayStart(now, timezone).getTime();
  const days = Math.max(0, Math.round((localDayStart(ref, timezone).getTime() - from) / 86_400_000));
  const base = warmupBaseTarget(true, days, inCampaign);
  if (band === "throttled") return Math.max(1, Math.floor(base / 2));
  const latest = placement?.latest_at;
  return band === "healthy" && latest && Date.parse(latest) >= now.getTime() - SOFT_SIGNAL_MS ? applyPlacementCut(base) : base;
}
function fmt(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}
// Monday to Friday, inside the mailbox workday, outside 12:00 to 13:00 local.
function windows(m: Workday): Window[] {
  const start = parseTime(m.warmup_start);
  const end = parseTime(m.warmup_end);
  const out: Window[] = [];
  if (start < NOON) out.push({ timezone: m.timezone, sendDays: WEEKDAYS, start: fmt(start), end: fmt(Math.min(end, NOON)) });
  if (end > ONE) out.push({ timezone: m.timezone, sendDays: WEEKDAYS, start: fmt(Math.max(start, ONE)), end: fmt(end) });
  return out;
}
export function inWorkday(now: Date, m: Workday): boolean {
  return windows(m).some((w) => isInWindow(now, w));
}
// The first moment at or after `at` that is inside the workday, or null when the mailbox has none.
export function intoWorkday(at: Date, m: Workday): Date | null {
  const times = windows(m)
    .map((w) => nextWindowStart(at, w))
    .filter((d): d is Date => d !== null);
  return times.length === 0 ? null : new Date(Math.min(...times.map((d) => d.getTime())));
}
