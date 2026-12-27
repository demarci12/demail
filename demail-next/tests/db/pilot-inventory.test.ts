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
  } finally {
    await db.close();
  }
});
