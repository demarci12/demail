import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { BookingProvider, Database, MeetingStatus } from "@/lib/database.types";
import { cleanText, isHttpsUrl } from "@/lib/input";
import { publicEnv } from "@/lib/env";

export const BOOKING_PROVIDERS: readonly BookingProvider[] = ["cal", "calendly"];
export const TOKEN_RE = /^[A-Za-z0-9_-]{32,64}$/;
const CALENDLY_TOLERANCE_S = 300;
type Admin = SupabaseClient<Database>;

export function isBookingProvider(v: unknown): v is BookingProvider {
  return v === "cal" || v === "calendly";
}
export const newBookingToken = () => randomBytes(24).toString("base64url");
export const newSigningSecret = () => randomBytes(32).toString("base64url");
export function bookingWebhookUrl(provider: BookingProvider, token: string) {
  return new URL(`/api/webhooks/booking/${provider}/${token}`, publicEnv().NEXT_PUBLIC_APP_URL).toString();
}

function hmacHex(secret: string, data: string) {
  return createHmac("sha256", secret).update(data).digest();
}
function sameHex(expected: Buffer, given: string) {
  if (!/^[0-9a-f]+$/i.test(given)) return false;
  const buf = Buffer.from(given, "hex");
  return buf.length === expected.length && timingSafeEqual(buf, expected);
}
// Cal.com: hex HMAC-SHA256 of the raw body in X-Cal-Signature-256.
export function verifyCal(secret: string, body: string, header: string | null) {
  return !!header && sameHex(hmacHex(secret, body), header.trim());
}
// Calendly: "t=<unix>,v1=<hex>" over `${t}.${body}`, refused outside a five-minute window.
export function verifyCalendly(secret: string, body: string, header: string | null, nowS: number) {
  if (!header) return false;
  const parts = new Map(header.split(",").map((p) => p.trim().split("=", 2) as [string, string]));
  const t = parts.get("t");
  const v1 = parts.get("v1");
  if (!t || !v1 || !/^\d+$/.test(t) || Math.abs(nowS - Number(t)) > CALENDLY_TOLERANCE_S) return false;
  return sameHex(hmacHex(secret, `${t}.${body}`), v1);
}

export type BookingEvent = {
  kind: "created" | "rescheduled" | "canceled" | "moved";
  id: string;
  // created/rescheduled: the booking this one replaces; moved: the booking that replaces this one.
  otherId: string | null;
  title: string;
  startsAt: string | null;
  endsAt: string | null;
  email: string | null;
  name: string | null;
  joinUrl: string | null;
  location: string | null;
  reason: string | null;
};
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const extId = (v: unknown) => {
  const s = str(v);
  return s && s.length <= 200 ? s : null;
};
function iso(v: unknown) {
  const s = str(v);
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) || d.getUTCFullYear() < 2000 || d.getUTCFullYear() > 2100 ? null : d.toISOString();
}
const httpsOrNull = (v: unknown) => {
  const s = str(v);
  return s && isHttpsUrl(s) ? s : null;
};
const email = (v: unknown) => {
  const s = str(v)?.toLowerCase() ?? null;
  return s && s.length <= 320 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : null;
};
const text = (v: unknown, max: number) => cleanText(v, max) || null;

// Returns null for events Demail does not track (pings, other triggers, malformed payloads).
export function parseCal(raw: unknown): BookingEvent | null {
  const root = obj(raw);
  const p = obj(root.payload);
  const triggers: Record<string, BookingEvent["kind"]> = { BOOKING_CREATED: "created", BOOKING_RESCHEDULED: "rescheduled", BOOKING_CANCELLED: "canceled" };
  const kind = Object.hasOwn(triggers, String(root.triggerEvent)) ? triggers[String(root.triggerEvent)] : undefined;
  const id = extId(p.uid);
  if (!kind || !id) return null;
  const guest = obj(Array.isArray(p.attendees) ? p.attendees[0] : null);
  const loc = str(p.location);
  return {
    kind,
    id,
    otherId: kind === "rescheduled" ? extId(p.rescheduleUid) ?? extId(p.fromReschedule) : null,
    title: text(p.title ?? p.eventTitle, 200) ?? "Booked call",
    startsAt: iso(p.startTime),
    endsAt: iso(p.endTime),
    email: email(guest.email),
    name: text(guest.name, 120),
    joinUrl: httpsOrNull(obj(p.metadata).videoCallUrl) ?? httpsOrNull(loc),
    location: loc && !isHttpsUrl(loc) ? text(loc, 200) : null,
    reason: text(p.cancellationReason, 500),
  };
}

