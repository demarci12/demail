import "server-only";
import { createHash, createHmac } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { unsubscribeTokenUrls, verifyUnsubscribe } from "./unsubscribe";

const TICKET = /^[A-Za-z0-9_-]{21}[AQgw]$/;
const PURPOSE = "demail:unsubscribe-ticket:v1";
const VALIDITY_MS = 365 * 24 * 60 * 60 * 1000;
type Admin = ReturnType<typeof createAdminClient>;
type Delivery = { orgId: string; contactId: string; key: string; anchor: string };

export function isUnsubscribeTicket(token: string): boolean {
  return token.length === 22 && TICKET.test(token);
}

function ticketDigest(ticket: string): string {
  return createHash("sha256").update(ticket).digest("hex");
}

async function ensureTicket(admin: Admin, key: Buffer, delivery: Delivery) {
  const ticket = createHmac("sha256", key)
    .update(JSON.stringify([delivery.orgId, delivery.contactId, delivery.key, delivery.anchor]))
    .digest().subarray(0, 16).toString("base64url");
  const digest = ticketDigest(ticket);
  const { data: ready, error } = await admin.rpc("ensure_unsubscribe_ticket", {
    p_digest: digest,
    p_org: delivery.orgId,
    p_contact: delivery.contactId,
    p_anchor: delivery.anchor,
  });
  return { ticket, ready, error };
}

export async function ticketUnsubscribeUrls(admin: Admin, base: string, secret: string, delivery: Delivery, now = new Date()) {
  const key = createHmac("sha256", secret).update(PURPOSE).digest();
  const original = await ensureTicket(admin, key, delivery);
  if (original.error) return null;
  if (original.ready) return unsubscribeTokenUrls(base, original.ticket);

  const anchorMs = Date.parse(delivery.anchor);
  const elapsed = now.getTime() - anchorMs;
  if (!Number.isFinite(elapsed) || elapsed < VALIDITY_MS) return null;
  const period = Math.floor(elapsed / VALIDITY_MS);
  if (period > 1) {
    const anchor = new Date(anchorMs + (period - 1) * VALIDITY_MS).toISOString();
    const previous = await ensureTicket(admin, key, { ...delivery, anchor });
    if (previous.error) return null;
    if (previous.ready) return unsubscribeTokenUrls(base, previous.ticket);
  }
  // Use a new issuance anchor for an older delivery after its original ticket expires.
  const anchor = new Date(anchorMs + period * VALIDITY_MS).toISOString();
  const renewed = await ensureTicket(admin, key, { ...delivery, anchor });
  return !renewed.error && renewed.ready ? unsubscribeTokenUrls(base, renewed.ticket) : null;
}

export async function resolveUnsubscribeToken(token: string) {
  if (!isUnsubscribeTicket(token)) return verifyUnsubscribe(token);
  const { data } = await createAdminClient().from("unsubscribe_tickets")
    .select("organization_id, contact_id").eq("digest", ticketDigest(token))
    .gt("expires_at", new Date().toISOString()).maybeSingle();
  return data ? { orgId: data.organization_id, contactId: data.contact_id } : null;
}

export async function applyUnsubscribeTicket(ticket: string): Promise<boolean> {
  const { data, error } = await createAdminClient().rpc("apply_unsubscribe_ticket", { p_digest: ticketDigest(ticket) });
  if (error) throw new Error("Could not apply unsubscribe ticket");
  return data === true;
}
