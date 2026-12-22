"use client";
import { useState, useSyncExternalStore } from "react";
import { useLocale } from "@/lib/i18n/client";
import { TIME_MARK } from "@/lib/time-mark";

type Style = "datetime" | "time" | "date" | "day" | "short" | "md";
const OPTS: Record<Style, Intl.DateTimeFormatOptions> = {
  datetime: { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" },
  time: { hour: "2-digit", minute: "2-digit" },
  date: { weekday: "short", month: "short", day: "numeric" },
  day: { year: "numeric", month: "short", day: "numeric" },
  short: { month: "short", day: "numeric" },
  md: { month: "short", day: "numeric" },
};
const noop = () => () => {};
// True only in the browser, so server and first client render agree and the browser's timezone is used after hydration.
const useInBrowser = () => useSyncExternalStore(noop, () => true, () => false);

// The server has no idea of the viewer's timezone, so the time is formatted in the browser.
export function LocalTime({ iso, locale, style = "datetime", hint }: { iso: string; locale?: string; style?: Style; hint?: string }) {
  const browser = useInBrowser();
  const reader = useLocale();
  const d = new Date(iso);
  // "short" is the time for today and the date otherwise, judged on the reader's own calendar day.
  const opts = style === "short" && d.toDateString() === new Date().toDateString() ? OPTS.time : OPTS[style];
  const text = browser ? new Intl.DateTimeFormat((locale ?? reader) === "hu" ? "hu-HU" : "en-US", opts).format(d) : iso.slice(0, style === "day" || style === "short" || style === "md" ? 10 : 16).replace("T", " ");
  // hint is a translated tooltip with TIME_MARK where the full date goes.
  const title = hint && browser ? hint.replace(TIME_MARK, new Intl.DateTimeFormat((locale ?? reader) === "hu" ? "hu-HU" : "en-US", OPTS.day).format(d)) : undefined;
  return <time dateTime={iso} title={title}>{text}</time>;
}

// Where a translated sentence holds a time: pass the sentence with TIME_MARK in the time's place.
export function LocalTimeIn({ text, iso, style = "datetime" }: { text: string; iso: string; style?: Style }) {
  const [before, ...rest] = text.split(TIME_MARK);
  return <>{before}<LocalTime iso={iso} style={style} />{rest.join("")}</>;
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