export function parseCalendly(raw: unknown): BookingEvent | null {
  const root = obj(raw);
  const p = obj(root.payload);
  const id = extId(p.uri);
  if (!id || (root.event !== "invitee.created" && root.event !== "invitee.canceled")) return null;
  const ev = obj(p.scheduled_event);
  const where = obj(ev.location);
  const base = {
    id,
    title: text(ev.name, 200) ?? "Booked call",
    startsAt: iso(ev.start_time),
    endsAt: iso(ev.end_time),
    email: email(p.email),
    name: text(p.name, 120),
    joinUrl: httpsOrNull(where.join_url),
    location: text(where.location, 200),
    reason: text(obj(p.cancellation).reason, 500),
  };
  if (root.event === "invitee.created") {
    const old = extId(p.old_invitee);
    return { ...base, kind: old ? "rescheduled" : "created", otherId: old };
  }
  const next = p.rescheduled === true ? extId(p.new_invitee) : null;
  return { ...base, kind: next ? "moved" : "canceled", otherId: next };
}

const KEEP: MeetingStatus[] = ["completed", "no_show"];
type Found = { id: string; status: MeetingStatus; contact_id: string | null; deal_id: string | null };

async function link(admin: Admin, org: string, address: string | null) {
  if (!address) return { contact_id: null, deal_id: null };
  const { data: contact } = await admin
    .from("contacts")
    .select("id")
    .eq("organization_id", org)
    .ilike("email", address.replace(/[\\%_]/g, "\\$&"))
    .limit(1)
    .maybeSingle();
  if (!contact) return { contact_id: null, deal_id: null };
  const { data: deal } = await admin
    .from("deals")
    .select("id")
    .eq("organization_id", org)
    .eq("contact_id", contact.id)
    .eq("status", "open")
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return { contact_id: contact.id, deal_id: deal?.id ?? null };
}

// Writes one booking event as a meeting. Idempotent on (workspace, source, external id): replays only rewrite the same row.
export async function applyBookingEvent(admin: Admin, org: string, provider: BookingProvider, e: BookingEvent): Promise<"ok" | "error"> {
  const source = provider === "cal" ? "calcom" : "calendly";
  const find = async (externalId: string | null): Promise<Found | null> => {
    if (!externalId) return null;
    const { data } = await admin
      .from("meetings")
      .select("id, status, contact_id, deal_id")
      .eq("organization_id", org)
      .eq("source", source)
      .eq("external_event_id", externalId)
      .maybeSingle();
    return data;
  };
  const times = () => {
    if (!e.startsAt) return {};
    const ends = e.endsAt && e.endsAt > e.startsAt ? e.endsAt : null;
    return { starts_at: e.startsAt, ends_at: ends };
  };
  const details = () => ({
    title: e.title,
    ...times(),
    ...(e.email ? { invitee_email: e.email } : {}),
    ...(e.name ? { invitee_name: e.name } : {}),
    ...(e.joinUrl ? { join_url: e.joinUrl } : {}),
    ...(e.location ? { location: e.location } : {}),
  });
  const update = async (row: Found, patch: Database["public"]["Tables"]["meetings"]["Update"]) => {
    const links = !row.contact_id ? await link(admin, org, e.email) : {};
    const { error } = await admin.from("meetings").update({ ...links, ...patch }).eq("id", row.id).eq("organization_id", org);
    return error ? "error" : "ok";
  };

  if (e.kind === "canceled") {
    const row = await find(e.id);
    if (!row || KEEP.includes(row.status)) return "ok";
    return update(row, { status: "canceled", canceled_reason: e.reason });
  }
  if (e.kind === "moved") {
    // Calendly cancels the old invitee on a reschedule; the meeting follows the new one unless that already arrived.
    const row = await find(e.id);
    if (!row || !e.otherId) return "ok";
    const { error } = (await find(e.otherId))
      ? await admin.from("meetings").update({ status: "canceled", canceled_reason: e.reason }).eq("id", row.id).eq("organization_id", org)
      : await admin.from("meetings").update({ external_event_id: e.otherId, status: "rescheduled" }).eq("id", row.id).eq("organization_id", org);
    return error ? "error" : "ok";
  }

  const existing = (await find(e.id)) ?? (e.kind === "rescheduled" ? await find(e.otherId) : null);
  if (existing) {
    const status: MeetingStatus | undefined = e.kind === "rescheduled" && !KEEP.includes(existing.status) ? "rescheduled" : undefined;
    return update(existing, { ...details(), ...(status ? { status } : {}), ...(e.kind === "rescheduled" ? { external_event_id: e.id } : {}) });
  }
  if (!e.startsAt) return "ok";
  const { error } = await admin.from("meetings").insert({
    organization_id: org,
    source,
    external_event_id: e.id,
    status: e.kind === "rescheduled" ? "rescheduled" : "booked",
    ...details(),
    starts_at: e.startsAt,
    ...(await link(admin, org, e.email)),
  });
  if (!error) return "ok";
  // A concurrent delivery of the same booking won the insert; apply this one as an update.
  if (error.code === "23505") {
    const row = await find(e.id);
    return row ? update(row, details()) : "error";
  }
  return "error";
}
