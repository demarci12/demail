import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, test } from "vitest";

const fixture = mkdtempSync(join(tmpdir(), "demail-scorecard-"));
afterAll(() => rmSync(fixture, { recursive: true, force: true }));
const id = "11111111-1111-4111-8111-111111111111";
const project = "abcdefghijklmnopqrst";
const start = "2026-01-01", end = "2026-02-01";
const row = { organization_id: id, cohort_size: "1", cash: "99", eligible: 2, renewed: "1",
  sent: "5", replied: 1, meetings: 0, bounces: 0, ai_calls: 1, tokens: 3, enrichment_calls: 2 };
const ledger = { start, end, interviews: { recruitment: 1, software: 0, services: 2 },
  qualified_demos: 15, renewal_intentions: 1, qualified_conversations: 2, costs_cents: {
    [id]: { ai: 100, enrichment: 0, infrastructure: 0, mailboxes: 0, domains: 0,
      processing: 0, support_minutes: 30, hourly_rate: 2000, acquisition: 500 },
  } };

// Never resolve the real Supabase CLI, even on a developer machine.
writeFileSync(join(fixture, "supabase"), `#!/bin/sh
case "$*" in
  *--read-only*) ;;
  *) exit 2 ;;
esac
case "$*" in
  *to_regclass*) echo "$SCHEMA" ;;
  *"from latest"*) echo "$FEEDBACK" ;;
  *) echo "$COHORT" ;;
esac
`, { mode: 0o700 });
const result = (rows: unknown[]) => JSON.stringify({ target: { project_ref: project }, rows });
function run(rows: unknown[], overrides = {}, manual?: unknown) {
  const args = ["scripts/pilot-scorecard.mjs", project, start, end];
  if (manual) {
    args.push(join(fixture, "ledger.json"));
    writeFileSync(args[4], JSON.stringify(manual));
  }
  return spawnSync(process.execPath, args, { encoding: "utf8", env: {
    NODE_ENV: "test", PATH: fixture, COHORT: result(rows), SCHEMA: result([{ enabled: false }]), ...overrides,
  } });
}

test("scorecard separates acquisition spend from contribution and omits identities", () => {
  const report = run([row], {}, ledger);
  expect(report.status, report.stderr).toBe(0);
  expect(report.stdout).not.toContain(id);
  expect(JSON.parse(report.stdout)).toMatchObject({ cash_usd: 99, contribution_usd: 88,
    margin_percent: 88.89, acquisition_usd: 5, contribution_after_acquisition_usd: 83,
    renewal_percent: 50, workspace_send_percent: 100, owner_feedback: null });
});

test("incomplete ledgers and empty denominators do not create false zero rates", () => {
  const report = run([{ ...row, cash: null, eligible: 0, renewed: 0 }]);
  expect(JSON.parse(report.stdout)).toMatchObject({ workspaces_missing_costs: 1, margin_percent: null,
    acquisition_usd: null, contribution_after_acquisition_usd: null, renewal_percent: null });
  expect(JSON.parse(run([]).stdout)).toMatchObject({ covered_workspaces: 0, workspace_send_percent: null });
});

test("missing target, partial cohort, invalid counters and inconsistent feedback stop reporting privately", () => {
  for (const report of [
    run([row], { COHORT: JSON.stringify({ rows: [row] }) }),
    run([{ ...row, cohort_size: 2 }]), run([{ ...row, renewed: 3 }]), run([{ ...row, sent: null }]),
    run([row], { SCHEMA: result([{ enabled: true }]), FEEDBACK: result([{ responses: 3, interested: 2,
      undecided: 0, price: 0, results: 0, setup: 0, timing: 0, other: 0 }]) }),
    run([row], {}, { ...ledger, costs_cents: { [id]: {} } }),
  ]) {
    expect(report.status).toBe(1);
    expect(report.stdout).toBe("");
    expect(report.stderr).not.toContain(id);
  }
});
