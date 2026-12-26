#!/usr/bin/env node
// A dedicated controlled campaign with one initial send to each of three test inboxes.
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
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
  // Child-process errors can contain the query, UUIDs and the full CLI response.
  try {
    const { target, rows } = JSON.parse(execFileSync("supabase", ["db", "query", "--read-only", "--remote=" + project, sql], {
      encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 30000,
    }));
    if (target?.project_ref === project && Array.isArray(rows) && rows.length === 1) return assessDelivery(rows[0]);
  } catch { /* Never include the private command or its output in the error. */ }
  throw Error("Delivery evidence unavailable. Check CLI login, project, workspace, campaign and migrations.");
}

const result = inspect(readRun());
console.log(JSON.stringify({ checked_at: new Date().toISOString(), ...result,
  manual_checks: ["Reconcile provider delivery and headers", "Confirm no provider duplicates after the follow-up window", "Check complaint reporting coverage"] }, null, 2));
if (!result.database_checks_passed) process.exitCode = 2;
