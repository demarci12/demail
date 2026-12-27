#!/usr/bin/env node
// A dedicated controlled campaign with one initial send to each of three test inboxes.
import { readFileSync } from "node:fs";
import { operatorEvidence } from "./operator-evidence.mjs";
import { assessDelivery, deliveryQuery } from "./delivery-evidence.mjs";

function readRun() {
  try {
    const run = JSON.parse(readFileSync(process.argv[2], "utf8"));
    return { project: run.project, sql: deliveryQuery(run) };
  } catch {
    throw Error("Provide a private pilot run file with three distinct contact UUIDs. See FIRST_SALE_RELEASE_RUN.md.");
  }
}

function inspect({ project, sql }) {
  return operatorEvidence(project, ["db", "query", "--read-only", sql], ({ rows }) => {
    if (!Array.isArray(rows) || rows.length !== 1) throw Error();
    return assessDelivery(rows[0]);
  });
}

const result = inspect(readRun());
console.log(JSON.stringify({ checked_at: new Date().toISOString(), ...result,
  manual_checks: ["Reconcile provider delivery and headers", "Confirm no provider duplicates after the follow-up window", "Check complaint reporting coverage"] }, null, 2));
if (!result.database_checks_passed) process.exitCode = 2;
