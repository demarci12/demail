import "server-only";
import { list, num, ProviderError, providerClient, rec, scalar, str, type ClientOptions, type Rec } from "../http";
import { readFields } from "../lead";
import type { CampaignStatus, LeadState, Note, Page, Session, SourceCampaign, SourceLead, SourceMailbox, SourceStep } from "../types";

const BASE = "https://api.instantly.ai/api/v2";
const PAGE = 100;
const MAX_PAGES = 60;

// Read only. /leads/list is a POST, but it is the listing endpoint and changes nothing.
export function openInstantly(key: string, opts?: ClientOptions): Session {
  const api = providerClient(BASE, { headers: { authorization: `Bearer ${key}` } }, opts);

  function page(reply: unknown): Page<Rec> {
    const body = rec(reply);
    if (!Array.isArray(body.items)) throw new ProviderError("bad");
    const items = list(body.items);
    // A short page is the last one even when a cursor comes with it.
    return { items, next: items.length >= PAGE ? str(body.next_starting_after) || null : null };
  }
  async function all(path: string, query: Record<string, string> = {}): Promise<Rec[]> {
    const out: Rec[] = [];
    let cursor: string | null = null;
    for (let i = 0; i < MAX_PAGES; i++) {
      const p: Page<Rec> = page(await api.get(path, { limit: String(PAGE), ...query, ...(cursor ? { starting_after: cursor } : {}) }));
      out.push(...p.items);
      if (!p.next) break;
      cursor = p.next;
    }
    return out;
  }

  return {
    countBatch: Number.MAX_SAFE_INTEGER,
    looseLeads: true,
    async check() {
      await api.get("/workspaces/current");
    },
    async campaigns() {
      return (await all("/campaigns")).filter((c) => str(c.id)).map((c) => ({ id: str(c.id), name: str(c.name), status: campaignStatus(num(c.status)), leads: null }));
    },
    async mailboxes() {
      return (await all("/accounts")).map(mailbox).filter((m) => m.email);
    },
    async leadCounts() {
      const rows = list(await api.get("/campaigns/analytics"));
      return Object.fromEntries(rows.map((r) => [str(r.campaign_id), num(r.leads_count)]));
    },
    async campaign(id) {
      const raw = rec(await api.get(`/campaigns/${encodeURIComponent(id)}`));
      if (!str(raw.id)) throw new ProviderError("bad");
      const senders = (Array.isArray(raw.email_list) ? raw.email_list : []).map((e) => ({ email: str(e).toLowerCase(), name: "" }));
      const tags = (Array.isArray(raw.email_tag_list) ? raw.email_tag_list : []).map(str).filter(Boolean);
      if (tags.length) for (const a of await all("/accounts", { tag_ids: tags.join(",") })) senders.push({ email: mailbox(a).email, name: mailbox(a).name });
      return mapCampaign(raw, senders.filter((s, i) => s.email && senders.findIndex((o) => o.email === s.email) === i));
    },
    async blocklist(cursor) {
      const p = page(await api.get("/block-lists-entries", { limit: String(PAGE), ...(cursor ? { starting_after: cursor } : {}) }));
      return { next: p.next, items: p.items.map((e) => ({ value: str(e.bl_value).toLowerCase(), domain: e.is_domain === true })) };
    },
    async leads(campaignId, cursor) {
      const p = page(await api.readByPost("/leads/list", {
        limit: PAGE,
        ...(campaignId === null ? { in_campaign: false } : { campaign: campaignId }),
        ...(cursor ? { starting_after: cursor } : {}),
      }));
      return { next: p.next, items: p.items.map(mapLead) };
    },
  };
}

function campaignStatus(code: number): CampaignStatus {
  if (code === 0) return "draft";
  if (code === 1 || code === 4) return "active";
  return code === 3 ? "completed" : "paused";
}

function mailbox(a: Rec): SourceMailbox {
  const code = num(a.provider_code);
  return { email: str(a.email).toLowerCase(), name: `${str(a.first_name)} ${str(a.last_name)}`.trim(), kind: code === 2 ? "google" : code === 3 ? "microsoft" : "smtp" };
}

function delayMinutes(step: Rec): number {
  const n = Math.max(0, num(step.delay));
  return step.delay_unit === "minutes" ? n : step.delay_unit === "hours" ? n * 60 : n * 1440;
}

function mapCampaign(raw: Rec, senders: SourceCampaign["senders"]): SourceCampaign {
  const notes: Note[] = [];
  const steps: SourceStep[] = [];
  // A step's delay is the wait after it, so it belongs to the next one.
  let wait = 0;
  for (const s of list(list(raw.sequences)[0]?.steps)) {
    const type = str(s.type);
    if (type && type !== "email") notes.push({ code: "steps_skipped" });
    else {
      steps.push({ waitMinutes: wait, variants: list(s.variants).map((v) => ({ subject: str(v.subject), body: str(v.body), disabled: v.v_disabled === true })) });
      wait = 0;
    }
    wait += delayMinutes(s);
  }
  const plan = rec(raw.campaign_schedule);
  const schedules = list(plan.schedules);
  const first = schedules[0];
  if (schedules.length > 1) notes.push({ code: "schedules_extra" });
  if (str(plan.start_date) || str(plan.end_date)) notes.push({ code: "dates" });
  if (num(raw.daily_max_leads) > 0) notes.push({ code: "new_lead_cap", n: num(raw.daily_max_leads) });
  if (raw.stop_for_company === true) notes.push({ code: "company_stop" });
  if ([raw.cc_list, raw.bcc_list].some((l) => Array.isArray(l) && l.length > 0)) notes.push({ code: "cc" });
  return {
    id: str(raw.id),
    name: str(raw.name),
    stopOnReply: raw.stop_on_reply !== false,
    trackOpens: raw.open_tracking === true,
    trackClicks: raw.link_tracking === true,
    dailyLimit: num(raw.daily_limit) || null,
    schedule: first
      ? { timezone: str(first.timezone), from: str(rec(first.timing).from), to: str(rec(first.timing).to), days: Object.entries(rec(first.days)).filter(([, on]) => on === true).map(([d]) => Number(d)) }
      : null,
    steps,
    senders,
    notes,
  };
}

function mapLead(l: Rec): SourceLead {
  const custom: Record<string, string> = {};
  const core = { first_name: str(l.first_name), last_name: str(l.last_name), company: str(l.company_name), phone: str(l.phone) };
  readFields(core, custom, [["personalization", str(l.personalization)], ["company_domain", str(l.company_domain)], ["title", str(l.job_title)], ["website", str(l.website)]]);
  readFields(core, custom, Object.entries(rec(l.payload)).map(([k, v]) => [k, scalar(v)]));
  return { email: str(l.email).toLowerCase(), ...core, custom, state: leadState(l) };
}

function leadState(l: Rec): LeadState {
  const status = num(l.status);
  if (status === -1) return "bounced";
  if (status === -2) return "unsubscribed";
  // Any set interest is an answer: interested, booked, won, no show, not interested, wrong person, lost.
  if ([1, 2, 3, 4, -1, -2, -3, -4].includes(num(l.lt_interest_status)) || num(l.email_reply_count) > 0) return "held";
  if (status === 3 || status === 2 || status === -3 || str(l.timestamp_last_contact) || str(l.last_step_id)) return "partway";
  return "start";
}
