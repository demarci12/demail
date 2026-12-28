import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import { inventoryQuery, inventorySchema } from "../../scripts/pilot-inventory.mjs";
import { createDb, createOrg, migrateDb } from "./harness";

test("provider counts are private, deduplicated and workspace-local before and after the pilot upgrade", async () => {
  const version = "20260101009500";
  const db = await createDb(version);
  try {
    const { orgId } = await createOrg(db);
    const second = await createOrg(db);
    const campaign = randomUUID();
    await db.query(`insert into public.campaigns(id,organization_id,name,status)
      values ($1,$2,'A','active'),($3,$4,'B','active')`, [campaign, orgId, randomUUID(), second.orgId]);
    for (const [provider, host] of [["google",""], ["smtp","SMTP.Resend.com."], ["smtp","smtp.example.test"],
      ["smtp",""], ["resend",""], ["google",""]]) {
      const mailbox = randomUUID();
      await db.query(`insert into public.mailboxes(id,organization_id,email,from_name,provider,status)
        values ($1,$2,$3,'Private',$4,'active')`, [mailbox, orgId, mailbox + "@example.test", provider]);
      if (host) await db.query(`insert into public.mailbox_servers(mailbox_id,organization_id,smtp_host,smtp_port,smtp_security)
        values ($1,$2,$3,465,'ssl')`, [mailbox, orgId, host]);
      if (host === "smtp.example.test") await db.query(`insert into public.mailbox_health(mailbox_id,organization_id,band)
        values ($1,$2,'paused')`, [mailbox, orgId]);
      await db.query(`insert into public.campaign_mailboxes(organization_id,campaign_id,mailbox_id)
        values ($1,$2,$3)`, [orgId, campaign, mailbox]);
    }
    const report = async () => inventorySchema.parse((await db.query(inventoryQuery)).rows)[0];
    const before = await report();
    expect(before).toMatchObject({
      active_mailboxes: 6, active_campaigns: 2, blocked_campaigns: 1, no_active_sender: 1, campaigns_without_workspace_candidate: 1,
      providers: [
        { provider: "google", active: 2, candidates: 2, campaigns: 1 },
        { provider: "resend", candidates: 0 },
        { provider: "resend_smtp", candidates: 0 },
        { provider: "smtp", candidates: 0, paused: 1 },
        { provider: "smtp_missing_host", candidates: 0 },
      ],
    });
    expect(JSON.stringify(before)).not.toContain(orgId);
    expect(JSON.stringify(before)).not.toContain("example.test");
    await migrateDb(db, version);
    expect(await report()).toEqual(before);
    await db.exec("update public.campaigns set status='paused'");
    await db.query("insert into public.campaigns(organization_id,name,status) values ($1,'C','paused'),($1,'D','draft')", [second.orgId]);
    const paused = await report();
    expect(paused).toMatchObject({
      active_campaigns: 0, blocked_campaigns: 0, no_active_sender: 0,
      paused_campaigns: { total: 3, incompatible: 1, unassigned: 2, health_paused: 0,
        review: 0, reassign: 1, health: 0, connect: 2, workspaces_to_connect: 1 },
    });
    expect(JSON.stringify(paused)).not.toContain(second.orgId);
    await db.query("delete from public.campaign_mailboxes where mailbox_id not in (select mailbox_id from public.mailbox_health) and campaign_id=$1", [campaign]);
    expect(await report()).toMatchObject({ paused_campaigns: { health_paused: 1, reassign: 1, health: 0 } });
    await db.exec("update public.mailboxes set status='paused' where provider='google'");
    expect(await report()).toMatchObject({ paused_campaigns: { health_paused: 1, reassign: 0, health: 1 } });
    await db.exec("delete from public.mailbox_health");
    expect(await report()).toMatchObject({ paused_campaigns: { health_paused: 0, review: 1, health: 0, connect: 2 } });
  } finally {
    await db.close();
  }
});
