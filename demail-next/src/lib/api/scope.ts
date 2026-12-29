import type { z } from "zod";
import type { campaignSendResolution } from "./schemas";
import type { Database } from "@/lib/database.types";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ContactOrigin } from "@/lib/contact-origin";
import type { ImportRow } from "@/lib/csv";
import { readGooglePlacesKey } from "@/lib/leads/providers";

export const API_TABLES = ["contacts", "labels", "contact_labels", "campaigns", "suppressed_recipients", "mailboxes", "campaign_steps", "campaign_mailboxes", "campaign_contacts", "messages", "threads"] as const;
export type ApiTable = (typeof API_TABLES)[number];

// The only way API code reaches the database: every statement is pinned to one workspace, and a row can never carry another organization_id.
export function scopedDb(client: SupabaseClient, orgId: string) {
  const pin = (row: Record<string, unknown>) => ({ ...row, organization_id: orgId });
  const unpin = (row: Record<string, unknown>) => {
    const { organization_id: _ignored, ...rest } = row;
    void _ignored;
    return rest;
  };
  return {
    filteredLabel: (args: Omit<Database["public"]["Functions"]["filtered_contact_label"]["Args"], "p_org">) =>
      client.rpc("filtered_contact_label", { ...args, p_org: orgId }),
    hasUsableGooglePlacesKey: async () => Boolean(await readGooglePlacesKey(client, orgId)),
    leadSettings: () => client.from("lead_settings")
      .select("google_enabled, daily_search_limit, google_daily_limit").eq("organization_id", orgId).maybeSingle(),
    contactImportStatus: (id: string) => client.from("contact_import_checkpoints")
      .select("id,next_batch,hashes,created,updated,blocked,skipped,tagged,touched_at")
      .eq("organization_id", orgId).eq("id", id).maybeSingle(),
    importContactBatch: (rows: ImportRow[], origin?: ContactOrigin) => origin
      ? client.rpc("import_contact_batch_with_origin", { p_org: orgId, p_rows: rows, p_origin: origin })
      : client.rpc("import_contact_batch", { p_org: orgId, p_rows: rows }),
    campaignPolicyIssue: (campaignId: string) => client.rpc("campaign_policy_issue", { p_org: orgId, p_campaign: campaignId }),
    campaignAudienceReadiness: (campaignId: string) =>
      client.rpc("campaign_audience_readiness", { p_org: orgId, p_campaign: campaignId }),
    campaignMissingMergeFields: (campaignId: string, fields: string[]) =>
      client.rpc("campaign_missing_merge_fields", { p_campaign: campaignId, p_fields: fields }),
    campaignOutcomes: (campaignId: string, from: string, until: string) =>
      client.rpc("campaign_outcomes", { p_org: orgId, p_campaign: campaignId, p_from: from, p_until: until }),
    resolveCampaignSend: (keyId: string, campaignId: string, messageId: string, evidence: z.infer<typeof campaignSendResolution>) =>
      client.rpc("resolve_campaign_send", {
        p_org: orgId, p_key: keyId, p_campaign: campaignId, p_message: messageId,
        p_outcome: evidence.outcome, p_reference: evidence.reference,
        p_rfc_message_id: evidence.outcome === "sent" ? evidence.rfc_message_id : undefined,
        p_sent_at: evidence.outcome === "sent" ? evidence.sent_at : undefined,
      }),
    replaceCampaignSenders: (campaignId: string, mailboxIds: string[]) =>
      client.rpc("replace_campaign_senders", { p_org: orgId, p_campaign: campaignId, p_mailbox_ids: mailboxIds, p_require_draft: true }),
    enrollCampaignDraft: (campaignId: string, contactIds: string[]) =>
      client.rpc("enroll_campaign_draft", { p_org: orgId, p_campaign: campaignId, p_contact_ids: contactIds }),
    appendCampaignStep: (fields: Omit<Database["public"]["Functions"]["append_campaign_step"]["Args"], "p_org">) => client.rpc("append_campaign_step", { ...fields, p_org: orgId }),
    select: (table: ApiTable, columns: string, options?: { count: "exact" }) => client.from(table).select(columns, options).eq("organization_id", orgId),
    insert: (table: ApiTable, row: Record<string, unknown>) => client.from(table).insert(pin(row)),
    update: (table: ApiTable, patch: Record<string, unknown>) => client.from(table).update(unpin(patch)).eq("organization_id", orgId),
    delete: (table: ApiTable) => client.from(table).delete().eq("organization_id", orgId),
  };
}
export type ScopedDb = ReturnType<typeof scopedDb>;
