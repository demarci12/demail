import { createHash } from "node:crypto";
import { afterEach, expect, test, vi } from "vitest";
import { POST } from "@/app/api/unsubscribe/[token]/route";
import { createAdminClient } from "@/lib/supabase/admin";
import { isUnsubscribeTicket, resolveUnsubscribeToken, ticketUnsubscribeUrls } from "@/lib/unsubscribe-tickets";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

afterEach(() => {
  vi.clearAllMocks();
});

const ORG = "11111111-1111-4111-8111-111111111111";
const CONTACT = "22222222-2222-4222-8222-222222222222";
const BASE = "https://demail.example";
const SECRET = "a".repeat(32);
const delivery = { orgId: ORG, contactId: CONTACT, key: "enrollment:0", anchor: "2026-01-01T00:00:00Z" };

test("sends the same 22-character bearer in both links and persists only its deterministic digest", async () => {
  const rpc = vi.fn().mockResolvedValue({ data: true });
  const admin = { rpc } as unknown as ReturnType<typeof createAdminClient>;
  const issued = (await ticketUnsubscribeUrls(admin, BASE, SECRET, delivery))!;
  const token = issued.browser.split("/").at(-1)!;
  const digest = createHash("sha256").update(token).digest("hex");
  expect(isUnsubscribeTicket(token)).toBe(true);
  expect(token).toHaveLength(22);
  expect(isUnsubscribeTicket(`${ORG}.${CONTACT}.${"x".repeat(43)}`)).toBe(false);
  expect(issued.oneClick).toBe(`${BASE}/api/unsubscribe/${token}`);
  expect(await ticketUnsubscribeUrls(admin, BASE, SECRET, delivery)).toEqual(issued);
  expect(rpc.mock.calls).toEqual(Array(2).fill([
    "ensure_unsubscribe_ticket", { p_digest: digest, p_org: ORG, p_contact: CONTACT, p_anchor: delivery.anchor },
  ]));
  const otherStep = await ticketUnsubscribeUrls(admin, BASE, SECRET, { ...delivery, key: "enrollment:1" });
  expect(otherStep?.browser).not.toBe(issued.browser);
  rpc.mockResolvedValueOnce({ data: false });
  expect(await ticketUnsubscribeUrls(admin, BASE, SECRET, delivery, new Date("2026-02-01"))).toBeNull();
});

test("an older enrollment gets a distinct ticket if its original ticket is unavailable", async () => {
  const rpc = vi.fn().mockResolvedValue({ data: true });
  const admin = { rpc } as unknown as ReturnType<typeof createAdminClient>;
  const now = new Date("2027-02-01");
  const original = await ticketUnsubscribeUrls(admin, BASE, SECRET, delivery, now);
  rpc.mockResolvedValueOnce({ data: false });
  const renewed = await ticketUnsubscribeUrls(admin, BASE, SECRET, delivery, now);
  expect(renewed?.browser).toBeTruthy();
  expect(renewed).not.toEqual(original);
  expect(rpc.mock.lastCall?.[1]).toMatchObject({ p_anchor: "2027-01-01T00:00:00.000Z" });
  rpc.mockResolvedValueOnce({ data: false });
  expect(await ticketUnsubscribeUrls(admin, BASE, SECRET, delivery, now)).toEqual(renewed);
  rpc.mockResolvedValueOnce({ data: false });
  expect(await ticketUnsubscribeUrls(admin, BASE, SECRET, delivery, new Date("2028-01-02"))).toEqual(renewed);
});

test("confirmation resolves a ticket by digest and expiry without writing; one-click POST redeems it", async () => {
  const token = "A".repeat(22);
  const digest = createHash("sha256").update(token).digest("hex");
  const rpc = vi.fn().mockResolvedValue({ data: true });
  const maybeSingle = vi.fn().mockResolvedValue({ data: { organization_id: ORG, contact_id: CONTACT } });
  const gt = vi.fn().mockReturnValue({ maybeSingle });
  const eq = vi.fn().mockReturnValue({ gt });
  const select = vi.fn().mockReturnValue({ eq });
  const from = vi.fn().mockReturnValue({ select });
  vi.mocked(createAdminClient).mockReturnValue({ rpc, from } as unknown as ReturnType<typeof createAdminClient>);
  expect(await resolveUnsubscribeToken(token)).toEqual({ orgId: ORG, contactId: CONTACT });
  expect(from).toHaveBeenCalledWith("unsubscribe_tickets");
  expect(eq).toHaveBeenCalledWith("digest", digest);
  expect(gt).toHaveBeenCalledWith("expires_at", expect.any(String));
  expect(rpc).not.toHaveBeenCalled();
  const post = () => POST(new Request(`${BASE}/api/unsubscribe/${token}`, { method: "POST" }), { params: Promise.resolve({ token }) });
  expect((await post()).status).toBe(200);
  expect(rpc).toHaveBeenCalledWith("apply_unsubscribe_ticket", { p_digest: digest });
  rpc.mockResolvedValueOnce({ data: false });
  expect((await post()).status).toBe(400);
});
