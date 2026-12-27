import { INTENTS } from "@/lib/ai/shared";
import { z } from "zod";
import { contactPersonName } from "@/lib/contact-name";
import { normalizeTimezone } from "@/lib/timezone";
import { campaignSettingsFields, campaignWindowError, orderedCampaignWindow } from "@/lib/campaign-settings";

const text = (max: number) => z.string().trim().max(max);
const email = z.string().trim().toLowerCase().email().max(320);

export const contactCreate = z.object({
  email,
  first_name: contactPersonName,
  last_name: contactPersonName,
  company: text(200).nullish(),
  phone: text(50).nullish(),
  timezone: text(64).nullish().transform((value, ctx) => {
    if (!value) return value === undefined ? undefined : null;
    const name = normalizeTimezone(value);
    if (!name) ctx.addIssue({ code: "custom", message: "use an IANA timezone such as Europe/Budapest" });
    return name;
  }),
  custom_fields: z.record(z.string().max(60), z.union([z.string().max(1000), z.number(), z.boolean(), z.null()])).refine((o) => Object.keys(o).length <= 50, "at most 50 custom fields").optional(),
});
export const contactUpdate = contactCreate
  .partial()
  .extend({ subscribed: z.boolean().optional() })
  .refine((o) => Object.keys(o).length > 0, "send at least one field to change");

export const labelCreate = z.object({ name: z.string().trim().min(1).max(60), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional() });
export const suppressionCreate = z.object({ email, reason: text(300).nullish() });

const mutableCampaignSettings = campaignSettingsFields.partial().strict();
export const campaignCreate = mutableCampaignSettings.required({ name: true }).refine(orderedCampaignWindow, campaignWindowError);
export const campaignUpdate = mutableCampaignSettings
  .refine((value) => Object.keys(value).length > 0, "send at least one field to change")
  .refine(orderedCampaignWindow, campaignWindowError);

export const listQuery = z.object({ limit: z.string().optional(), cursor: z.string().optional() });
export const replyFilters = {
  status: z.enum(["open", "archived"]).optional(),
  intent: z.enum([...INTENTS, "unclassified"]).optional(),
  unread_only: z.boolean().optional(),
};
export const replyQuery = listQuery.extend({
  ...replyFilters,
  unread_only: z.enum(["true", "false"]).transform(v => v === "true").optional(),
}).strict();
export type ReplyFilters = Pick<z.infer<typeof replyQuery>, keyof typeof replyFilters>;
export const campaignListFilters = {
  status: z.enum(["draft", "active", "paused", "completed"]).optional(),
  query: z.string().trim().max(100).refine(s => !s.includes("\0"), "Invalid campaign search").optional(),
};
export const campaignListQuery = listQuery.extend(campaignListFilters);
export type CampaignListFilters = Pick<z.infer<typeof campaignListQuery>, "status" | "query">;
export const contactListQuery = listQuery.extend({ email: z.string().max(320).optional() });

export const CONTACT_COLUMNS = "id, email, first_name, last_name, company, phone, timezone, timezone_guess, custom_fields, subscribed, import_origin, created_at, updated_at";
export const LABEL_COLUMNS = "id, name, color, created_at";
export const CAMPAIGN_COLUMNS = "id, name, status, stop_on_reply, daily_limit, timezone, send_days, send_start, send_end, created_at, updated_at";
export const CAMPAIGN_METADATA_COLUMNS = `${CAMPAIGN_COLUMNS}, track_opens, track_clicks, skip_holidays, esp_matching, lead_local_time`;
export const SUPPRESSION_COLUMNS = "id, email, reason, source, campaign_id, expires_at, created_at";
export const MAILBOX_COLUMNS = "id, email, from_name, provider, status, daily_limit, min_gap_seconds, timezone, last_synced_at, created_at";

export const campaignSendResolution = z.discriminatedUnion("outcome", [
  z.strictObject({
    outcome: z.literal("sent"),
    reference: z.string().trim().min(1).max(200),
    rfc_message_id: z.string().trim().min(1).max(998),
    sent_at: z.iso.datetime({ offset: true }),
  }),
  z.strictObject({
    outcome: z.literal("not_sent"),
    reference: z.string().trim().min(1).max(200),
  }),
]);
