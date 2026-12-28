import { campaignDispatch, dispatchProblems } from "@/lib/send/dispatch";
import { audienceSummary } from "@/lib/campaign-audience";
import { CAMPAIGN_ASSIGNMENT_FIELDS, campaignSenderHandoff, campaignSenderIssues, assignmentProblem, SENDER_PROVIDER_FIELDS } from "@/lib/send/provider-policy";
import { CAMPAIGN_SEND_REVIEW_DELAY_MS, UNKNOWN_CAMPAIGN_SEND } from "@/lib/send/recovery";
import { ApiError } from "./errors";
import { parseStepFields } from "@/lib/campaign-step-fields";
import { SAMPLE_CONTACT, contactData, renderEmailPreview } from "@/lib/merge";
import { readCampaignPersonalization, readCampaignStructure } from "./campaign-readiness";
import { dbFail, notFound, parseBody } from "./handler";
import { afterCursorFilter, decodeCursor, encodeCursor, isUuid, olderThreadFilter, pageOf } from "./pagination";
import { campaignMetadataWriteFail } from "./campaign-state";
import { type ReplyFilters, type CampaignListFilters, CAMPAIGN_COLUMNS, CAMPAIGN_METADATA_COLUMNS, campaignCreate, campaignSendResolution, campaignUpdate } from "./schemas";
import type { ScopedDb } from "./scope";

export async function getCampaignOutcomes(db: ScopedDb, id: string, from: string, until: string) {
  const { data, error } = await db.campaignOutcomes(id, from, until);
  if (error?.code === "PT400") throw new ApiError(400, "invalid_request", "Choose a UTC reporting window of 1 to 366 days.");
  if (error) dbFail(error);
  if (!data?.[0]) return notFound("Campaign");
  return { data: data[0], window: { from_inclusive: from, until_exclusive: until, timezone: "UTC" } };
}

export async function listCampaigns(db: ScopedDb, orgId: string, limit: number, cursor?: string, filters: CampaignListFilters = {}) {
  let query = db.select("campaigns", CAMPAIGN_COLUMNS).order("created_at").order("id").limit(limit + 1);
  if (filters.status) query = query.eq("status", filters.status);
  // PostgreSQL's ***= prefix treats the entire remainder as literal text, including * and %.
  if (filters.query) query = query.regexIMatch("name", "***=" + filters.query);
  if (cursor) query = query.or(afterCursorFilter(decodeCursor(cursor)));
  const { data, error } = await query;
  if (error) dbFail(error);
  const page = pageOf((data ?? []) as unknown as { created_at: string; id: string; status: string }[], limit);
  const issues = await campaignSenderIssues(page.data.filter(c => c.status !== "completed").map(c => c.id),
    batch => db.select("campaign_mailboxes", CAMPAIGN_ASSIGNMENT_FIELDS, { count: "exact" })
      .in("campaign_id", batch).eq("mailboxes.status", "active"));
  const campaigns = page.data.map(c => {
    const issue = issues.get(c.id);
    return { ...c, sender_issue: issue ?? null, sender_handoff: campaignSenderHandoff(orgId, c, issue) };
  });
  return { ...page, data: campaigns };
}

export async function listCampaignReplyThreads(db: ScopedDb, id: string, limit: number, cursor?: string, filters: ReplyFilters = {}) {
  await getCampaign(db, id);
  let query = db.select("threads", "id, mailbox_id, last_message_at, status, intent, is_unread")
    .eq("campaign_id", id).order("last_message_at", { ascending: false }).order("id", { ascending: false }).limit(limit + 1);
  if (filters.status) query = query.eq("status", filters.status);
  if (filters.unread_only) query = query.eq("is_unread", true);
  if (filters.intent === "unclassified") query = query.is("intent", null);
  else if (filters.intent) query = query.eq("intent", filters.intent);
  if (cursor) query = query.or(olderThreadFilter(decodeCursor(cursor)));
  const { data, error } = await query;
  if (error) dbFail(error);
  const rows = (data ?? []) as unknown as { id: string; last_message_at: string }[];
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  const nextCursor = rows.length > limit && last ? encodeCursor({ t: last.last_message_at, id: last.id }) : null;
  return { data: page, pagination: { limit, has_more: nextCursor !== null, next_cursor: nextCursor } };
}

export async function getCampaign(db: ScopedDb, id: string) {
  if (!isUuid(id)) return notFound("Campaign");
  const { data, error } = await db.select("campaigns", CAMPAIGN_METADATA_COLUMNS).eq("id", id).maybeSingle();
  if (error) dbFail(error);
  if (!data) return notFound("Campaign");
  return { data };
}

export async function createCampaignDraft(db: ScopedDb, input: unknown) {
  const metadata = parseBody(campaignCreate, input);
  const { data, error } = await db.insert("campaigns", metadata).select(CAMPAIGN_METADATA_COLUMNS).single();
  if (error) campaignMetadataWriteFail(error);
  return { data };
}

