"use server";

import { randomBytes, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { getOrgContext } from "@/lib/org";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAudit } from "@/lib/audit";
import { getT } from "@/lib/i18n/server";
import type { MessageKey } from "@/lib/i18n";
import { recipientEsp } from "@/lib/send/esp-lookup";
import type { Esp } from "@/lib/send/esp";
import { pickThread, render } from "@/lib/warmup/library";
import { firstName } from "@/lib/warmup/run";
import { COOLDOWN_MS, pickSeeds, seedsFor } from "@/lib/placement/plan";
import { sendPlacementTest } from "@/lib/placement/send";

export async function runPlacementTest(formData: FormData) {
  const t = await getT();
  const { supabase, org, user, canWrite } = await getOrgContext();
  const fail = (key: MessageKey): never => redirect("/app/deliverability?error=" + encodeURIComponent(t(key)));
  if (!canWrite) return fail("pt.errRole");
  const senderId = z.uuid().safeParse(formData.get("mailbox"));
  if (!senderId.success) return fail("pt.errSender");
  const now = new Date();
  const [{ data: boxes }, { data: servers }, { data: health }, { data: pauses }, { data: suppressed }, { data: recent, error: recentError }] = await Promise.all([
    supabase.from("mailboxes").select("*").eq("organization_id", org.id),
    supabase.from("mailbox_servers").select("mailbox_id").eq("organization_id", org.id).not("imap_host", "is", null),
    supabase.from("mailbox_health").select("band").eq("organization_id", org.id).eq("mailbox_id", senderId.data).maybeSingle(),
    supabase.from("dnsbl_pauses").select("domain").eq("organization_id", org.id).eq("active", true),
    supabase.from("suppressed_recipients").select("email, expires_at").eq("organization_id", org.id),
    supabase.from("placement_tests").select("id").eq("organization_id", org.id).eq("sender_mailbox_id", senderId.data).gte("created_at", new Date(now.getTime() - COOLDOWN_MS).toISOString()).limit(1),
  ]);
  if (recentError) return fail("pt.errStart");
  const sender = boxes?.find((m) => m.id === senderId.data);
  if (!sender || sender.status !== "active") return fail("pt.errSender");
  const domain = sender.email.split("@")[1]?.toLowerCase();
  if (health?.band === "paused" || pauses?.some((p) => p.domain === domain)) return fail("pt.errPaused");
  if (recent?.length) return fail("pt.errRecent");
  const blocked = new Set((suppressed ?? []).filter((s) => !s.expires_at || new Date(s.expires_at) > now).map((s) => s.email.toLowerCase()));
  const candidates = seedsFor(boxes ?? [], sender.id, new Set((servers ?? []).map((s) => s.mailbox_id))).filter((m) => !blocked.has(m.email.toLowerCase()));
  if (candidates.length === 0) return fail("pt.errSeeds");

  const admin = createAdminClient();
  const memo = new Map<string, Esp | null>();
  // A custom SMTP mailbox may still be hosted by Google or Microsoft, so its mail host decides.
  const seeds = pickSeeds(await Promise.all(candidates.map(async (mailbox) => ({
    mailbox,
    esp: mailbox.provider === "google" || mailbox.provider === "microsoft" ? (mailbox.provider as Esp) : (await recipientEsp(admin, mailbox.email, memo, now)) ?? "other",
  }))));
  const content = pickThread({ seenRecently: new Set(), seenEver: new Map() });
  if (!content) return fail("pt.errStart");
  const test = {
    id: randomUUID(),
    token: randomBytes(24).toString("base64url"),
    subject: render(content.subject, { to_first: firstName(seeds[0].mailbox), from_first: firstName(sender) }),
  };
  const { error } = await admin.from("placement_tests").insert({ ...test, organization_id: org.id, sender_mailbox_id: sender.id, created_by: user.id });
  if (error) return fail("pt.errStart");
  const recipients = seeds.map(({ mailbox, esp }) => ({ resultId: randomUUID(), mailbox, esp }));
  const { error: rowsError } = await admin.from("placement_test_results").insert(
    recipients.map((r) => ({ id: r.resultId, organization_id: org.id, test_id: test.id, recipient_mailbox_id: r.mailbox.id, recipient_provider: r.esp })),
  );
  if (rowsError) {
    await admin.from("placement_tests").delete().eq("id", test.id).eq("organization_id", org.id);
    return fail("pt.errStart");
  }
  await recordAudit({ orgId: org.id, actor: user.id, action: "placement_test.started", targetType: "mailbox", targetId: sender.id, metadata: { mailbox: sender.email, recipients: recipients.length } });
  after(() => sendPlacementTest(admin, sender, test, content, recipients));
  revalidatePath("/app/deliverability");
  redirect("/app/deliverability?message=" + encodeURIComponent(t("pt.started", { n: recipients.length })));
}
