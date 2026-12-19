import { convertTemplate } from "./template";
import type { Note, NoteCode, SourceCampaign } from "./types";

export type DraftVariant = { label: string; subject: string; body_plain: string; active: boolean };
export type DraftStep = { type: "wait"; wait_seconds: number } | { type: "email"; subject: string; body_plain: string; variants: DraftVariant[] };
export type Draft = {
  name: string;
  stop_on_reply: boolean;
  daily_limit: number | null;
  timezone: string;
  send_days: number;
  send_start: string;
  send_end: string;
  track_opens: boolean;
  track_clicks: boolean;
  steps: DraftStep[];
  senders: string[];
  notes: Note[];
};

const DAY = 86_400;
const MAX_WAIT = 60 * DAY;
const MAX_SUBJECT = 500;
const MAX_BODY = 20_000;

// Turns a source campaign into the rows Demail stores, with a note for everything that changed on the way.
export function buildDraft(c: SourceCampaign): Draft {
  const notes = new Map<string, Note>();
  const note = (code: NoteCode, n?: number) => void notes.set(`${code}:${n ?? ""}`, n === undefined ? { code } : { code, n });
  for (const n of c.notes) note(n.code, n.n);

  const names = new Set(c.senders.map((s) => s.name.trim()));
  const sender = { name: names.size === 1 ? [...names][0] || null : null, email: c.senders.length === 1 ? c.senders[0].email : null };
  const convert = (text: string, kind: "subject" | "body") => {
    const r = convertTemplate(text, kind, sender);
    r.notes.forEach((code) => note(code));
    const max = kind === "subject" ? MAX_SUBJECT : MAX_BODY;
    if (r.text.length > max) note("text_cut");
    return r.text.slice(0, max).trim();
  };

  const steps: DraftStep[] = [];
  let emails = 0;
  let wait = 0;
  let lastSubject = "";
  for (const source of c.steps) {
    wait += Math.max(0, Math.round(source.waitMinutes * 60));
    const written = source.variants.map((v) => ({ subject: convert(v.subject, "subject"), body: convert(v.body, "body"), active: !v.disabled })).filter((v) => v.body);
    if (written.length === 0) {
      note("step_empty");
      continue;
    }
    const main = written.find((v) => v.active) ?? written[0];
    if (emails === 0 && !main.subject) note("subject_missing");
    // Demail sends follow-ups as replies in the first email's thread.
    if (emails > 0 && main.subject && main.subject !== lastSubject) note("followup_subject");
    const subject = main.subject || lastSubject || "(no subject)";
    if (emails > 0) {
      if (wait === 0) note("wait_added");
      if (wait > MAX_WAIT) note("wait_capped");
      steps.push({ type: "wait", wait_seconds: Math.min(wait || DAY, MAX_WAIT) });
    }
    const others = written.filter((v) => v !== main);
    if (others.length > 25) note("variants_extra");
    steps.push({
      type: "email",
      subject,
      body_plain: main.body,
      variants: others.slice(0, 25).map((v, i) => ({ label: String.fromCharCode(66 + i), subject: v.subject || subject, body_plain: v.body, active: v.active })),
    });
    lastSubject = subject;
    wait = 0;
    emails++;
  }
  if (emails === 0) note("no_steps");

  const schedule = readSchedule(c.schedule);
  if (!schedule.exact) note("schedule_default");
  return {
    name: cleanLine(c.name, 200) || "Imported campaign",
    stop_on_reply: c.stopOnReply,
    daily_limit: c.dailyLimit && c.dailyLimit >= 1 ? Math.min(Math.floor(c.dailyLimit), 100_000) : null,
    timezone: schedule.timezone,
    send_days: schedule.days,
    send_start: schedule.from,
    send_end: schedule.to,
    track_opens: c.trackOpens,
    track_clicks: c.trackClicks,
    steps,
    senders: [...new Set(c.senders.map((s) => s.email.toLowerCase()).filter(Boolean))],
    notes: [...notes.values()],
  };
}

function readSchedule(s: SourceCampaign["schedule"]) {
  const days = (s?.days ?? []).reduce((mask, d) => (Number.isInteger(d) && d >= 0 && d <= 6 ? mask | (1 << d) : mask), 0);
  const from = clock(s?.from ?? "");
  const to = clock(s?.to ?? "");
  const zone = validZone(s?.timezone ?? "");
  const hours = from !== null && to !== null && to > from;
  return {
    days: days || 62,
    from: hours ? from : "08:00",
    to: hours ? to : "18:00",
    timezone: zone ?? "UTC",
    exact: days > 0 && hours && zone !== null,
  };
}

// "9:00" and "09:00:00" become "09:00"; midnight as an end is the last minute of the day.
function clock(v: string): string | null {
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(v.trim());
  if (!m || Number(m[2]) > 59 || Number(m[1]) > 24) return null;
  if (Number(m[1]) === 24) return "23:59";
  return `${m[1].padStart(2, "0")}:${m[2]}`;
}

function validZone(tz: string): string | null {
  if (!tz.trim()) return null;
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz.trim() });
    return tz.trim();
  } catch {
    return null;
  }
}

// One line of visible text, safe to store.
export function cleanLine(v: string, max: number): string {
  return v.replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim().slice(0, max).trim();
}
