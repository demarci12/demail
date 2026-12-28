import { createClient } from "@supabase/supabase-js";
import { expect, test, vi } from "vitest";
import { saveSenders } from "@/app/app/campaigns/actions";
import { getOrgContext } from "@/lib/org";
import { translator } from "@/lib/i18n";
import { getT } from "@/lib/i18n/server";

vi.mock("@/lib/org", () => ({ getOrgContext: vi.fn() }));
vi.mock("@/lib/i18n/server", () => ({ getT: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw Error(decodeURIComponent(url)); } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const org = "11111111-1111-4111-8111-111111111111";
const id = "22222222-2222-4222-8222-222222222222";
const mailbox = "33333333-3333-4333-8333-333333333333";

test.each(["draft", "paused", "active", "completed", "stale", "partial", "invalid", "race", "viewer", "resend", "empty", "clear"])(
  "sender edits enforce workspace and campaign state (%s)", async mode => {
    const calls: unknown[] = [];
    const client = createClient("https://db.example.test", "mock", {
      auth: { persistSession: false },
      global: { fetch: async (input, init) => {
        const url = new URL(String(input));
        if (url.pathname.endsWith("/save_reviewed_senders")) {
          calls.push(JSON.parse(String(init?.body)));
          return mode === "race" || mode === "stale" ? Response.json({ code: "PT409" }, { status: 409 }) : Response.json(mode === "clear" ? 0 : 1);
        }
        if (url.searchParams.get("organization_id") !== "eq." + org) throw Error("Missing scope");
        switch (url.pathname.split("/").pop()) {
          case "campaigns": return Response.json([{ id, status: ["paused", "completed", "active"].includes(mode) ? mode : "draft" }]);
          case "mailboxes": return Response.json([{ id: mailbox, provider: mode === "resend" ? "resend" : "google", mailbox_servers: null }]);
          default: throw Error("Unexpected request");
        }
      } },
    });
    vi.mocked(getOrgContext).mockResolvedValue({ supabase: client, org: { id: org }, canWrite: mode !== "viewer" } as unknown as Awaited<ReturnType<typeof getOrgContext>>);
    vi.mocked(getT).mockResolvedValue(translator("en"));
    const form = new FormData();
    form.set("previousSenders", mode === "partial" ? "[" : JSON.stringify(mode === "stale" ? [] : [mailbox]));
    if (mode !== "empty" && mode !== "clear") form.append("mailbox", mailbox);
    if (mode === "clear") form.set("confirmEmpty", "1");
    if (mode === "invalid") form.append("mailbox", "bad");
    form.set("review", "1");
    const saved = mode === "draft" || mode === "paused" || mode === "clear";
    await expect(saveSenders(id, form)).rejects.toThrow(saved ? "/review" : "?error=");
    expect(calls).toEqual(saved || mode === "race" || mode === "stale" ? [{
      p_org: org, p_campaign: id, p_mailbox_ids: mode === "clear" ? [] : [mailbox], p_expected: mode === "stale" ? [] : [mailbox],
    }] : []);
  },
);
