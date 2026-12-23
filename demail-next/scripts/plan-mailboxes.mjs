#!/usr/bin/env node
const [domain, ...names] = process.argv.slice(2);
const key = process.env.DEMAIL_API_KEY;
if (!domain || !names.length || !key) {
  console.error("Set DEMAIL_API_KEY and run node scripts/plan-mailboxes.mjs example.hu anna peter");
  process.exit(1);
}
const base = new URL(process.env.DEMAIL_URL || "https://demail-phi.vercel.app");
if (base.protocol !== "https:" || base.username || base.password) throw Error("Use an HTTPS Demail URL");
const response = await fetch(new URL("/api/v1/mailboxes/plan", base), {
  method: "POST",
  headers: { authorization: "Bearer " + key, "content-type": "application/json" },
  redirect: "error",
  signal: AbortSignal.timeout(30000),
  body: JSON.stringify({ domain, names, selector: process.env.DEMAIL_DKIM_SELECTOR || undefined }),
});
if (!response.ok) {
  console.error("Mailbox planning failed", response.status, response.headers.get("x-request-id"));
  process.exit(1);
}
console.log(JSON.stringify(await response.json(), null, 2));
