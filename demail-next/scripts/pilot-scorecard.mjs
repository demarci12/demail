#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { z } from "zod";
import { scorecardQueries } from "./scorecard-queries.mjs";

const [project, start, end, ledger] = process.argv.slice(2);
if (!/^[a-z]{20}$/.test(project ?? ""))
  throw Error("Usage: node scripts/pilot-scorecard.mjs PROJECT_REF YYYY-MM-DD YYYY-MM-DD [private-ledger.json]");
const queries = scorecardQueries(start, end);
const count = z.number().int().min(0).max(1e9);
const costs = z.strictObject({
  ai:count, enrichment:count, infrastructure:count, mailboxes:count, domains:count,
  processing:count, support_minutes:count, hourly_rate:count, acquisition:count,
});
const tracking = z.strictObject({
  start:z.literal(start),end:z.literal(end),
  interviews:z.strictObject({ recruitment:count,software:count,services:count }),
  qualified_demos:count,renewal_intentions:count,qualified_conversations:count,
  costs_cents:z.record(z.uuid(),costs),
});
function readLedger() {
  try {
    return tracking.parse(JSON.parse(readFileSync(ledger, "utf8")));
  } catch {
    throw Error("Cannot read the private ledger. Check dates, cost entries and counts against PILOT_OPERATIONS.md.");
  }
}
const manual = ledger ? readLedger() : null;
const metric = z.union([z.number(), z.string().regex(/^\d+$/).transform(Number)]).pipe(z.int().nonnegative());
const customer = z.strictObject({
  cohort_size: metric, organization_id: z.uuid(), cash: metric.nullable(),
  eligible: metric, renewed: metric, sent: metric, replied: metric,
  meetings: metric, bounces: metric, ai_calls: metric, tokens: metric, enrichment_calls: metric,
}).refine(row => row.renewed <= row.eligible);
const cohort = z.array(customer).refine(rows =>
  rows.every(row => row.cohort_size === rows.length) && new Set(rows.map(row => row.organization_id)).size === rows.length);
const feedbackTotals = z.strictObject({
  responses: metric, interested: metric, undecided: metric, price: metric,
  results: metric, setup: metric, timing: metric, other: metric,
}).refine(({ responses, ...answers }) => Object.values(answers).reduce((a,b) => a+b, 0) === responses);
function query(statement, schema) {
  try {
    const { rows, target } = JSON.parse(execFileSync("supabase",["db","query","--remote="+project,"--read-only",statement],{
      encoding:"utf8",stdio:["ignore","pipe","pipe"],timeout:30000,
    }));
    if (target?.project_ref === project) return schema.parse(rows);
  } catch { /* Never echo private CLI errors, response rows or ledger entries. */ }
  throw Error("Scorecard evidence unavailable. Check CLI login, target project and complete query results.");
}
const rows = query(queries.customers, cohort);
const [{ enabled: available }] = query("select to_regclass('public.pilot_feedback') is not null as enabled",
  z.tuple([z.strictObject({ enabled: z.boolean() })]));
const feedback = available ? query(queries.feedback, z.tuple([feedbackTotals]))[0] : null;
function exact(n) {
  if (!Number.isSafeInteger(n)) throw Error("Scorecard totals exceed safe integer precision.");
  return n;
}
const sum = field => rows.reduce((n,r)=>exact(n+(r[field]??0)),0);
const percent = (n, d) => d ? Math.round((n/d)*10000)/100 : null;
const missing = rows.filter(r=>!manual?.costs_cents[r.organization_id]).length;
if (manual && Object.keys(manual.costs_cents).some(id=>!rows.some(r=>r.organization_id===id))) throw Error("Cost ledger contains a workspace outside the paid cohort");
const cash = exact(sum("cash")*100);
const lines = rows.map(r=>{
  const c=manual?.costs_cents[r.organization_id];
  const variable = c ? c.ai+c.enrichment+c.infrastructure+c.mailboxes+c.domains+c.processing+Math.round(exact(c.support_minutes*c.hourly_rate)/60) : null;
  return { ...r, cash:Number(r.cash??0), variable_cents:variable, acquisition_cents:c?.acquisition??null,
    contribution_cents:variable===null?null:Number(r.cash??0)*100-variable };
});
const contribution = missing || !lines.length ? null : lines.reduce((n,l)=>exact(n+l.contribution_cents),0);
const acquisition = missing || !lines.length ? null : lines.reduce((n,l)=>exact(n+l.acquisition_cents),0);
const activated = rows.filter(r=>r.sent>0).length;
const margin = contribution===null || !cash ? null : contribution/cash;
const paid=rows.filter(r=>Number(r.cash)>0).length;
const interviews=manual ? Object.values(manual.interviews).reduce((a,b)=>a+b,0) : null;
const actions=[];
if (!ledger) actions.push("Enter discovery, outcomes and cost figures for this period");
if (manual && manual.qualified_demos>=15 && !paid) actions.push("Revisit the offer before expanding");
if (missing) actions.push("Complete all workspace costs before assessing margin");
if (margin!==null && margin<0.7) actions.push("Review support time, usage and pricing before adding seats");
console.log(JSON.stringify({start,end_exclusive:end,as_of:new Date().toISOString(),interviews,segments:manual?.interviews??null,
  qualified_demos:manual?.qualified_demos??null,paying_workspaces:paid,cash_usd:cash/100,
  covered_workspaces:rows.length,workspaces_missing_costs:missing,
  workspaces_with_sends:activated,workspace_send_percent:percent(activated,rows.length),sent:sum("sent"),unique_repliers_per_workspace:sum("replied"),
  bounces:sum("bounces"),campaign_meetings:sum("meetings"),qualified_conversations:manual?.qualified_conversations??null,
  owner_feedback:feedback,
  renewal_intentions:manual?.renewal_intentions??null,expired_orders:sum("eligible"),renewals:sum("renewed"),
  renewal_percent:percent(sum("renewed"),sum("eligible")),
  acquisition_usd:acquisition===null?null:acquisition/100,
  contribution_after_acquisition_usd:contribution===null?null:exact(contribution-acquisition)/100,
  contribution_usd:contribution===null?null:contribution/100,margin_percent:margin===null?null:Math.round(margin*10000)/100,
  ai_calls:sum("ai_calls"),tokens:sum("tokens"),enrichment_calls:sum("enrichment_calls"),actions,
  ...(process.env.DEMAIL_PRIVATE_BREAKDOWN==="1"?{workspaces:lines}:{})},null,2));
