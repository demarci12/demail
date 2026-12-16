"use client";
import { useState, useSyncExternalStore } from "react";

type Style = "datetime" | "time" | "date";
const OPTS: Record<Style, Intl.DateTimeFormatOptions> = {
  datetime: { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" },
  time: { hour: "2-digit", minute: "2-digit" },
  date: { weekday: "short", month: "short", day: "numeric" },
};
const noop = () => () => {};
// True only in the browser, so server and first client render agree and the browser's timezone is used after hydration.
const useInBrowser = () => useSyncExternalStore(noop, () => true, () => false);

// The server has no idea of the viewer's timezone, so the time is formatted in the browser.
export function LocalTime({ iso, locale, style = "datetime" }: { iso: string; locale: string; style?: Style }) {
  const browser = useInBrowser();
  const text = browser ? new Intl.DateTimeFormat(locale === "hu" ? "hu-HU" : "en-US", OPTS[style]).format(new Date(iso)) : iso.slice(0, 16).replace("T", " ");
  return <time dateTime={iso}>{text}</time>;
}

function toLocalInput(iso: string | null | undefined) {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// A datetime-local field that submits the moment as an ISO instant, read in the browser's timezone.
export function LocalDateTimeInput({ name, defaultIso, required, disabled }: { name: string; defaultIso?: string | null; required?: boolean; disabled?: boolean }) {
  const browser = useInBrowser();
  const [typed, setTyped] = useState<string | null>(null);
  const local = typed ?? (browser ? toLocalInput(defaultIso) : "");
  const time = local ? new Date(local) : null;
  const iso = time && !Number.isNaN(time.getTime()) ? time.toISOString() : "";
  return (
    <>
      <input type="datetime-local" value={local} onChange={(e) => setTyped(e.target.value)} required={required} disabled={disabled}
        className="h-8 w-full rounded-md border border-slate-200 bg-white px-2.5 text-[13px] text-slate-900 shadow-xs focus:border-sky-400 focus:ring-2 focus:ring-sky-100 focus:outline-none disabled:bg-slate-50" />
      <input type="hidden" name={name} value={iso} />
    </>
  );
}
