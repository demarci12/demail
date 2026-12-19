import "server-only";
import { fieldKey } from "../template";
import { list, num, ProviderError, providerClient, rec, scalar, str, unwrap, type ClientOptions, type Rec } from "../http";
import { readFields } from "../lead";
import type { CampaignStatus, LeadStat, LeadState, Note, Session, SourceCampaign, SourceLead, SourceMailbox, SourceStep } from "../types";

const BASE = "https://server.smartlead.ai/api/v1";
const PAGE = 100;
const BIG_PAGE = 1000;
const MAX_PAGES = 60;

// Read only. The single-account endpoint is never called: it answers with mailbox passwords.
export function openSmartlead(key: string, opts?: ClientOptions): Session {
  const api = providerClient(BASE, { query: { api_key: key } }, opts);
  let campaignList: Promise<Rec[]> | null = null;
  const campaigns = () => (campaignList ??= api.get("/campaigns/").then((r) => unwrap(r, "campaigns")));
  let categoryList: Promise<Map<string, Rec>> | null = null;
  const categories = () => (categoryList ??= api.get("/leads/fetch-categories").then((r) => new Map(unwrap(r).map((c) => [str(c.id), c]))));
  const path = (id: string, rest: string) => `/campaigns/${encodeURIComponent(id)}/${rest}`;

  return {
    countBatch: 10,
    looseLeads: false,
    async check() {
      await categories();
    },
    async campaigns() {
      return (await campaigns()).filter((c) => str(c.id)).map((c) => ({ id: str(c.id), name: str(c.name), status: campaignStatus(str(c.status)), leads: null }));
    },
    async mailboxes() {
      const out: SourceMailbox[] = [];
      for (let i = 0; i < MAX_PAGES; i++) {
        const rows = unwrap(await api.get("/email-accounts/", { offset: String(i * PAGE), limit: String(PAGE) }));
        out.push(...rows.map(mailbox).filter((m) => m.email));
        if (rows.length < PAGE) break;
      }
      return out;
    },
    async leadCounts(ids) {
      const out: Record<string, number> = {};
      for (const id of ids) out[id] = num(rec(await api.get(path(id, "leads"), { offset: "0", limit: "1" })).total_leads);
      return out;
    },
    async campaign(id) {
      const raw = (await campaigns()).find((c) => str(c.id) === id);
      if (!raw) throw new ProviderError("not_found");
      const sequences = unwrap(await api.get(path(id, "sequences")));
      const accounts = unwrap(await api.get(path(id, "email-accounts")));
      return mapCampaign(id, raw, sequences, accounts.map(mailbox).filter((m) => m.email));
    },
    async blocklist(cursor) {
      const offset = num(cursor);
      const rows = unwrap(await api.get("/leads/get-domain-block-list", { offset: String(offset), limit: String(BIG_PAGE) }));
      return {
        next: rows.length >= BIG_PAGE ? String(offset + rows.length) : null,
        items: rows.map((r) => ({ value: str(r.email_or_domain), domain: !str(r.email_or_domain).replace(/^\*?[.@]+/, "").includes("@") })),
      };
    },
    async stats(id, cursor) {
      const offset = num(cursor);
      const rows = unwrap(await api.get(path(id, "statistics"), { offset: String(offset), limit: String(BIG_PAGE) }));
      return {
        next: rows.length >= BIG_PAGE ? String(offset + rows.length) : null,
        items: rows.filter((r) => str(r.lead_email)).map((r) => ({
          email: str(r.lead_email).toLowerCase(),
          steps: Math.max(1, Math.floor(num(r.sequence_number))),
          replied: r.is_replied === true,
          // A sender bounce is the mailbox's own fault and says nothing about the lead.
          bounced: r.is_bounced === true && r.sender_bounce !== true,
          unsubscribed: r.is_unsubscribed === true,
        })),
      };
    },
    async leads(id, cursor, lookup) {
      if (id === null) return { items: [], next: null };
      const offset = num(cursor);
      const reply = await api.get(path(id, "leads"), { offset: String(offset), limit: String(PAGE) });
      const rows = unwrap(reply);
      const known = await categories();
      const stats = await lookup(rows.map((r) => str(rec(r.lead).email).toLowerCase()).filter(Boolean));
      const end = offset + rows.length;
      const total = rec(reply).total_leads;
      const more = rows.length > 0 && (str(total) ? end < num(total) : rows.length === PAGE);
      return { next: more ? String(end) : null, items: rows.map((r) => mapLead(r, known, stats)) };
    },
  };
}

function campaignStatus(s: string): CampaignStatus {
  const v = s.toUpperCase();
  if (v === "ACTIVE") return "active";
  if (v === "PAUSED") return "paused";
  return v === "STOPPED" || v === "COMPLETED" || v === "ARCHIVED" ? "completed" : "draft";
}

