import { expect, test, vi } from "vitest";
import { openInstantly } from "@/lib/migrate/providers/instantly";
import { openSmartlead } from "@/lib/migrate/providers/smartlead";
import { providerClient, unwrap, num, ProviderError } from "@/lib/migrate/http";
import { convertTemplate, decodeEntities, fieldKey } from "@/lib/migrate/template";

function transport(...responses: unknown[]) {
  const calls: { url: URL; init?: RequestInit }[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    calls.push({ url: new URL(String(input)), init });
    const data = responses.shift();
    if (data instanceof Error) throw data;
    if (data === undefined) throw Error("Unexpected request");
    return data instanceof Response ? data : Response.json(data);
  };
  return { calls, fetch, sleep: vi.fn(async () => {}) };
}
const noStats = async () => new Map();
const email = "one@example.org";

test("Instantly reads the complete inventory, deduplicates tagged senders and preserves delays after skipped steps", async () => {
  const account = { email, first_name: "Ana", provider_code: 2 };
  const page = { items: Array.from({length:100}, (_,i) => ({ id: i+1, name: "Pilot", status: i%5 })), next_starting_after: "more" };
  const mock = transport({}, page, { items: [{}, { id: 101, name: "Last" }] },
    { items: [account,{ email: "two@example.org", provider_code: 3 }, { email: "other@example.org" }, {}] },
    [{ campaign_id: 1, leads_count: "72" }],
    { id: 1, name: "Pilot", email_list: [email], email_tag_list: ["team"], daily_limit: 12, daily_max_leads: 3, stop_for_company: true,
      cc_list: [email], campaign_schedule: { schedules: [{ timezone: "UTC", timing: { from: "08:00", to: "18:00" }, days: { 1: true, 2: false } }, {}], start_date: "2026-01-01" },
      sequences: [{ steps: [
        { type: "email", delay: 2, delay_unit: "hours", variants: [{ subject: "Hello", body: "Hi" }] },
        { type: "task", delay: 5, delay_unit: "minutes" },
        { type: "email", variants: [{ subject: "Follow up", body: "Hi", v_disabled: true }] },
      ] }] },
    { items: [account, { ...account, email: "two@example.org" }] },
    { items: [{ bl_value: "Example.org", is_domain: true }] });
  const session = openInstantly("mock", mock);
  await session.check();
  const inventory = await session.campaigns();
  expect(inventory).toHaveLength(101);
  expect(inventory.slice(0,5).map(c => c.status)).toEqual(["draft","active","paused","completed","active"]);
  expect(mock.calls[2].url.searchParams.get("starting_after")).toBe("more");
  expect((await session.mailboxes()).map(m => m.kind)).toEqual(["google","microsoft","smtp"]);
  expect(await session.leadCounts(["1"])).toEqual({ 1: 72 });
  const campaign = await session.campaign("1");
  expect(campaign.senders.map(m => m.email)).toEqual([email,"two@example.org"]);
  expect(campaign.steps[1]).toMatchObject({ waitMinutes: 125, variants: [{ disabled: true }] });
  expect(campaign.schedule?.days).toEqual([1]);
  expect(campaign.notes.map(n => n.code)).toEqual(["steps_skipped","schedules_extra","dates","new_lead_cap","company_stop","cc"]);
  expect(await session.blocklist("after")).toEqual({ next: null, items: [{ value: "example.org", domain: true }] });
  for (const { url, init } of mock.calls) {
    expect(url.origin).toBe("https://api.instantly.ai");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer mock");
    expect(init?.redirect).toBe("error");
  }
});

