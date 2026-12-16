import type { MeetingStatus } from "@/lib/database.types";
import type { MessageKey } from "@/lib/i18n";

export const DURATIONS = [15, 30, 45, 60, 90, 120] as const;
export const STATUS_KEY: Record<MeetingStatus, MessageKey> = {
  booked: "mt.st_booked", rescheduled: "mt.st_rescheduled", canceled: "mt.st_canceled", completed: "mt.st_completed", no_show: "mt.st_no_show",
};
export const STATUS_TONE: Record<MeetingStatus, string> = {
  booked: "bg-sky-50 text-sky-700", rescheduled: "bg-amber-50 text-amber-700", canceled: "bg-slate-100 text-slate-500",
  completed: "bg-emerald-50 text-emerald-700", no_show: "bg-rose-50 text-rose-700",
};
export const ERROR_KEY: Record<string, MessageKey> = {
  viewer: "mt.err.viewer", title: "mt.err.title", start: "mt.err.start", url: "mt.err.url", email: "mt.err.email", refs: "mt.err.refs", save: "mt.err.save",
};
export const isOpen = (s: MeetingStatus) => s === "booked" || s === "rescheduled";
