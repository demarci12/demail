#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { createInterface } from "node:readline/promises";

const [project, action = "list", id, ...extra] = process.argv.slice(2);
const transitions = {
  invoiced: ["requested"],
  paid: ["invoiced"],
  cancelled: ["requested", "invoiced"],
  closed: ["paid"],
};
const write = Object.hasOwn(transitions, action);
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
if (!/^[a-z]{20}$/.test(project ?? "") || extra.length ||
    (!write && action !== "list" && action !== "show") ||
    (action === "list" ? id !== undefined : !uuid.test(id ?? ""))) {
  console.error("Usage: node scripts/outreach-orders.mjs PROJECT_REF [list | show ID | invoiced ID | paid ID | cancelled ID | closed ID]");
  process.exit(1);
}

function query(sql, commit = false) {
  const result = execFileSync("supabase", [
    "db", "query", "--remote=" + project, commit ? "--yes" : "--read-only", sql,
  ], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  const { rows } = JSON.parse(result);
  if (!Array.isArray(rows)) throw Error("Unexpected Supabase CLI output");
  return rows;
}

const eligible = `exists (
  select 1 from public.organization_members m join auth.users u on u.id=m.user_id
  where m.organization_id=o.organization_id and m.user_id=o.requested_by
    and m.role='owner' and u.email_confirmed_at is not null
)`;
const expired = "o.paid_at + o.days * interval '24 hours' <= now()";
async function run() {
  console.log("Project", project);
  const rows = query(`
    select o.id, o.created_at, o.status, o.amount_usd, o.days, o.paid_at,
      ${eligible} as confirmed_owner, coalesce(${expired},false) as expired
      ${id ? ", w.name as workspace, u.email as requester" : ""}
    from public.outreach_orders o
    ${id ? "join public.organizations w on w.id=o.organization_id left join auth.users u on u.id=o.requested_by" : ""}
    where ${id ? "o.id='" + id + "'" : "o.status in ('requested','invoiced','paid')"}
    order by o.created_at, o.id`);
  if (id && !rows.length) throw Error("Order not found");
  if (!rows.length) console.log("No active orders");
  for (const row of rows) console.log(JSON.stringify(row).replace(/[\u007f-\uffff]/g,
    c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")));
  if (!write) return;

  const [order] = rows;
  const needsOwner = action === "paid" || action === "invoiced";
  if (!transitions[action].includes(order.status) ||
      (needsOwner && !order.confirmed_owner) || (action === "closed" && !order.expired)) {
    throw Error("Check current status, confirmed ownership and service expiry");
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw Error("Interactive terminal required");
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try {
    if (action === "paid") console.log("Confirm only after funds have settled.");
    const confirm = action + " " + id;
    if (await prompt.question("Type " + confirm + " to update this record > ") !== confirm) {
      throw Error("Cancelled");
    }
  } finally {
    prompt.close();
  }

  const updated = query(`
    update public.outreach_orders o
    set status='${action}'${action === "paid" ? ", paid_at=now()" : ""}
    where o.id='${id}' and o.status='${order.status}'
      and o.amount_usd=${Number(order.amount_usd)} and o.days=${Number(order.days)}
      ${needsOwner ? "and " + eligible : ""}
      ${action === "closed" ? "and " + expired : ""}
    returning id,status,paid_at`, true);
  if (updated.length !== 1) throw Error("Order changed during review");
  console.log(JSON.stringify(updated[0]));
}

run().catch(error => {
  console.error(error.message);
  if (write) console.error("Check the record with show before retrying.");
  process.exitCode = 1;
});
