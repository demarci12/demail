// Neutral shapes both connectors return; the rest of the import never sees a provider's own format.
export const TOOLS = ["instantly", "smartlead"] as const;
export type Tool = (typeof TOOLS)[number];
export const TOOL_NAMES: Record<Tool, string> = { instantly: "Instantly", smartlead: "Smartlead" };
export const isTool = (v: unknown): v is Tool => typeof v === "string" && (TOOLS as readonly string[]).includes(v);

// Something that did not carry over; the page translates the code.
export const NOTE_CODES = [
  "steps_skipped", "step_empty", "no_steps", "subject_missing", "followup_subject", "spintax", "conditions", "sender_token", "tokens_removed", "unsubscribe",
  "formatting", "wait_added", "wait_capped", "schedule_default", "schedules_extra", "dates", "new_lead_cap", "cc", "company_stop", "subsequence", "stop_trigger",
  "followup_share", "variants_extra", "text_cut",
] as const;
export type NoteCode = (typeof NOTE_CODES)[number];
export type Note = { code: NoteCode; n?: number };

export type CampaignStatus = "draft" | "active" | "paused" | "completed";
export type CampaignSummary = { id: string; name: string; status: CampaignStatus; leads: number | null };
export type SourceMailbox = { email: string; name: string; kind: "google" | "microsoft" | "smtp" };
export type SourceVariant = { subject: string; body: string; disabled: boolean };
export type SourceStep = { waitMinutes: number; variants: SourceVariant[] };
export type SourceCampaign = {
  id: string;
  name: string;
  stopOnReply: boolean;
  trackOpens: boolean;
  trackClicks: boolean;
  dailyLimit: number | null;
  schedule: { timezone: string; days: number[]; from: string; to: string } | null; // days: 0 Sunday to 6 Saturday
  steps: SourceStep[];
  senders: { email: string; name: string }[];
  notes: Note[];
};

// start: never contacted. partway: the other tool already wrote to them. held: replied, booked or answered no.
export type LeadState = "start" | "partway" | "held" | "unsubscribed" | "bounced";
export type SourceLead = {
  email: string;
  first_name: string;
  last_name: string;
  company: string;
  phone: string;
  custom: Record<string, string>;
  state: LeadState;
};
export type LeadStat = { email: string; steps: number; replied: boolean; bounced: boolean; unsubscribed: boolean };
export type BlockEntry = { value: string; domain: boolean };
export type Page<T> = { items: T[]; next: string | null };
export type StatLookup = (emails: string[]) => Promise<Map<string, LeadStat>>;

export type Session = {
  // Confirms the key works; throws ProviderError when it does not.
  check(): Promise<void>;
  campaigns(): Promise<CampaignSummary[]>;
  mailboxes(): Promise<SourceMailbox[]>;
  // Lead totals for these campaigns; countBatch is how many ids one call should get.
  leadCounts(ids: string[]): Promise<Record<string, number>>;
  countBatch: number;
  campaign(id: string): Promise<SourceCampaign>;
  blocklist(cursor: string | null): Promise<Page<BlockEntry>>;
  // Present when lead progress lives in a separate listing that has to be read first.
  stats?(campaignId: string, cursor: string | null): Promise<Page<LeadStat>>;
  // campaignId null reads leads outside every campaign, where the tool has them.
  leads(campaignId: string | null, cursor: string | null, stats: StatLookup): Promise<Page<SourceLead>>;
  looseLeads: boolean;
};

export type MigrationOptions = { blocklist: boolean; campaigns: boolean; leads: boolean; campaign_ids: string[] };
export type MigrationPreview = { campaigns?: CampaignSummary[]; mailboxes?: SourceMailbox[]; blocklist?: number; blocklist_more?: boolean; truncated?: boolean };
export type ScanPhase = "campaigns" | "mailboxes" | "counts" | "blocklist";
export type RunPhase = "blocklist" | "campaigns" | "leads";
export type Progress = { phase?: ScanPhase | RunPhase; i?: number; page?: string | null; stats?: boolean };
