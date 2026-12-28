import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { expect, test, vi } from "vitest";
import { POST } from "@/app/api/mcp/route";
import { createAdminClient } from "@/lib/supabase/admin";
import { generateKey } from "@/lib/api/keys";
import { createDb, createOrg, asRole } from "./harness";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

test("resume through authenticated MCP and the real append RPC after every lost reply", async () => {
  const db = await createDb();
  try {
    const { orgId, ownerId } = await createOrg(db);
    const id = randomUUID();
    const mailbox = randomUUID(), contact = randomUUID(), optedOut = randomUUID();
    await db.query(`insert into public.mailboxes(id,organization_id,email,from_name,provider,status)
      values ($1,$2,'pilot@example.test','Pilot','google','active')`, [mailbox, orgId]);
    await db.query(`insert into public.contacts(id,organization_id,email,first_name,subscribed)
      values ($1,$3,'person@example.test','Dóra',true),($2,$3,'optout@example.test','Béla',false)`, [contact, optedOut, orgId]);
    const key = generateKey();
    const cache = new Map<string, Record<string, unknown>>();
    let partial = false;
    const client = createClient("https://db.example.test", "mock", {
      auth: { persistSession: false },
      global: { fetch: async (input, init) => {
        const url = new URL(String(input));
        const args = JSON.parse(String(init?.body ?? "{}"));
        const param = (name: string) => url.searchParams.get(name)?.slice(3);
        switch (url.pathname.split("/").pop()) {
          case "api_keys": return Response.json([{ id, organization_id: orgId, secret_hash: key.hash, scopes: ["campaigns:write", "contacts:read"], created_by: id }]);
          case "organization_members": return Response.json([{ role: "member" }]);
          case "api_rate_hit": return Response.json(1);
          case "api_idempotency": {
            const k = args.idem_key ?? param("idem_key");
            if (init?.method === "POST") {
              if (cache.has(k)) return Response.json([]);
              cache.set(k, args);
              return Response.json([{ key_id: id }]);
            }
            if (init?.method === "PATCH") {
              if (cache.get(k)?.claim_token !== param("claim_token")) throw Error("Wrong claim");
              cache.set(k, args);
              return Response.json({ key_id: id });
            }
            return Response.json([cache.get(k)]);
          }
          case "campaigns":
            if (init?.method === "POST") {
              const created = await db.query("insert into public.campaigns(id,organization_id,name) values ($1,$2,$3) returning id,status",
                [id, args.organization_id, args.name]);
              return Response.json(created.rows[0]);
            }
            return Response.json((await db.query("select id,status from public.campaigns where organization_id=$1 and id=$2",
            [param("organization_id"), param("id")])).rows);
          case "contacts": return Response.json((await db.query("select first_name,email from public.contacts where organization_id=$1 and id=$2",
            [param("organization_id"), param("id")])).rows);
          case "mailboxes": return Response.json((await db.query("select id,provider,null as mailbox_servers from public.mailboxes where organization_id=$1",
            [param("organization_id")])).rows);
          case "campaign_mailboxes": {
            const rows = (await db.query(`select a.mailbox_id, json_build_object('provider',m.provider,'mailbox_servers',null,
              'mailbox_health',null,'status',m.status) as mailboxes from public.campaign_mailboxes a join public.mailboxes m
              on a.mailbox_id=m.id and a.organization_id=m.organization_id where a.organization_id=$1 and a.campaign_id=$2`,
            [param("organization_id"), param("campaign_id")])).rows;
            return Response.json(rows, { headers: { "content-range": "*/" + rows.length } });
          }
          case "campaign_dispatch_control": {
            if (param("singleton") !== "true" || url.searchParams.get("select") !== "held") throw Error("Unexpected control read");
            return Response.json((await db.query("select held from public.campaign_dispatch_control where singleton")).rows[0]);
          }
          case "campaign_policy_issue": return Response.json((await db.query<{issue: string | null}>(
            "select public.campaign_policy_issue($1,$2) issue", [args.p_org, args.p_campaign])).rows[0].issue);
          case "campaign_audience_readiness": return Response.json((await db.query(
            "select * from public.campaign_audience_readiness($1,$2)", [args.p_org, args.p_campaign])).rows);
          case "replace_campaign_senders": case "enroll_campaign_draft": {
            const senders = url.pathname.endsWith("replace_campaign_senders");
            const saved = await asRole(db, "service_role", null, () => db.query<{ n: number }>(
              senders ? "select public.replace_campaign_senders($1,$2,$3,$4) n" : "select public.enroll_campaign_draft($1,$2,$3) n",
              senders ? [args.p_org, args.p_campaign, args.p_mailbox_ids, args.p_require_draft] : [args.p_org, args.p_campaign, args.p_contact_ids]));
            return Response.json(saved.rows[0].n);
          }
          case "campaign_steps": {
            const rows = (await db.query(`select s.id,s.name,s.position,s.type,s.subject,s.body_plain,s.body_html,s.wait_seconds,s.branch_path,
              coalesce((select json_agg(json_build_object('id',v.id)) from public.campaign_step_variants v where v.step_id=s.id),'[]') as campaign_step_variants
              from public.campaign_steps s where s.organization_id=$1 and s.campaign_id=$2
              and ($3::uuid is null or s.id=$3) and ($4::text is null or s.type::text=$4) order by s.position`,
            [param("organization_id"), param("campaign_id"), param("id") ?? null, param("type") ?? null])).rows;
            return Response.json(partial ? rows.slice(0, 1) : rows, { headers: { "content-range": "*/" + rows.length } });
          }
          case "append_campaign_step": {
            const result = await asRole(db, "service_role", null, () => db.query(
              "select * from public.append_campaign_step($1,$2,$3,$4,$5,$6,$7)",
              [args.p_org, args.p_campaign, args.p_type, args.p_name, args.p_subject, args.p_body_plain, args.p_wait_seconds]));
            return Response.json(result.rows[0]);
          }
          default: throw Error("Unexpected request");
        }
      } },
    });
    vi.mocked(createAdminClient).mockReturnValue(client as unknown as ReturnType<typeof createAdminClient>);
    async function call(name: string, args: unknown) {
      const response = await POST(new Request("https://example.test/api/mcp", {
        method: "POST", headers: { authorization: "Bearer " + key.token, "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
      }), { params: Promise.resolve({}) });
      const json = await response.json();
      expect(json.error).toBeUndefined();
      expect(json.result.isError).toBeFalsy();
      return json.result.structuredContent;
    }
    const create = { idempotency_key: "pilot-create", campaign: { name: "Pilot" } };
    expect(await call("create_campaign_draft", create)).toMatchObject({ data: { id, status: "draft" } });
    expect(await call("create_campaign_draft", create)).toMatchObject({ data: { id, status: "draft" } });
    const input = { locale: "hu", goal: "meeting", campaign_id: id };
    const plan = (answers: unknown[]) => call("plan_campaign_sequence", { ...input, answers });
    const first = await plan([]);
    expect(first).toMatchObject({ status: "needs_input", next_step: null });
    const answers = first.missing.map((field: string) => ({ field, value: "Minta" }));
    for (let position = 0; position < 5; position++) {
      const current = await plan(answers);
      expect(current).toMatchObject({ matched_steps: position, status: "next_step", steps: [] });
      const next = current.next_step;
      expect((await plan(answers)).next_step).toEqual(next);
      const saved = await call(next.tool, next.arguments);
      expect(saved.data.position).toBe(position);
      expect(await call(next.tool, next.arguments)).toEqual(saved);
    }
    expect(cache.size).toBe(6);
    expect(await plan(answers)).toMatchObject({ status: "sequence_complete", matched_steps: 5, next_step: null });
    expect(await call("inspect_campaign_launch", { id })).toMatchObject({
      status: "blocked", launch_handoff: null, sender_issue: "no_active_sender",
      sender_handoff: { action: "review_assignments", path: `/app/campaigns/${id}#campaign-senders`, select_workspace_id: orgId },
    });
    expect(await call("replace_campaign_senders", { id, idempotency_key: "assign", mailbox_ids: [mailbox] }))
      .toEqual({ data: { assigned: 1 } });
    const enroll = { id, idempotency_key: "enroll", contact_ids: [contact, optedOut, contact] };
    const enrollment = await call("enroll_campaign_contacts", enroll);
    expect(enrollment).toEqual({ data: { enrolled: 1, requested: 2 } });
    expect(await call("enroll_campaign_contacts", enroll)).toEqual(enrollment);
    const steps = await call("list_campaign_steps", { id });
    const preview = await call("preview_campaign_email", { id, step_id: steps.data[0].id, contact_id: contact });
    expect(preview.data.body).toContain("Kedves Dóra!");
    await db.exec("update public.campaign_dispatch_control set held=true");
    expect(await call("inspect_campaign_launch", { id })).toMatchObject({
      status: "blocked", dispatch_status: "held", launch_handoff: null,
    });
    await db.exec("update public.campaign_dispatch_control set held=false");
    const ready = await call("inspect_campaign_launch", { id });
    expect(ready).toMatchObject({ status: "checks_passed", active_enrollments: 1, eligible_active_enrollments: 1,
      launch_handoff: { action: "review_and_approve_in_dashboard", select_workspace_id: orgId } });
    expect(JSON.stringify(ready)).not.toContain("Dóra");
    await asRole(db, "authenticated", ownerId, () => db.query(
      "select public.record_campaign_permission($1,$2,'person@example.test','withdraw','HU','fixture')", [orgId, contact]));
    const stopped = await call("inspect_campaign_launch", { id });
    expect(stopped).toMatchObject({ status: "blocked", launch_handoff: null, audience_state: "all_blocked",
      eligible_active_enrollments: 0, audience_handoff: { action: "review_blocked_contacts" } });
    expect(JSON.stringify(stopped)).not.toContain("person@example.test");
    partial = true;
    expect(await plan(answers)).toMatchObject({ status: "incomplete", next_step: null });
    partial = false;
    await db.query("update public.campaign_steps set body_plain='private edited copy' where campaign_id=$1 and position=2", [id]);
    const changed = await plan(answers);
    expect(changed).toMatchObject({ status: "different_sequence", first_difference: 2, next_step: null });
    expect(JSON.stringify(changed)).not.toContain("private edited copy");
    await db.query("update public.campaigns set status='paused' where id=$1", [id]);
    expect(await plan(answers)).toMatchObject({ status: "not_draft", next_step: null });
    expect((await db.query("select count(*) as n from public.messages")).rows).toEqual([{ n: 0 }]);
  } finally {
    await db.close();
  }
});
