import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, test } from "vitest";

const fixture = mkdtempSync(join(tmpdir(), "demail-evidence-"));
afterAll(() => rmSync(fixture, { recursive: true, force: true }));
const project = "abcdefghijklmnopqrst";
const ledger = ["20260101009500"];
const stamp = "2026-01-03T00:00:00Z";
const counts = Object.fromEntries(("organizations organization_members workspace_security mailboxes mailbox_credentials " +
  "campaigns campaign_steps campaign_mailboxes contacts campaign_contacts messages threads thread_messages " +
  "delivery_events suppressed_recipients suppressed_domains unsubscribe_tickets outreach_orders unsubscribed " +
  "paid_orders active_campaigns active_enrollments sent queued uncertain").split(" ").map(key => [key, 0]));
const recovery = { versions: ledger, observed_at: stamp, held: true, scheduled_jobs: 0, rls_missing: 0, counts };
const baseline = join(fixture, "baseline.json");
writeFileSync(baseline, JSON.stringify({ ...recovery, format: 1, project: "b".repeat(20) }));
const workers = ["send","sync","warmup"].map(job => ({ job, runs: "4", healthy: true, held: true,
  observed_at: stamp, last_run_at: stamp, last_ok: true }));
const state = { held: true, queued: 0, active_campaigns: 0, active_enrollments: 0, unknown_sends: 0,
  paused_campaigns: { total: 0, incompatible: 0, unassigned: 0, health_paused: 0, review: 0,
    reassign: 0, health: 0, connect: 0, workspaces_to_connect: 0 },
  blocked_campaigns: 0, no_active_sender: 0, all_senders_paused: 0, campaigns_without_workspace_candidate: 0, active_mailboxes: 0, providers: [] };
const response = (rows: unknown[]) => JSON.stringify({ target: { project_ref: project }, rows });
writeFileSync(join(fixture, "supabase"), `#!/bin/sh
echo "private-cli-data" >&2
echo "$TARGET" >&2
echo "$SECOND_TARGET" >&2
case "$*" in
  *"backups list"*) echo "$BACKUP" ;;
  *"--read-only"*) case "$*" in
    *"as rls_missing"*) echo "$RECOVERY" ;;
    *"as versions"*) echo "$LEDGER" ;;
    *"wanted.job"*) echo "$WORKERS" ;;
    *"with classified"*) echo "$STATE" ;;
    *) echo "$EMPTY" ;;
  esac ;;
  *) exit 2 ;;
esac
`, { mode: 0o700 });
writeFileSync(join(fixture, "git"), '#!/bin/sh\necho "abc"\n', { mode: 0o700 });
function check(args: string[], overrides = {}) {
  return spawnSync(process.execPath, args, { encoding: "utf8", env: {
    NODE_ENV: "test", PATH: fixture, EMPTY: response([]), RECOVERY: response([recovery]),
    LEDGER: response([{ versions: ledger }]), WORKERS: response(workers), STATE: response([state]),
    BACKUP: JSON.stringify({ target: { project_ref: project }, backups: [] }), ...overrides,
  } });
}

test("restore comparison requires complete evidence and rejects unisolated copies", () => {
  const args = ["scripts/pilot-recovery.mjs", "compare", project, baseline];
  const clean = check(args);
  expect(clean.status, clean.stderr).toBe(0);
  expect(JSON.parse(clean.stdout)).toMatchObject({ compared_counts: 25, issues: [] });
  const drift = check(args, { RECOVERY: response([{ ...recovery, held: false, scheduled_jobs: 1,
    counts: { ...counts, uncertain: 2 } }]) });
  expect(drift.status).toBe(2);
  expect(JSON.parse(drift.stdout).differences).toEqual(["uncertain"]);
  for (const result of [
    check(args, { RECOVERY: response([{ ...recovery, counts: {} }]) }),
    check(args, { LEDGER: JSON.stringify({ rows: [{ versions: ledger }] }) }),
    check(args, { RECOVERY: response([{ ...recovery, versions: [...ledger, "20260101009600"] }]) }),
  ]) {
    expect(result.status).toBe(1);
    expect(result.stderr).not.toContain("private-cli-data");
    expect(result.stdout).toBe("");
  }
});

test("readiness distinguishes open checks from incomplete evidence", () => {
  const args = ["scripts/pilot-readiness.mjs", project];
  const report = check(args);
  expect(report.status, report.stderr).toBe(2);
  expect(JSON.parse(report.stdout).notes).toContain("Verify a restorable backup");
  for (const invalid of [
    { STATE: response([{ ...state, queued: null }]) },
    { STATE: response([{ ...state, paused_campaigns: { ...state.paused_campaigns, total: 1 } }]) },
    { STATE: response([{ ...state, paused_campaigns: { ...state.paused_campaigns, total: 1, connect: 1, unassigned: 1 } }]) },
    { STATE: response([{ ...state, active_mailboxes: 1 }]) },
    { STATE: response([{ ...state, active_mailboxes: 1, providers: [
      { provider: "resend", active: 1, paused: 0, candidates: 1, campaigns: 0 },
    ] }]) },
    { WORKERS: response([workers[0], workers[0], workers[2]]) },
    { BACKUP: JSON.stringify({ target: { project_ref: "b".repeat(20) } }) },
  ]) {
    const failed = check(args, invalid);
    expect(failed.status).toBe(1);
    expect(failed.stdout).toBe("");
    expect(failed.stderr).not.toContain("private-cli-data");
  }
});

test("query-only CLI target banners require exactly one matching identity with no contradictory metadata", () => {
  const args = ["scripts/pilot-recovery.mjs", "compare", project, baseline];
  const target = "Target: project demail (" + project + ") · production";
  const wrong = "Target: project demail (" + "b".repeat(20) + ") · production";
  const query = { LEDGER: JSON.stringify({ rows: [{ versions: ledger }] }),
    RECOVERY: JSON.stringify({ rows: [recovery] }), TARGET: target };
  expect(check(args, query).status).toBe(0);
  for (const invalid of [{ ...query, TARGET: wrong }, { ...query, SECOND_TARGET: target },
    { ...query, TARGET: "" }, { ...query, TARGET: "other " + target },
    { ...query, LEDGER: JSON.stringify({ rows: [{ versions: ledger }], target: { project_ref: "b".repeat(20) } }) },
    { TARGET: wrong }, { ...query, TARGET: "Target: project demail (unknown)" }]) {
    const result = check(args, invalid);
    expect(result.status).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).not.toContain("private-cli-data");
  }
  const backup = check(["scripts/pilot-readiness.mjs", project], { TARGET: target, BACKUP: JSON.stringify({ backups: [] }) });
  expect(backup.status).toBe(1);
});