test("Instantly lead state prioritizes bounces, opt-outs and replies over workflow position", async () => {
  const items = [{ status: -1 }, { status: -2 }, { lt_interest_status: 2 }, { email_reply_count: 1 },
    { status: 3 }, { timestamp_last_contact: "today" }, { last_step_id: "s" }, { payload: { teamSize: 4, vip: true } }];
  const mock = transport({ items, next_starting_after: "ignored" }, { items: [] }, {}, {});
  const session = openInstantly("mock", mock);
  const leads = await session.leads(null, "after", noStats);
  expect(leads.next).toBeNull();
  expect(leads.items.map(l => l.state)).toEqual(["bounced","unsubscribed","held","held","partway","partway","partway","start"]);
  expect(leads.items.at(-1)?.custom).toMatchObject({ team_size: "4", vip: "true" });
  expect(JSON.parse(String(mock.calls[0].init?.body))).toEqual({ limit: 100, in_campaign: false, starting_after: "after" });
  await session.leads("c",null,noStats);
  expect(JSON.parse(String(mock.calls[1].init?.body))).toEqual({ limit: 100, campaign: "c" });
  await expect(session.campaign("missing")).rejects.toMatchObject({kind:"bad"});
  await expect(session.blocklist(null)).rejects.toMatchObject({kind:"bad"});
});

test("Smartlead caches campaign and category lookups and carries delays across non-email steps", async () => {
  const sender = { from_email: email, type: "GMAIL" };
  const mock = transport({ data: [] }, { campaigns: [
    { id: 1, status: "ACTIVE", name: "Pilot", scheduler_cron_value: { days: [1,7], tz: "UTC" }, parent_campaign_id: 3,
      stop_lead_settings: "OPENED_EMAIL", follow_up_percentage: 40, max_leads_per_day: 10, schedule_start_time: "today", track_settings: ["DONT_LINK_CLICK"] },
    { id: 2, status: "STOPPED" }, { id: 3, status: "PAUSED" }, { id: 4 }, {},
  ] }, [sender,{ from_email: "two@example.org", type: "OUTLOOK" },{ from_email: "three@example.org" }],
  { total_leads: 44 }, [
    { seq_number: 3, sequence_variants: [{ is_deleted: true },{ subject: "Next", email_body: "Hi" }] },
    { seq_number: 1, subject: "First", email_body: "Hello" },
    { seq_number: 2, seq_type: "TASK", seq_delay_details: { delay_in_days: 1 } },
  ], [sender], [{ email_or_domain: "@example.org" },{ email_or_domain: email }]);
  const s = openSmartlead("mock",mock);
  await s.check();
  expect((await s.campaigns()).map(c=>c.status)).toEqual(["active","completed","paused","draft"]);
  expect((await s.mailboxes()).map(m=>m.kind)).toEqual(["google","microsoft","smtp"]);
  expect(await s.leadCounts(["1"])).toEqual({ 1:44 });
  const campaign = await s.campaign("1");
  expect(campaign).toMatchObject({ trackClicks:false, schedule:{ days:[1,0] }, steps:[
    { waitMinutes:0, variants:[{ subject:"First" }] }, { waitMinutes:1440, variants:[{ subject:"Next" }] },
  ] });
  expect(campaign.notes.map(n=>n.code)).toEqual(["steps_skipped","subsequence","stop_trigger","followup_share","new_lead_cap","dates"]);
  await expect(s.campaign("absent")).rejects.toMatchObject({ kind:"not_found" });
  expect((await s.blocklist(null)).items.map(b=>b.domain)).toEqual([true,false]);
  expect(mock.calls.filter(c=>c.url.pathname.endsWith("/campaigns/"))).toHaveLength(1);
  expect(mock.calls.every(c=>c.url.searchParams.get("api_key")==="mock" && c.init?.method==="GET")).toBe(true);
});

