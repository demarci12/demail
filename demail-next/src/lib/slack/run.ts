import "server-only";
import { setTimeout as sleep } from "node:timers/promises";
import { openFor } from "@/lib/crypto/secretbox";
import { publicEnv } from "@/lib/env";
import { isLocale, translator } from "@/lib/i18n";
import { createAdminClient } from "@/lib/supabase/admin";
import { slackMessage } from "./message";
import { postSlack, type PostResult } from "./post";

const WORKSPACES = 10;
const PER_WORKSPACE = 15;
const LEASE_SECONDS = 120;
const RUN_MS = 35_000;
// Slack accepts about one message a second per webhook.
const GAP_MS = 1_100;
// Wait after failed try n; a post is given up after one more try than there are entries.
const BACKOFF = [60, 300, 1800, 7200];

type Admin = ReturnType<typeof createAdminClient>;
type Claimed = { organization_id: string; lease_token: string; url_sealed: string; locale: string };
type Finish = { outcome: "sent" | "retry" | "failed" | "revoked"; error: string | null; wait: number; pause: number };

export const slackAppUrl = () => publicEnv().NEXT_PUBLIC_APP_URL.replace(/\/+$/, "");

export function decide(result: PostResult, attempts: number): Finish {
  const again = attempts <= BACKOFF.length;
  switch (result.kind) {
    case "sent":
      return { outcome: "sent", error: null, wait: 0, pause: 0 };
    case "limited":
      return { outcome: again ? "retry" : "failed", error: "rate_limited", wait: result.wait, pause: result.wait };
    case "unavailable":
      return { outcome: again ? "retry" : "failed", error: "unavailable", wait: BACKOFF[attempts - 1] ?? 0, pause: 60 };
    case "unknown":
      return { outcome: "failed", error: "unknown", wait: 0, pause: 60 };
    case "rejected":
      return { outcome: "failed", error: result.error, wait: 0, pause: 0 };
    case "revoked":
      return { outcome: "revoked", error: result.error, wait: 0, pause: 0 };
  }
}

async function runWorkspace(admin: Admin, c: Claimed, deadline: number) {
  const count = { sent: 0, retried: 0, failed: 0, revoked: 0 };
  const release = async (patch: { last_error?: string; paused_until?: string } = {}) => {
    await admin.from("slack_connections").update({ ...patch, lease_token: null, lease_until: null }).eq("organization_id", c.organization_id).eq("lease_token", c.lease_token);
  };
  let url: string;
  try {
    url = openFor("slack-webhook", c.url_sealed);
  } catch {
    // Usually a changed encryption key: posts keep waiting, and the settings page asks for the address again.
    await release({ last_error: "unreadable", paused_until: new Date(Date.now() + 15 * 60_000).toISOString() });
    return count;
  }
  const locale = isLocale(c.locale) ? c.locale : "en";
  const t = translator(locale);
  const appUrl = slackAppUrl();
  try {
    for (let i = 0; i < PER_WORKSPACE && Date.now() < deadline; i++) {
      if (i > 0) await sleep(GAP_MS);
      const { data, error } = await admin.rpc("next_slack_delivery", { p_org: c.organization_id, p_token: c.lease_token });
      if (error) throw new Error("Could not take the next Slack post");
      const d = data?.[0];
      if (!d) break;
      const f = decide(await postSlack(url, slackMessage(t, locale, appUrl, d)), d.attempts);
      const { error: saveError } = await admin.rpc("finish_slack_delivery", { p_id: d.id, p_token: c.lease_token, p_outcome: f.outcome, p_error: f.error, p_wait: f.wait, p_pause: f.pause });
      if (saveError) throw new Error("Could not record a Slack post");
      if (f.outcome === "sent") count.sent++;
      else if (f.outcome === "retry") count.retried++;
      else count.failed++;
      if (f.outcome === "revoked") count.revoked++;
      if (f.outcome === "revoked" || f.pause > 0) break;
    }
  } finally {
    await release();
  }
  return count;
}

export async function runSlackTick() {
  const deadline = Date.now() + RUN_MS;
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("claim_slack_connections", { p_limit: WORKSPACES, p_lease_seconds: LEASE_SECONDS });
  if (error) throw new Error("Could not claim Slack connections");
  const total = { workspaces: data?.length ?? 0, sent: 0, retried: 0, failed: 0, revoked: 0 };
  const results = await Promise.allSettled((data ?? []).map((c) => runWorkspace(admin, c, deadline)));
  for (const r of results) {
    if (r.status !== "fulfilled") continue;
    total.sent += r.value.sent;
    total.retried += r.value.retried;
    total.failed += r.value.failed;
    total.revoked += r.value.revoked;
  }
  if (results.some((r) => r.status === "rejected")) throw new Error("A Slack workspace run failed");
  return total;
}
