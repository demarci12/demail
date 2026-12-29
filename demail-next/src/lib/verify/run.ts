import "server-only";
import type { Json } from "@/lib/database.types";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifyEmails, type VerificationCache } from "./check";

type Target = { id: string; organization_id: string; email: string };

export class VerificationWriteError extends Error {
  constructor(readonly saved: {checked: number; invalid: number}) {
    super("Could not store verification results.");
  }
}

// The database ignores stale addresses. Group invalid verdicts separately so both
// counters reflect accepted writes, even when only some addresses still match.
export async function verifyTargets(targets: Target[], cache?: VerificationCache): Promise<{ checked: number; invalid: number }> {
  if (targets.length === 0) return { checked: 0, invalid: 0 };
  const results = await verifyEmails(targets.map((t) => t.email), cache);
  const admin = createAdminClient();
  const byOrg = new Map<string, { invalid: Json[]; other: Json[] }>();
  targets.forEach((t, i) => {
    const r = results[i];
    const groups = byOrg.get(t.organization_id) ?? { invalid: [], other: [] };
    const list = r.status === "invalid" ? groups.invalid : groups.other;
    list.push({ id: t.id, email: t.email, status: r.status, reason: r.reason, suggestion: r.suggestion, flags: r.flags });
    byOrg.set(t.organization_id, groups);
  });
  let checked = 0;
  let invalid = 0;
  for (const [org, groups] of byOrg) {
    for (const rows of [groups.invalid, groups.other]) {
      if (!rows.length) continue;
      const { data, error } = await admin.rpc("set_contact_verification", { p_org: org, p_results: rows });
      if (error || data == null || !Number.isInteger(data) || data < 0 || data > rows.length) {
        throw new VerificationWriteError({ checked, invalid });
      }
      checked += data;
      if (rows === groups.invalid) invalid += data;
    }
  }
  return { checked, invalid };
}

// Cron tick: the oldest unverified or stale contacts across all workspaces.
export async function runVerifyTick(limit = 200) {
  // Reserve time for the last eight concurrent MX/A/AAAA lookups and persistence.
  const stop = Date.now() + 35_000;
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("contacts_to_verify", { p_limit: limit });
  if (error) throw new Error("Could not read the verification queue.");
  const targets = data ?? [];
  const cache: VerificationCache = new Map();
  const total = { checked: 0, invalid: 0 };
  for (let i = 0; i < targets.length && Date.now() < stop; i += 8) {
    const saved = await verifyTargets(targets.slice(i, i + 8), cache);
    total.checked += saved.checked;
    total.invalid += saved.invalid;
  }
  return total;
}