test("Smartlead combines delivery history, categories and client opt-outs before admitting untouched leads", async () => {
  const records = [{ is_unsubscribed:true },{ is_bounced:true },{ is_replied:true },{ is_bounced:true, sender_bounce:true }];
  const rows = Array.from({length:10},(_,i)=>({ lead:{ email:i+"@example.org", custom_fields:{ Region:"East" },
    unsubscribed_client_id_map:i===6 ? { a: false,b: "1" } : {} }, lead_category_id:i===4 ? 1 : i===5 ? 2 : null,
    status:i===7 ? "BLOCKED" : i===8 ? "DONE" : "STARTED" }));
  const mock = transport(records.map((r,i)=>({ ...r, lead_email:rows[i].lead.email, sequence_number:i })),
    { data:rows, total_leads:11 }, [{ id:1, name:"Do not contact" },{ id:2, name:"Booked" }], []);
  const s = openSmartlead("mock",mock);
  const history = await s.stats!("1",null);
  expect(history.items[3].bounced).toBe(false);
  const page = await s.leads("1",null,async emails => {
    expect(emails).toEqual(rows.map(r=>r.lead.email));
    return new Map(history.items.map(item=>[item.email,item]));
  });
  expect(page.next).toBe("10");
  expect(page.items.map(l=>l.state)).toEqual(["unsubscribed","bounced","held","partway","unsubscribed","held","unsubscribed","unsubscribed","partway","start"]);
  expect((await s.leads("1","10",noStats)).next).toBeNull();
  expect((await s.leads(null,null,noStats)).items).toEqual([]);
  expect(mock.calls).toHaveLength(4);
});

test.each([[401,"key"],[403,"forbidden"],[404,"not_found"],[400,"bad"]] as const)("redacts provider failure %i", async (status,kind) => {
  const mock = transport(new Response("private",{status}));
  const client = providerClient("https://example.org",{query:{key:"private"}},mock);
  await expect(client.get("/")).rejects.toMatchObject({ kind, message:"provider " + kind });
  expect(mock.sleep).not.toHaveBeenCalled();
});
test("backs off transient failures within the deadline and defers longer retries",async()=>{
  const mock = transport(Error("private"), new Response(null,{status:503}), {ok:true},
    new Response(null,{status:429,headers:{"retry-after":"3600"}}));
  const client = providerClient("https://example.org",{},mock);
  expect(await client.get("/")).toEqual({ok:true});
  expect(mock.sleep.mock.calls).toEqual([[1000],[2000]]);
  await expect(client.get("/")).rejects.toMatchObject({kind:"rate",retryAfterMs:900000});
  await expect(providerClient("https://example.org",{},{...mock,deadline:1}).get("/")).rejects.toMatchObject({kind:"deadline"});
  expect(mock.calls).toHaveLength(4);
});
test("rejects malformed, declared oversize and streamed oversize replies",async()=>{
  const mock = transport(new Response("bad"),new Response(null,{headers:{"content-length":"17000000"}}),new Response(new Uint8Array(16777217)));
  const client = providerClient("https://example.org",{},mock);
  for(let i=0;i<3;i++) await expect(client.get("/")).rejects.toMatchObject({kind:"bad"});
  expect(()=>unwrap({unexpected:[]})).toThrow(ProviderError);
  expect(num("not a number")).toBe(0);
});

test("converts HTML, safe links, sender tokens and fallback wording, stripping old opt-out links",()=>{
  const sender = { name:"Ana Smith",email };
  const input = '<p><b>%sender-firstname%</b> {{firstName|there}}</p><a href="https://example.org">Read</a><br><a href="{{unsubscribe}}">Leave</a><script>hidden</script>';
  const result = convertTemplate(input,"body",sender);
  expect(result.text).toBe("Ana {{first_name|there}}\n\nRead (https://example.org)");
  expect(result.notes).toEqual(new Set(["formatting","unsubscribe"]));
  expect(convertTemplate("{{#if test}}wrong{{else}}Okay{{/if}} {% if vip %}no{% endif %} {Hi|Yo} {{random|A|B}} %sender-name% %sender-mailbox%","subject",sender).text)
    .toBe("Okay Hi A Ana Smith one@example.org");
  expect(convertTemplate("%sender-domain% %signature% {{sender_name}} {{unclosed","body",{name:null,email:null}).notes)
    .toEqual(new Set(["tokens_removed","sender_token"]));
  expect(fieldKey(" 2nd Région ")).toBe("_2nd_region");
  expect(decodeEntities("&amp;&#65;&#x41;&#0;&other;")).toBe("&AA&other;");
});
