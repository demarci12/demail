import { inspectSequencePlan } from "@/lib/api/campaign-plan";
import { campaignBrief } from "@/lib/campaign-brief";
import { planInput, planMailboxes } from "@/lib/mail/plan";
import { z } from "zod";
import { api, ok } from "@/lib/api/handler";
import { readLeadProviderReadiness } from "@/lib/api/lead-readiness";
import { transition } from "@/lib/api/campaign-state";
import { createContact, exportContactsCsv, getContact, listContacts, updateContact } from "@/lib/api/contacts";
import { stepSchema } from "@/lib/campaign-step-fields";
import { appendCampaignStep, createCampaignDraft, enrollCampaignDraft, getCampaign, getCampaignOutcomes, inspectCampaignLaunch, listCampaignEnrollments, listCampaignSendsNeedingReview, listCampaigns, listCampaignSenders, listCampaignSteps, previewCampaignEmail, replaceCampaignSenders, resolveCampaignSend, updateCampaignSettings } from "@/lib/api/campaigns";
import { hasScope, type Scope } from "@/lib/api/keys";
import { replyFilters, campaignListFilters, campaignCreate, campaignSendResolution, campaignUpdate, contactCreate, contactUpdate, labelCreate, suppressionCreate } from "@/lib/api/schemas";
import { ApiError } from "@/lib/api/errors";
import { changeContactLabel, createLabel, listLabels } from "@/lib/api/labels";
import { listSuppression, suppressRecipient } from "@/lib/api/suppression";
import { listMailboxes } from "@/lib/api/mailboxes";
import { DEFAULT_LIMIT, MAX_LIMIT } from "@/lib/api/pagination";
import { readMailboxReadiness } from "@/lib/api/mailbox-readiness";
import { contactOrigin } from "@/lib/contact-origin";
import { filteredLabelInput, filteredLabel, previewId } from "@/lib/segments/filtered-label";
import { COLUMN_TARGETS, DUPLICATE_POLICIES } from "@/lib/csv";
import { getContactImport, checkedContactCsv, importContactCsv, reviewContactCsv } from "@/lib/api/contact-import";
import { listCampaignReplyThreads } from "@/lib/api/campaigns";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const versions = ["2025-11-25", "2025-06-18", "2025-03-26"];
const envelope = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.string(), z.number().int()]).optional(),
  method: z.string(),
  params: z.record(z.string(), z.unknown()).optional(),
});
const readinessArgs = z.strictObject({});
const listArgs = z.strictObject({
  limit: z.number().int().min(1).max(MAX_LIMIT).optional(),
  cursor: z.string().min(1).max(200).optional(),
});
const campaignListArgs = listArgs.extend(campaignListFilters);
const contactListArgs = listArgs.extend({ email: z.string().max(320).optional() });
const idArgs = z.strictObject({ id: z.uuid() });
const previewEmailArgs = idArgs.extend({ step_id: z.uuid(), contact_id: z.uuid().optional() });
const outcomesArgs = idArgs.extend({ from: z.iso.date(), until: z.iso.date() });
const idempotencyKey = z.string().regex(/^[!-~]{1,128}$/);
const draftArgs = z.strictObject({
  idempotency_key: idempotencyKey,
  campaign: campaignCreate,
});
const pauseCampaignArgs = idArgs.extend({ idempotency_key: idempotencyKey });
const updateCampaignArgs = pauseCampaignArgs.extend({ settings: campaignUpdate });
const createContactArgs = z.strictObject({ idempotency_key: idempotencyKey, contact: contactCreate });
const previewContactArgs = z.strictObject({
  csv: z.string().min(1).max(75_000),
  duplicate_policy: z.enum(DUPLICATE_POLICIES).optional(),
  targets: z.array(z.enum(COLUMN_TARGETS)).min(1).max(500).optional(),
  origin: contactOrigin.optional(),
});
const importContactArgs = previewContactArgs.extend({
  idempotency_key: idempotencyKey,
  preview_id: z.string().regex(/^[a-f0-9]{64}$/).optional(),
});
const suppressRecipientArgs = z.strictObject({ idempotency_key: idempotencyKey, recipient: suppressionCreate });
const applyFilteredLabel = filteredLabelInput.extend({ preview_id: previewId, idempotency_key: idempotencyKey });
const createLabelArgs = z.strictObject({ idempotency_key: idempotencyKey, label: labelCreate });
const assignLabelArgs = z.strictObject({ idempotency_key: idempotencyKey, contact_id: z.uuid(), label_id: z.uuid() });
const updateContactArgs = idArgs.extend({ idempotency_key: idempotencyKey, contact: contactUpdate });
const listStepArgs = idArgs.extend({
  limit: z.number().int().min(1).max(25).optional(),
  after_position: z.number().int().nonnegative().max(2147483647).optional(),
});
const enrollContactsArgs = idArgs.extend({ idempotency_key: idempotencyKey, contact_ids: z.array(z.uuid()).min(1).max(1000) });
const enrollmentArgs = listArgs.extend({ id: z.uuid() });
const replyArgs = enrollmentArgs.extend(replyFilters);
const sendResolutionArgs = idArgs.extend({
  message_id: z.uuid(),
  idempotency_key: idempotencyKey,
  operator_confirmed: z.literal(true),
  evidence: campaignSendResolution,
});
const replaceSendersArgs = idArgs.extend({ idempotency_key: idempotencyKey, mailbox_ids: z.array(z.uuid()).max(1000) });
const senderArgs = idArgs.extend({ limit: z.number().int().min(1).max(MAX_LIMIT).optional(), after_mailbox_id: z.uuid().optional() });
const appendStepArgs = idArgs.extend({ idempotency_key: idempotencyKey, type: z.enum(["email", "wait"]), step: stepSchema });
const call = z.discriminatedUnion("name", [
  z.object({ name: z.literal("plan_campaign_sequence"), arguments: campaignBrief }),
  z.object({ name: z.literal("plan_mailboxes"), arguments: planInput }),
  z.object({ name: z.literal("mailbox_readiness"), arguments: readinessArgs.optional() }),
  z.object({ name: z.literal("lead_provider_readiness"), arguments: readinessArgs.optional() }),
  z.object({ name: z.literal("list_mailboxes"), arguments: listArgs.optional() }),
  z.object({ name: z.literal("list_campaigns"), arguments: campaignListArgs.optional() }),
  z.object({ name: z.literal("get_campaign_outcomes"), arguments: outcomesArgs }),
  z.object({ name: z.literal("list_campaign_reply_threads"), arguments: replyArgs }),
  z.object({ name: z.literal("get_campaign"), arguments: idArgs }),
  z.object({ name: z.literal("inspect_campaign_launch"), arguments: idArgs }),
  z.object({ name: z.literal("list_campaign_steps"), arguments: listStepArgs }),
  z.object({ name: z.literal("preview_campaign_email"), arguments: previewEmailArgs }),
  z.object({ name: z.literal("append_campaign_step"), arguments: appendStepArgs }),
  z.object({ name: z.literal("enroll_campaign_contacts"), arguments: enrollContactsArgs }),
  z.object({ name: z.literal("list_campaign_sends_needing_review"), arguments: enrollmentArgs }),
  z.object({ name: z.literal("resolve_campaign_send"), arguments: sendResolutionArgs }),
  z.object({ name: z.literal("list_campaign_enrollments"), arguments: enrollmentArgs }),
  z.object({ name: z.literal("replace_campaign_senders"), arguments: replaceSendersArgs }),
  z.object({ name: z.literal("list_campaign_senders"), arguments: senderArgs }),
  z.object({ name: z.literal("create_campaign_draft"), arguments: draftArgs }),
  z.object({ name: z.literal("update_campaign_settings"), arguments: updateCampaignArgs }),
  z.object({ name: z.literal("pause_campaign"), arguments: pauseCampaignArgs }),
  z.object({ name: z.literal("list_contacts"), arguments: contactListArgs.optional() }),
  z.object({ name: z.literal("export_contacts_csv"), arguments: listArgs.optional() }),
  z.object({ name: z.literal("get_contact_import"), arguments: idArgs }),
  z.object({ name: z.literal("get_contact"), arguments: idArgs }),
  z.object({ name: z.literal("create_contact"), arguments: createContactArgs }),
  z.object({ name: z.literal("preview_filtered_label"), arguments: filteredLabelInput }),
  z.object({ name: z.literal("apply_filtered_label"), arguments: applyFilteredLabel }),
  z.object({ name: z.literal("preview_contacts_csv"), arguments: previewContactArgs }),
  z.object({ name: z.literal("import_contacts_csv"), arguments: importContactArgs }),
  z.object({ name: z.literal("update_contact"), arguments: updateContactArgs }),
  z.object({ name: z.literal("list_suppression"), arguments: listArgs.optional() }),
  z.object({ name: z.literal("suppress_recipient"), arguments: suppressRecipientArgs }),
  z.object({ name: z.literal("list_labels"), arguments: listArgs.optional() }),
  z.object({ name: z.literal("create_label"), arguments: createLabelArgs }),
  z.object({ name: z.literal("assign_contact_label"), arguments: assignLabelArgs }),
  z.object({ name: z.literal("remove_contact_label"), arguments: assignLabelArgs }),
]);
const toolScopes: Record<z.infer<typeof call>["name"], Scope> = {
  plan_campaign_sequence: "campaigns:read",
  plan_mailboxes: "mailboxes:read",
  mailbox_readiness: "mailboxes:read",
  lead_provider_readiness: "leads:read",
  list_mailboxes: "mailboxes:read",
  list_campaigns: "campaigns:read",
  get_campaign: "campaigns:read",
  get_campaign_outcomes: "campaigns:read",
  list_campaign_reply_threads: "campaigns:read",
  inspect_campaign_launch: "campaigns:read",
  list_campaign_steps: "campaigns:read",
  preview_campaign_email: "campaigns:read",
  append_campaign_step: "campaigns:write",
  enroll_campaign_contacts: "campaigns:write",
  list_campaign_sends_needing_review: "campaigns:read",
  resolve_campaign_send: "campaigns:write",
  list_campaign_enrollments: "campaigns:read",
  replace_campaign_senders: "campaigns:write",
  list_campaign_senders: "campaigns:read",
  create_campaign_draft: "campaigns:write",
  update_campaign_settings: "campaigns:write",
  pause_campaign: "campaigns:write",
  list_contacts: "contacts:read",
  export_contacts_csv: "contacts:read",
  get_contact_import: "contacts:read",
  get_contact: "contacts:read",
  create_contact: "contacts:write",
  preview_filtered_label: "contacts:write",
  apply_filtered_label: "contacts:write",
  preview_contacts_csv: "contacts:write",
  import_contacts_csv: "contacts:write",
  update_contact: "contacts:write",
  list_suppression: "suppression:read",
  suppress_recipient: "suppression:write",
  list_labels: "labels:read",
  create_label: "labels:write",
  assign_contact_label: "contacts:write",
  remove_contact_label: "contacts:write",
};
const tools = [
  {
    name: "preview_filtered_label",
    description: "Preview adding or removing one workspace label across all contacts matching a nonempty filter. Up to 1,000 matches before optional exclusions. Returns counts and preview_id only. No writes.",
    inputSchema: z.toJSONSchema(filteredLabelInput, { io: "input" }),
    annotations: { readOnlyHint: true },
  },
  {
    name: "apply_filtered_label",
    description: "Apply the reviewed label change with identical filters, exclusions, label, operation and preview_id. Retry with the same idempotency key. If the selection changed, preview again and use a new key.",
    inputSchema: z.toJSONSchema(applyFilteredLabel, { io: "input" }),
    annotations: { readOnlyHint: false },
  },
  {
    name: "preview_contacts_csv",
    description: "Dry run for up to 500 CSV rows. Optionally supply one target per column in file order. Returns ordered targets, counts before workspace checks, and preview_id without contact values. For duplicate emails in the file, merge uses later nonempty values, first or last keeps a whole row. Opt-outs always win. Pass the identical CSV, duplicate_policy, targets and origin with preview_id to import_contacts_csv. No contacts or permissions are changed.",
    inputSchema: z.toJSONSchema(previewContactArgs, { io: "input" }),
    annotations: { readOnlyHint: true },
  },
  {
    name: "import_contacts_csv",
    description: "Use preview_contacts_csv first. Custom targets and duplicate_policy require its preview_id. Import up to 500 CSV rows into this workspace, using recognized headers such as email, first_name, company and timezone (an IANA name such as Europe/Budapest). Merges duplicates by default, skips suppressed addresses, preserves subscription status, and returns counts. Optional origin records source details on new contacts only. Use permission review to keep new contacts unsubscribed. Consent or other requires a supplied evidence reference. Never infer permission from CSV data. Retry with identical arguments.",
    inputSchema: z.toJSONSchema(importContactArgs, { io: "input" }),
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  {
    name: "lead_provider_readiness",
    description: "Inspect configured lead sources, search limits, and cost confirmation requirements without running a search.",
    inputSchema: z.toJSONSchema(readinessArgs),
    annotations: { readOnlyHint: true },
  },
  {
    name: "plan_campaign_sequence",
    description: "Preview a guided sequence in English or Hungarian. Start with locale and goal. Ask for missing facts and repeat with exact field names and verified answers. Never invent results or previous interest. Review sample copy and claims. After authorization create a draft. Repeat with the same brief and campaign_id for the next append_campaign_step arguments. Recheck after each authorized write. Stop on mismatch or no progress. Never retry under a new key. No writes, AI calls or sending.",
    inputSchema: z.toJSONSchema(campaignBrief, { io: "input" }),
    annotations: { readOnlyHint: true },
  },
  {
    name: "plan_mailboxes",
    description: "Preview up to ten addresses on a domain you control. Check public DNS and return workspace TXT instructions. Repeat after DNS publication. Creates no inboxes and sends no mail.",
    inputSchema: z.toJSONSchema(planInput),
    annotations: { readOnlyHint: true },
  },
  {
    name: "mailbox_readiness",
    description: "Check campaign_sender_id and campaign_sender_available. For health_paused review Deliverability. Follow connection_handoff, then repeat this check. Stored configuration and health only.",
    inputSchema: z.toJSONSchema(readinessArgs),
    annotations: { readOnlyHint: true },
  },
  {
    name: "list_mailboxes",
    description: "List mailboxes. For campaigns choose only rows with campaign_sender_available true and verify provider terms. Pass pagination.next_cursor unchanged to continue.",
    inputSchema: z.toJSONSchema(listArgs),
    annotations: { readOnlyHint: true },
  },
  {
    name: "list_campaigns",
    description: "Filter campaigns by status and literal name query. Keep filters unchanged between pages. List campaigns with sender_issue and a read-only sender_handoff. Select the indicated workspace. An active campaign needs a human decision before pausing for reassignment. Check mailbox_readiness for no_active_sender or replace_provider. Resolve health_paused in Deliverability. Verify settings for check_settings. Always inspect_campaign_launch before review. Pass pagination.next_cursor unchanged to continue.",
    inputSchema: z.toJSONSchema(campaignListArgs),
    annotations: { readOnlyHint: true },
  },
  {
    name: "get_campaign_outcomes",
    description: "Count messages sent, contacts that replied, and bounce events in a UTC date window. The unsubscribed contact count describes current audience state across all dates.",
    inputSchema: z.toJSONSchema(outcomesArgs),
    annotations: { readOnlyHint: true },
  },
  {
    name: "list_campaign_reply_threads",
    description: "List campaign reply metadata without message content. Filter by status, intent (including unclassified) and unread_only. By default both open and archived threads are included. Keep filters and pagination.next_cursor unchanged to continue.",
    inputSchema: z.toJSONSchema(replyArgs),
    annotations: { readOnlyHint: true },
  },
  {
    name: "get_campaign",
    description: "Read a campaign and its stored settings by its workspace campaign ID.",
    inputSchema: z.toJSONSchema(idArgs),
    annotations: { readOnlyHint: true },
  },
  {
    name: "list_contacts",
    description: "List workspace contacts, optionally filtering to one exact email address. Pass pagination.next_cursor unchanged to continue.",
    inputSchema: z.toJSONSchema(contactListArgs),
    annotations: { readOnlyHint: true },
  },
  {
    name: "export_contacts_csv",
    description: "Export a workspace contact page as CSV with the dashboard export columns and spreadsheet formula protection. Pass pagination.next_cursor unchanged to continue. Each page includes the same header.",
    inputSchema: z.toJSONSchema(listArgs),
    annotations: { readOnlyHint: true },
  },
  {
    name: "get_contact_import",
    description: "Check committed batches and counts by dashboard import ID. Incomplete may mean uploading or paused. Only the original uploader can continue in the dashboard with the same file and settings. Completion excludes email verification.",
    inputSchema: z.toJSONSchema(idArgs),
    annotations: { readOnlyHint: true },
  },
  {
    name: "get_contact",
    description: "Read a workspace contact by ID, including its stored subscription flag.",
    inputSchema: z.toJSONSchema(idArgs),
    annotations: { readOnlyHint: true },
  },
  {
    name: "list_suppression",
    description: "List stored recipient suppressions, including campaign scope and expiration. Pass pagination.next_cursor unchanged to continue.",
    inputSchema: z.toJSONSchema(listArgs),
    annotations: { readOnlyHint: true },
  },
  {
    name: "list_labels",
    description: "List existing contact labels in the workspace. Pass pagination.next_cursor unchanged to continue.",
    inputSchema: z.toJSONSchema(listArgs),
    annotations: { readOnlyHint: true },
  },
  {
    name: "create_campaign_draft",
    description: "Save campaign settings as a draft. Reuse the same idempotency key and campaign settings for a retry.",
    inputSchema: z.toJSONSchema(draftArgs, { io: "input" }),
    annotations: { readOnlyHint: false },
  },
  {
    name: "update_campaign_settings",
    description: "Save campaign settings without changing campaign status. Reuse the same idempotency key and settings for a retry.",
    inputSchema: z.toJSONSchema(updateCampaignArgs, { io: "input" }),
    annotations: { readOnlyHint: false },
  },
  {
    name: "pause_campaign",
    description: "Pause an active campaign by ID. Reuse the same idempotency key and campaign ID for a retry.",
    inputSchema: z.toJSONSchema(pauseCampaignArgs),
    annotations: { readOnlyHint: false },
  },
  {
    name: "create_contact",
    description: "Save one contact in the workspace. An existing email returns a conflict. Reuse the same idempotency key and contact for a retry.",
    inputSchema: z.toJSONSchema(createContactArgs, { io: "input" }),
    annotations: { readOnlyHint: false },
  },
  {
    name: "suppress_recipient",
    description: "Add an email address to the workspace suppression list. Reuse the same idempotency key and recipient for a retry.",
    inputSchema: z.toJSONSchema(suppressRecipientArgs, { io: "input" }),
    annotations: { readOnlyHint: false },
  },
  {
    name: "create_label",
    description: "Create a contact label in the workspace.",
    inputSchema: z.toJSONSchema(createLabelArgs, { io: "input" }),
    annotations: { readOnlyHint: false },
  },
  {
    name: "assign_contact_label",
    description: "Assign an existing workspace label to a contact. An existing assignment is accepted.",
    inputSchema: z.toJSONSchema(assignLabelArgs),
    annotations: { readOnlyHint: false, idempotentHint: true },
  },
  {
    name: "update_contact",
    description: "Update allowed fields on an existing workspace contact.",
    inputSchema: z.toJSONSchema(updateContactArgs, { io: "input" }),
    annotations: { readOnlyHint: false },
  },
  {
    name: "remove_contact_label",
    description: "Remove a workspace label from a contact without deleting either record.",
    inputSchema: z.toJSONSchema(assignLabelArgs),
    annotations: { readOnlyHint: false, idempotentHint: true },
  },
  {
    name: "inspect_campaign_launch",
    description: "Check readiness and audience_state. If dispatch_status is held, wait for the operator to lift the hold. If unavailable, retry inspection. Use sender_handoff to review assignments, then inspect again. Use audience_handoff to review blocked contacts in the selected workspace, then repeat this check. Only launch_handoff directs a person to approve launch. This tool cannot launch or change permissions.",
    inputSchema: z.toJSONSchema(idArgs),
    annotations: { readOnlyHint: true },
  },
  {
    name: "preview_campaign_email",
    description: "Preview the saved email step with a synthetic contact or a specific workspace contact. Returns plain text and any required merge fields that are missing, without sending. Previewing a real contact also requires contacts:read.",
    inputSchema: z.toJSONSchema(previewEmailArgs),
    annotations: { readOnlyHint: true },
  },
  {
    name: "list_campaign_steps",
    description: "Read a campaign sequence in position order, including email copy, waits, and branch targets. Continue with next_after_position when present.",
    inputSchema: z.toJSONSchema(listStepArgs),
    annotations: { readOnlyHint: true },
  },
  {
    name: "enroll_campaign_contacts",
    description: "Enroll up to 1000 workspace contact IDs into a draft or paused campaign. Returns the new enrollment count and skips contacts that are ineligible or already enrolled.",
    inputSchema: z.toJSONSchema(enrollContactsArgs, { io: "input" }),
    annotations: { readOnlyHint: false },
  },
  {
    name: "list_campaign_sends_needing_review",
    description: "List campaign attempts whose delivery needs verification. Returns workspace record identifiers and the Message-ID when available.",
    inputSchema: z.toJSONSchema(enrollmentArgs),
    annotations: { readOnlyHint: true },
  },
  {
    name: "resolve_campaign_send",
    description: "Record an uncertain send outcome in a paused campaign using positive provider evidence confirmed by a workspace owner or administrator. Obtain their explicit confirmation before calling. A missing provider record alone does not establish non-delivery. Resolving a send leaves the campaign paused.",
    inputSchema: z.toJSONSchema(sendResolutionArgs, { io: "input" }),
    annotations: { readOnlyHint: false, destructiveHint: true },
  },
  {
    name: "list_campaign_enrollments",
    description: "List contacts enrolled in a workspace campaign with their stored status and send timing.",
    inputSchema: z.toJSONSchema(enrollmentArgs),
    annotations: { readOnlyHint: true },
  },
  {
    name: "replace_campaign_senders",
    description: "Replace all assigned senders for a draft or paused campaign with the supplied workspace mailbox IDs. An empty list clears assignments.",
    inputSchema: z.toJSONSchema(replaceSendersArgs, { io: "input" }),
    annotations: { readOnlyHint: false, destructiveHint: true },
  },
  {
    name: "list_campaign_senders",
    description: "List mailbox IDs assigned to a campaign and their stored status. Continue with next_after_mailbox_id when present.",
    inputSchema: z.toJSONSchema(senderArgs),
    annotations: { readOnlyHint: true },
  },
  {
    name: "append_campaign_step",
    description: "Append an email or wait step to a campaign that is not active.",
    inputSchema: z.toJSONSchema(appendStepArgs, { io: "input" }),
    annotations: { readOnlyHint: false },
  },
] as const;

function rpcError(id: string | number | null, code: number, message: string, status = 200) {
  return ok({ jsonrpc: "2.0", id, error: { code, message } }, status);
}

const handle = api(null, async ({ body, db, orgId, keyId, scopes, runWrite, requestId }) => {
  const parsed = envelope.safeParse(body);
  if (!parsed.success) return rpcError(null, -32600, "Invalid Request", 400);
  const { id, method, params } = parsed.data;
  if (id === undefined) {
    return method.startsWith("notifications/")
      ? { status: 202 }
      : rpcError(null, -32600, "Invalid Request", 400);
  }
  const reply = (result: unknown) => ok({ jsonrpc: "2.0", id, result });

  switch (method) {
    case "initialize": {
      const requested = params?.protocolVersion;
      if (typeof requested !== "string") return rpcError(id, -32602, "Invalid params");
      return reply({
        protocolVersion: versions.includes(requested) ? requested : versions[0],
        capabilities: { tools: {} },
        serverInfo: { name: "demail", version: "0.1.0" },
        instructions: "Use tools/list to see operations allowed by your workspace key. Check mailbox_readiness before setup and inspect_campaign_launch before asking a member to launch. For retries, reuse the same idempotency key and arguments.",
      });
    }
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools: tools.filter((item) => hasScope(scopes, toolScopes[item.name])) });
    case "tools/call": {
      const request = call.safeParse(params);
      if (!request.success) return rpcError(id, -32602, "Unknown tool or invalid arguments");
      const toolRequest = request.data;
      if (!hasScope(scopes, toolScopes[toolRequest.name])) return rpcError(id, -32000, "Tool permission denied");
      try {
        let result;
        if (toolRequest.name === "lead_provider_readiness") {
          result = await readLeadProviderReadiness(db);
        } else if (toolRequest.name === "plan_campaign_sequence") {
          result = await inspectSequencePlan(db, toolRequest.arguments);
        } else if (toolRequest.name === "plan_mailboxes") {
          result = await planMailboxes(orgId, toolRequest.arguments, pattern => db.select("mailboxes", "id").ilike("email", pattern).limit(1));
        } else if (toolRequest.name === "mailbox_readiness") {
          result = await readMailboxReadiness(db, orgId);
        } else if (toolRequest.name === "inspect_campaign_launch") {
          result = await inspectCampaignLaunch(db, toolRequest.arguments.id, orgId);
        } else if (toolRequest.name === "list_campaign_steps") {
          const { id, limit = 10, after_position } = toolRequest.arguments;
          result = await listCampaignSteps(db, id, limit, after_position);
        } else if (toolRequest.name === "preview_campaign_email") {
          const { id: campaignId, step_id, contact_id } = toolRequest.arguments;
          if (contact_id && !hasScope(scopes, "contacts:read")) return rpcError(id, -32000, "Tool permission denied");
          result = await previewCampaignEmail(db, campaignId, step_id, contact_id);
        } else if (toolRequest.name === "enroll_campaign_contacts") {
          const { id, idempotency_key, contact_ids } = toolRequest.arguments;
          const contactIds = [...new Set(contact_ids.map((contactId) => contactId.toLowerCase()))].sort();
          const write = await runWrite("campaigns:write", idempotency_key, toolRequest.name, { id, contactIds },
            async () => ok(await enrollCampaignDraft(db, id, contactIds)));
          result = write.body;
        } else if (toolRequest.name === "list_campaign_sends_needing_review") {
          const { id, limit = DEFAULT_LIMIT, cursor } = toolRequest.arguments;
          result = await listCampaignSendsNeedingReview(db, id, limit, cursor);
        } else if (toolRequest.name === "resolve_campaign_send") {
          const { id, message_id, idempotency_key, evidence } = toolRequest.arguments;
          const write = await runWrite("campaigns:write", idempotency_key, toolRequest.name, { id, message_id, evidence },
            async () => ok(await resolveCampaignSend(db, keyId, id, message_id, evidence)));
          result = write.body;
        } else if (toolRequest.name === "list_campaign_enrollments") {
          const { id, limit = DEFAULT_LIMIT, cursor } = toolRequest.arguments;
          result = await listCampaignEnrollments(db, id, limit, cursor);
        } else if (toolRequest.name === "replace_campaign_senders") {
          const { id, idempotency_key, mailbox_ids } = toolRequest.arguments;
          const mailboxIds = [...new Set(mailbox_ids.map((mailboxId) => mailboxId.toLowerCase()))].sort();
          const write = await runWrite("campaigns:write", idempotency_key, toolRequest.name, { id, mailboxIds },
            async () => ok(await replaceCampaignSenders(db, id, mailboxIds)));
          result = write.body;
        } else if (toolRequest.name === "list_campaign_senders") {
          const { id, limit = DEFAULT_LIMIT, after_mailbox_id } = toolRequest.arguments;
          result = await listCampaignSenders(db, id, limit, after_mailbox_id);
        } else if (toolRequest.name === "append_campaign_step") {
          const { id, idempotency_key, type, step } = toolRequest.arguments;
          const write = await runWrite("campaigns:write", idempotency_key, toolRequest.name, { id, type, step },
            async () => ok(await appendCampaignStep(db, id, type, step), 201));
          result = write.body;
        } else if (toolRequest.name === "get_campaign_outcomes") {
          const { id, from, until } = toolRequest.arguments;
          result = await getCampaignOutcomes(db, id, from, until);
        } else if (toolRequest.name === "list_campaign_reply_threads") {
          const { id, limit = DEFAULT_LIMIT, cursor, ...filters } = toolRequest.arguments;
          result = await listCampaignReplyThreads(db, id, limit, cursor, filters);
        } else if (toolRequest.name === "get_campaign") {
          result = await getCampaign(db, toolRequest.arguments.id);
        } else if (toolRequest.name === "create_campaign_draft") {
          const { idempotency_key, campaign } = toolRequest.arguments;
          const write = await runWrite("campaigns:write", idempotency_key, toolRequest.name, campaign,
            async () => ok(await createCampaignDraft(db, campaign), 201));
          result = write.body;
        } else if (toolRequest.name === "update_campaign_settings") {
          const { id, idempotency_key, settings } = toolRequest.arguments;
          const write = await runWrite("campaigns:write", idempotency_key, toolRequest.name, { id, settings },
            async () => ok(await updateCampaignSettings(db, id, settings)));
          result = write.body;
        } else if (toolRequest.name === "pause_campaign") {
          const { id, idempotency_key } = toolRequest.arguments;
          const write = await runWrite("campaigns:write", idempotency_key, toolRequest.name, { id },
            () => transition(db, id, "active", "paused"));
          result = write.body;
        } else if (toolRequest.name === "get_contact_import") {
          result = await getContactImport(db, toolRequest.arguments.id);
        } else if (toolRequest.name === "get_contact") {
          result = await getContact(db, toolRequest.arguments.id);
        } else if (toolRequest.name === "preview_filtered_label") {
          result = await filteredLabel(db, toolRequest.arguments);
        } else if (toolRequest.name === "apply_filtered_label") {
          const { idempotency_key, preview_id, ...input } = toolRequest.arguments;
          const write = await runWrite("contacts:write", idempotency_key, toolRequest.name, { ...input, preview_id },
            async () => ok(await filteredLabel(db, input, preview_id)));
          result = write.body;
        } else if (toolRequest.name === "preview_contacts_csv") {
          result = reviewContactCsv(orgId, toolRequest.arguments).preview;
        } else if (toolRequest.name === "import_contacts_csv") {
          const { idempotency_key, preview_id, ...input } = toolRequest.arguments;
          const prepared = checkedContactCsv(orgId, input, preview_id);
          const write = await runWrite("contacts:write", idempotency_key, toolRequest.name, input,
            async () => ok({ data: await importContactCsv(db, prepared, input.origin) }));
          result = write.body;
        } else if (toolRequest.name === "create_contact") {
          const { idempotency_key, contact } = toolRequest.arguments;
          const write = await runWrite("contacts:write", idempotency_key, toolRequest.name, contact,
            async () => ok(await createContact(db, contact), 201));
          result = write.body;
        } else if (toolRequest.name === "suppress_recipient") {
          const { idempotency_key, recipient } = toolRequest.arguments;
          const write = await runWrite("suppression:write", idempotency_key, toolRequest.name, recipient,
            async () => ok(await suppressRecipient(db, recipient), 201));
          result = write.body;
        } else if (toolRequest.name === "create_label") {
          const { idempotency_key, label } = toolRequest.arguments;
          const write = await runWrite("labels:write", idempotency_key, toolRequest.name, label,
            async () => ok(await createLabel(db, label), 201));
          result = write.body;
        } else if (toolRequest.name === "update_contact") {
          const { id, idempotency_key, contact } = toolRequest.arguments;
          const write = await runWrite("contacts:write", idempotency_key, toolRequest.name, { id, contact },
            async () => ok(await updateContact(db, id, contact)));
          result = write.body;
        } else if (toolRequest.name === "assign_contact_label" || toolRequest.name === "remove_contact_label") {
          const { idempotency_key, contact_id, label_id } = toolRequest.arguments;
          const assignment = { contact_id, label_id };
          const write = await runWrite("contacts:write", idempotency_key, toolRequest.name, assignment, async () => {
            await changeContactLabel(db, contact_id, label_id, toolRequest.name === "assign_contact_label");
            return ok(assignment);
          });
          result = write.body;
        } else if (toolRequest.name === "export_contacts_csv") {
          const args = toolRequest.arguments;
          result = await exportContactsCsv(db, args?.limit ?? DEFAULT_LIMIT, args?.cursor);
        } else if (toolRequest.name === "list_campaigns") {
          const args = toolRequest.arguments;
          result = await listCampaigns(db, orgId, args?.limit ?? DEFAULT_LIMIT, args?.cursor, args);
        } else if (toolRequest.name === "list_contacts") {
          const args = toolRequest.arguments;
          result = await listContacts(db, args?.limit ?? DEFAULT_LIMIT, args?.cursor, args?.email);
        } else {
          const list = {
            list_mailboxes: listMailboxes,
            list_suppression: listSuppression,
            list_labels: listLabels,
          }[toolRequest.name];
          result = await list(db, toolRequest.arguments?.limit ?? DEFAULT_LIMIT, toolRequest.arguments?.cursor);
        }
        return reply({ content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result });
      } catch (error) {
        if (error instanceof ApiError) {
          return reply({ content: [{ type: "text", text: error.message }], isError: true });
        }
        console.error("MCP tool failed", { requestId, tool: toolRequest.name, error: error instanceof Error ? error.name : "unknown" });
        return rpcError(id, -32603, "Internal error");
      }
    }
    default:
      return rpcError(id, -32601, "Method not found");
  }
}, { rpcPost: true });

function transportError(request: Request) {
  const origin = request.headers.get("origin");
  if (origin !== null && origin !== new URL(request.url).origin) return new Response(null, { status: 403 });
  const version = request.headers.get("mcp-protocol-version");
  if (version !== null && !versions.includes(version)) return new Response(null, { status: 400 });
}

export async function POST(request: Request, route: Parameters<typeof handle>[1]) {
  const refused = transportError(request);
  if (refused) return refused;
  const type = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (type !== "application/json") return new Response(null, { status: 415 });
  return handle(request, route);
}

export function GET(request: Request) {
  return transportError(request) ?? new Response(null, { status: 405, headers: { Allow: "POST" } });
}
