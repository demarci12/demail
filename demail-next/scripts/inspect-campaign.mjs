#!/usr/bin/env node
import { z } from "zod";

const [workspace, campaign] = process.argv.slice(2);
const key = process.env.DEMAIL_API_KEY;
const url = new URL(process.env.DEMAIL_URL || "https://demail-phi.vercel.app");
if (!key || !z.uuid().safeParse(workspace).success || !z.uuid().safeParse(campaign).success)
  throw Error("Set DEMAIL_API_KEY and run node scripts/inspect-campaign.mjs WORKSPACE_UUID CAMPAIGN_UUID");
if (url.protocol !== "https:" || url.username || url.password) throw Error("Use an HTTPS Demail URL");
const response = await fetch(new URL(`/api/v1/campaigns/${campaign}/readiness`, url), {
  headers: { authorization: "Bearer " + key }, redirect: "error", signal: AbortSignal.timeout(30000),
});
if (!response.ok) throw Error(`Inspection failed (HTTP ${response.status}). Verify release, workspace and campaigns:read scope.`);
const result = await response.json();
if (result.campaign_id !== campaign || result.workspace_id !== workspace)
  throw Error("Unexpected campaign or workspace. Check the key and deployment.");
console.log(JSON.stringify(result, null, 2));
if (result.status !== "checks_passed" || !result.launch_handoff) process.exitCode = 2;