export async function previewCampaignEmail(db: ScopedDb, campaignId: string, stepId: string, contactId?: string) {
  const { data: step, error } = await db.select("campaign_steps", "id, subject, body_plain, body_html")
    .eq("campaign_id", campaignId).eq("id", stepId).eq("type", "email").maybeSingle();
  if (error) dbFail(error);
  if (!step) return notFound("Email step");
  let merge = SAMPLE_CONTACT;
  if (contactId) {
    const { data: contact, error: contactError } = await db.select("contacts", "email, first_name, last_name, company, phone, custom_fields")
      .eq("id", contactId).maybeSingle();
    if (contactError) dbFail(contactError);
    if (!contact) return notFound("Contact");
    merge = contactData(contact as unknown as Parameters<typeof contactData>[0]);
  }
  const { subject, body_plain, body_html } = step as unknown as { subject: string | null; body_plain: string | null; body_html: string | null };
  return {
    data: {
      campaign_id: campaignId, step_id: stepId, contact_id: contactId ?? null,
      ...renderEmailPreview(subject ?? "", body_plain ?? "", merge, body_html),
    },
  };
}

export async function updateCampaignSettings(db: ScopedDb, id: string, input: unknown) {
  if (!isUuid(id)) return notFound("Campaign");
  const metadata = parseBody(campaignUpdate, input);
  const { data, error } = await db.update("campaigns", metadata).eq("id", id).select(CAMPAIGN_METADATA_COLUMNS).maybeSingle();
  if (error) campaignMetadataWriteFail(error);
  if (!data) return notFound("Campaign");
  return { data };
}

export async function inspectCampaignLaunch(db: ScopedDb, id: string, orgId: string) {
  const { data: campaign } = await getCampaign(db, id);
  const { status: campaignStatus } = campaign as unknown as { status: string };
  const [dispatch, structure, audienceRead, personalization] = await Promise.all([
    campaignDispatch(),
    readCampaignStructure(db, id),
    db.campaignAudienceReadiness(id),
    readCampaignPersonalization(db, id),
  ]);
  if (audienceRead.error) dbFail(audienceRead.error);
  const audience = audienceSummary(audienceRead.data);
  if (!structure || !audience || personalization === null) {
    // Partial results never authorize a handoff.
    return {
      workspace_id: orgId, campaign_id: id, campaign_status: campaignStatus, status: "incomplete", dispatch_status: dispatch,
      problems: ["The full campaign configuration could not be inspected."], launch_handoff: null,
    };
  }
  const { problems } = structure;
  if (dispatch !== "open") problems.unshift(dispatchProblems[dispatch]);
  if (campaignStatus === "completed") problems.push("Completed campaigns cannot be relaunched.");
  if (personalization.blanks.length) problems.push("Fill in the blanks in every active email before sending.");
  const { eligible } = audience;
  if (audience.enrolled === 0) problems.push("Enroll at least one contact before sending.");
  else if (audience.active === 0) problems.push("No enrolled contact is active.");
  else if (eligible === 0) problems.push("No active enrollment has an eligible recipient.");
  return {
    workspace_id: orgId,
    campaign_id: id,
    campaign_status: campaignStatus,
    status: dispatch === "unavailable" ? "incomplete" : problems.length ? "blocked" : "checks_passed",
    dispatch_status: dispatch,
    problems,
    sender_issue: structure.sender_issue,
    sender_handoff: campaignSenderHandoff(orgId, { id, status: campaignStatus }, structure.sender_issue ?? undefined),
    assigned_senders: structure.assigned_senders,
    active_assigned_senders: structure.active_assigned_senders,
    enrolled_contacts: audience.enrolled,
    active_enrollments: audience.active,
    blocked_active_enrollments: audience.blocked,
    audience_state: audience.state,
    audience_handoff: audience.blocked ? {
      action: "review_blocked_contacts",
      path: `/app/campaigns/${id}/review#blocked-contacts`,
      select_workspace_id: orgId,
      retry_tool: "inspect_campaign_launch",
    } : null,
    eligible_active_enrollments: eligible,
    personalization_warnings: personalization.warnings,
    unfinished_copy: personalization.blanks,
    figures_to_verify: personalization.claims,
    launch_handoff: problems.length || !["draft", "paused"].includes(campaignStatus) ? null : {
      action: "review_and_approve_in_dashboard",
      path: `/app/campaigns/${id}/review`,
      select_workspace_id: orgId,
    },
  };
}

export async function listCampaignSteps(db: ScopedDb, id: string, limit: number, afterPosition?: number) {
  await getCampaign(db, id);
  let query = db.select("campaign_steps",
    "id, position, type, name, subject, body_plain, wait_seconds, branch_condition, yes_action, yes_step_id, no_action, no_step_id")
    .eq("campaign_id", id).order("position").limit(limit + 1);
  if (afterPosition !== undefined) query = query.gt("position", afterPosition);
  const { data, error } = await query;
  if (error) dbFail(error);
  const rows = (data ?? []) as unknown as { position: number }[];
  const more = rows.length > limit;
  const page = rows.slice(0, limit);
  return { data: page, next_after_position: more ? page[page.length - 1].position : null };
}