function mailbox(a: Rec): SourceMailbox {
  const type = str(a.type).toUpperCase();
  return { email: str(a.from_email).toLowerCase(), name: str(a.from_name), kind: type === "GMAIL" ? "google" : type === "OUTLOOK" ? "microsoft" : "smtp" };
}

function mapCampaign(id: string, c: Rec, sequences: Rec[], senders: SourceMailbox[]): SourceCampaign {
  const notes: Note[] = [];
  const steps: SourceStep[] = [];
  // Here a step's delay is the wait before it.
  let wait = 0;
  for (const s of [...sequences].sort((a, b) => num(a.seq_number) - num(b.seq_number))) {
    const delay = rec(s.seq_delay_details);
    wait += Math.max(0, num(delay.delay_in_days ?? delay.delayInDays)) * 1440;
    const type = str(s.seq_type).toUpperCase();
    if (type && type !== "EMAIL") {
      notes.push({ code: "steps_skipped" });
      continue;
    }
    const own = list(s.sequence_variants);
    const listed = own.length ? own : list(s.seq_variants);
    const variants = (listed.length ? listed : [s]).filter((v) => v.is_deleted !== true);
    steps.push({ waitMinutes: wait, variants: variants.map((v) => ({ subject: str(v.subject), body: str(v.email_body), disabled: false })) });
    wait = 0;
  }
  if (str(c.parent_campaign_id)) notes.push({ code: "subsequence" });
  const stop = str(c.stop_lead_settings).toUpperCase();
  if (stop === "OPENED_EMAIL" || stop === "CLICKED_LINK") notes.push({ code: "stop_trigger" });
  if (str(c.follow_up_percentage) && num(c.follow_up_percentage) < 100) notes.push({ code: "followup_share", n: num(c.follow_up_percentage) });
  if (num(c.max_leads_per_day) > 0) notes.push({ code: "new_lead_cap", n: num(c.max_leads_per_day) });
  if (str(c.schedule_start_time)) notes.push({ code: "dates" });
  const track = (Array.isArray(c.track_settings) ? c.track_settings : []).map((t) => str(t).toUpperCase());
  const cron = c.scheduler_cron_value ? rec(c.scheduler_cron_value) : null;
  return {
    id,
    name: str(c.name),
    stopOnReply: stop !== "NEVER",
    trackOpens: !track.includes("DONT_EMAIL_OPEN"),
    trackClicks: !track.includes("DONT_LINK_CLICK"),
    dailyLimit: null,
    schedule: cron
      ? { timezone: str(cron.tz), from: str(cron.startHour), to: str(cron.endHour), days: (Array.isArray(cron.days) ? cron.days : []).map((d) => num(d) % 7) }
      : null,
    steps,
    senders,
    notes,
  };
}

const truthy = (v: unknown) => !["", "false", "0"].includes(scalar(v).toLowerCase()) || (typeof v === "object" && v !== null);

function mapLead(row: Rec, categories: Map<string, Rec>, stats: Map<string, LeadStat>): SourceLead {
  const l = rec(row.lead);
  const email = str(l.email).toLowerCase();
  const custom: Record<string, string> = {};
  const core = { first_name: str(l.first_name), last_name: str(l.last_name), company: str(l.company_name), phone: str(l.phone_number) };
  readFields(core, custom, [["website", str(l.website) || str(l.company_url)], ["linkedin", str(l.linkedin_profile)], ["location", str(l.location)]]);
  readFields(core, custom, Object.entries(rec(l.custom_fields)).map(([k, v]) => [k, scalar(v)]));
  return { email, ...core, custom, state: leadState(row, l, categories, stats.get(email)) };
}

function leadState(row: Rec, lead: Rec, categories: Map<string, Rec>, stat: LeadStat | undefined): LeadState {
  const status = str(row.status).toUpperCase();
  const unsubscribed = lead.is_unsubscribed === true || stat?.unsubscribed || Object.values(rec(lead.unsubscribed_client_id_map)).some(truthy);
  if (unsubscribed || status === "BLOCKED") return "unsubscribed";
  if (stat?.bounced) return "bounced";
  const category = categories.get(str(row.lead_category_id));
  const name = fieldKey(str(category?.name));
  if (name === "do_not_contact") return "unsubscribed";
  // Every other category is an answer, except the two an automatic reply produces.
  if (str(row.lead_category_id) && name !== "out_of_office" && name !== "sender_originated_bounce") return "held";
  if (stat?.replied) return "held";
  if ((stat?.steps ?? 0) > 0) return "partway";
  return status === "STARTED" || status === "" ? "start" : "partway";
}