export async function listCampaignEnrollments(db: ScopedDb, id: string, limit: number, cursor?: string) {
  await getCampaign(db, id);
  let query = db.select("campaign_contacts", "id, contact_id, status, current_step, next_send_at, last_sent_at, created_at")
    .eq("campaign_id", id).order("created_at").order("id").limit(limit + 1);
  if (cursor) query = query.or(afterCursorFilter(decodeCursor(cursor)));
  const { data, error } = await query;
  if (error) dbFail(error);
  return pageOf((data ?? []) as unknown as { created_at: string; id: string }[], limit);
}

export async function listCampaignSendsNeedingReview(db: ScopedDb, id: string, limit: number, cursor?: string) {
  await getCampaign(db, id);
  const reviewBefore = new Date(Date.now() - CAMPAIGN_SEND_REVIEW_DELAY_MS).toISOString();
  let query = db.select("messages", "id, contact_id, step_id, mailbox_id, rfc_message_id, created_at")
    .eq("campaign_id", id)
    .or('and(status.eq.queued,created_at.lte.' + reviewBefore + '),and(status.eq.failed,error.eq."' + UNKNOWN_CAMPAIGN_SEND + '")')
    .order("created_at").order("id").limit(limit + 1);
  if (cursor) query = query.or(afterCursorFilter(decodeCursor(cursor)));
  const { data, error } = await query;
  if (error) dbFail(error);
  return pageOf((data ?? []) as unknown as { created_at: string; id: string }[], limit);
}

export async function resolveCampaignSend(db: ScopedDb, keyId: string, id: string, messageId: string, input: unknown) {
  if (!isUuid(id) || !isUuid(messageId)) throw new ApiError(404, "not_found", "Campaign or send attempt not found.");
  const evidence = parseBody(campaignSendResolution, input);
  const { error } = await db.resolveCampaignSend(keyId, id, messageId, evidence);
  if (error?.code === "PT400") throw new ApiError(400, "invalid_request", "Valid provider evidence is required.");
  if (error?.code === "PT403") throw new ApiError(403, "forbidden", "A current workspace owner or administrator must resolve this send.");
  if (error?.code === "PT404") throw new ApiError(404, "not_found", "Campaign or send attempt not found.");
  if (error?.code === "PT409") throw new ApiError(409, "conflict", "Pause the campaign and verify that the attempt and evidence are eligible for resolution.");
  if (error) dbFail(error);
  return { data: { message_id: messageId, outcome: evidence.outcome } };
}

export async function listCampaignSenders(db: ScopedDb, id: string, limit: number, afterMailboxId?: string) {
  await getCampaign(db, id);
  let query = db.select("campaign_mailboxes", "mailbox_id, mailboxes!inner(status)")
    .eq("campaign_id", id).order("mailbox_id").limit(limit + 1);
  if (afterMailboxId) query = query.gt("mailbox_id", afterMailboxId);
  const { data, error } = await query;
  if (error) dbFail(error);
  const rows = (data ?? []) as unknown as { mailbox_id: string; mailboxes: { status: string } }[];
  const page = rows.slice(0, limit);
  return {
    data: page.map(({ mailbox_id, mailboxes }) => ({ mailbox_id, status: mailboxes.status })),
    next_after_mailbox_id: rows.length > limit ? page[page.length - 1].mailbox_id : null,
  };
}

export async function appendCampaignStep(db: ScopedDb, id: string, type: "email" | "wait", input: unknown) {
  const fields = parseStepFields(type, input);
  if (!fields) throw new ApiError(400, "invalid_request", "Provide a subject and body for email, or an amount and unit for a wait.");
  const { data, error } = await db.appendCampaignStep({
    p_campaign: id, p_type: type, p_name: fields.name, p_subject: fields.subject,
    p_body_plain: fields.body_plain, p_wait_seconds: fields.wait_seconds,
  });
  if (error?.code === "PT404") return notFound("Campaign");
  if (error?.code === "PT409") throw new ApiError(409, "conflict", "Pause the campaign before changing steps.");
  if (error) dbFail(error);
  return { data };
}

export async function enrollCampaignDraft(db: ScopedDb, id: string, contactIds: string[]) {
  const { data, error } = await db.enrollCampaignDraft(id, contactIds);
  if (error?.code === "PT404") return notFound("Campaign");
  if (error?.code === "PT409") throw new ApiError(409, "conflict", "Only draft or paused campaigns can enroll contacts.");
  if (error) dbFail(error);
  return { data: { enrolled: data as number, requested: contactIds.length } };
}

export async function replaceCampaignSenders(db: ScopedDb, id: string, mailboxIds: string[]) {
  const problem = await assignmentProblem(mailboxIds, (batch) => db.select("mailboxes", SENDER_PROVIDER_FIELDS).in("id", batch));
  if (problem) throw new ApiError(409, "conflict", problem);
  const { data, error } = await db.replaceCampaignSenders(id, mailboxIds);
  if (error?.code === "PT404") throw new ApiError(404, "not_found", "Campaign or mailbox not found.");
  if (error?.code === "PT409") throw new ApiError(409, "conflict", "Only draft or paused campaigns can change senders through MCP.");
  if (error) dbFail(error);
  return { data: { assigned: data as number } };
}
