import { campaignBrief } from "@/lib/campaign-brief";
import { planInput } from "@/lib/mail/plan";
import { z } from "zod";
import { MAX_LIMIT } from "./pagination";
import { SCOPES } from "./keys";
import { replyFilters, campaignListFilters, campaignCreate, campaignSendResolution, campaignUpdate, contactCreate, contactUpdate, labelCreate, suppressionCreate } from "./schemas";

// Request bodies come straight from the zod schemas the routes validate with, so the document cannot drift from the code.
const body = (schema: z.ZodType) => {
  const { $schema: _s, ...json } = z.toJSONSchema(schema, { io: "input", target: "draft-2020-12" }) as Record<string, unknown>;
  void _s;
  return { required: true, content: { "application/json": { schema: json } } };
};

const errorRef = { $ref: "#/components/schemas/Error" };
const errors = (...codes: string[]) => Object.fromEntries(codes.map((c) => [c, { description: "Error", content: { "application/json": { schema: errorRef } } }]));
const listParams = [
  { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: MAX_LIMIT, default: 50 } },
  { name: "cursor", in: "query", schema: { type: "string" }, description: "next_cursor of the previous page, unchanged." },
];
const idParam = { name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } };
const labelIdParam = { ...idParam, name: "labelId" };
const idem = { name: "Idempotency-Key", in: "header", required: false, schema: { type: "string", maxLength: 128 }, description: "Retrying with the same key and body replays the first answer." };
const list = (summary: string, scope: string, extra: object[] = []) => ({
  summary,
  "x-scope": scope,
  parameters: [...listParams, ...extra],
  responses: { "200": { description: "A page of results in data, with pagination." }, ...errors("400", "401", "403", "429") },
});

export function openApiDocument(serverUrl: string) {
  return {
    openapi: "3.1.0",
    info: { title: "Demail API", version: "1.0.0", description: "Authenticate with Authorization: Bearer <key>. Keys are created by a workspace owner or admin under Settings, API." },
    servers: [{ url: serverUrl }],
    security: [{ bearer: [] }],
    paths: {
      "/api/v1/contacts": {
        get: list("List contacts", "contacts:read", [{ name: "email", in: "query", schema: { type: "string" } }]),
        post: { summary: "Create a contact", "x-scope": "contacts:write", parameters: [idem], requestBody: body(contactCreate), responses: { "201": { description: "Created" }, ...errors("400", "401", "403", "409", "422", "429") } },
      },
      "/api/v1/contact-imports/{id}": {
        get: { summary: "Inspect a dashboard contact import", "x-scope": "contacts:read", parameters: [idParam],
          responses: { "200": { description: "Committed batch progress and cumulative counts. Incomplete imports require the original uploader to continue in the dashboard. Verification runs separately." }, ...errors("401", "403", "404", "429") } },
      },
      "/api/v1/contacts/{id}": {
        get: { summary: "Get a contact", "x-scope": "contacts:read", parameters: [idParam], responses: { "200": { description: "The contact" }, ...errors("401", "403", "404", "429") } },
        patch: { summary: "Update a contact", "x-scope": "contacts:write", parameters: [idParam, idem], requestBody: body(contactUpdate), responses: { "200": { description: "The contact" }, ...errors("400", "401", "403", "404", "409", "422", "429") } },
        delete: { summary: "Delete a contact", "x-scope": "contacts:write", parameters: [idParam], responses: { "204": { description: "Deleted" }, ...errors("401", "403", "404", "429") } },
      },
      "/api/v1/contacts/{id}/labels/{labelId}": {
        post: { summary: "Assign an existing label to a contact", "x-scope": "contacts:write", parameters: [idParam, labelIdParam, idem], responses: { "204": { description: "Label assigned or already attached" }, ...errors("400", "401", "403", "404", "422", "429") } },
        delete: { summary: "Remove a label from a contact", "x-scope": "contacts:write", parameters: [idParam, labelIdParam], responses: { "204": { description: "Label removed or already absent" }, ...errors("401", "403", "404", "429") } },
      },
      "/api/v1/labels": {
        get: list("List labels", "labels:read"),
        post: { summary: "Create a label", "x-scope": "labels:write", parameters: [idem], requestBody: body(labelCreate), responses: { "201": { description: "Created" }, ...errors("400", "401", "403", "409", "422", "429") } },
      },
      "/api/v1/campaigns": {
        get: list("List campaigns with sender_issue for unfinished campaigns (no_active_sender, replace_provider, health_paused, check_settings or null). sender_handoff gives a read-only action, dashboard path, workspace ID and retry tool when an issue exists. This is not launch approval.", "campaigns:read", [
          { name: "status", in: "query", schema: { type: "string", enum: campaignListFilters.status.unwrap().options } },
          { name: "query", in: "query", description: "Literal case-insensitive name search. Keep filters unchanged between pages.", schema: { type: "string", maxLength: 100 } },
        ]),
        post: { summary: "Create a draft campaign", "x-scope": "campaigns:write", parameters: [idem], requestBody: body(campaignCreate), responses: { "201": { description: "The draft campaign" }, ...errors("400", "401", "403", "409", "422", "429") } },
      },
      "/api/v1/campaigns/plan": {
        post: {
          summary: "Preview an English or Hungarian starter sequence without saving a campaign",
          "x-scope": "campaigns:read", requestBody: body(campaignBrief),
          description: "Begin with locale and goal. Repeat with answers using the exact returned fields. Verify claims and previous interest. With campaign_id, compare saved draft steps and return only the next proposed append. Check again after each authorized write. No AI or delivery requests. Idempotency keys are ignored.",
          responses: {
            "200": { description: "Missing fields, sample previews, copy checks and ordered email and wait steps for MCP append_campaign_step once complete. Human launch approval remains required." },
            ...errors("400", "401", "403", "429", "500"),
          },
        },
      },
      "/api/v1/campaigns/{id}": {
        get: { summary: "Get a campaign", "x-scope": "campaigns:read", parameters: [idParam], responses: { "200": { description: "The campaign" }, ...errors("401", "403", "404", "429") } },
        patch: { summary: "Update campaign settings", "x-scope": "campaigns:write", parameters: [idParam, idem], requestBody: body(campaignUpdate), responses: { "200": { description: "The updated campaign" }, ...errors("400", "401", "403", "404", "409", "422", "429") } },
      },
      "/api/v1/campaigns/{id}/readiness": {
        get: {
          summary: "Inspect campaign readiness before human approval",
          "x-scope": "campaigns:read", parameters: [idParam],
          responses: {
            "200": { description: "Status (blocked, incomplete or checks_passed), dispatch_status (open, held or unavailable), problems, sender_issue, sender_handoff, audience and sender counts, audience_state (no_active_contacts, all_blocked, partially_blocked or clear), audience_handoff for blocked contacts, copy warnings and optional dashboard launch_handoff. No sends or approvals." },
            ...errors("401", "403", "404", "429", "500"),
          },
        },
      },
      "/api/v1/campaigns/{id}/reply-threads": {
        get: {
          ...list("List campaign reply threads", "campaigns:read", [
            idParam,
            { name: "status", in: "query", schema: { type: "string", enum: replyFilters.status.unwrap().options } },
            { name: "intent", in: "query", schema: { type: "string", enum: replyFilters.intent.unwrap().options } },
            { name: "unread_only", in: "query", schema: { type: "boolean", default: false } },
          ]),
          description: "Returns open and archived thread IDs, mailbox IDs, status, reply intent, unread state, and last message timestamp. Keep filters and the next cursor unchanged to continue.",
          responses: {
            "200": { description: "A page of reply-thread metadata in data, with pagination. Includes no message bodies, subjects, or snippets." },
            ...errors("400", "401", "403", "404", "429"),
          },
        },
      },
      "/api/v1/campaigns/{id}/pause": { post: { summary: "Pause an active campaign", "x-scope": "campaigns:write", parameters: [idParam, idem], responses: { "200": { description: "The campaign" }, ...errors("401", "403", "404", "409", "429") } } },
      "/api/v1/campaigns/{id}/send-review/{messageId}": {
        post: {
          summary: "Record an operator-confirmed outcome for a paused campaign send",
          "x-scope": "campaigns:write",
          parameters: [idParam, { ...idParam, name: "messageId" }, idem],
          requestBody: body(campaignSendResolution),
          responses: { "200": { description: "Recorded outcome" }, ...errors("400", "401", "403", "404", "409", "429") },
        },
      },
      "/api/v1/campaigns/{id}/resume": { post: { summary: "Resume a paused campaign", "x-scope": "campaigns:write", parameters: [idParam, idem], responses: { "200": { description: "The campaign" }, ...errors("401", "403", "404", "409", "429") } } },
      "/api/v1/suppression": {
        get: list("List suppressed addresses", "suppression:read"),
        post: { summary: "Suppress an address", "x-scope": "suppression:write", parameters: [idem], requestBody: body(suppressionCreate), responses: { "201": { description: "Created" }, ...errors("400", "401", "403", "409", "422", "429") } },
      },
      "/api/v1/mailboxes": { get: list("List mailboxes with campaign_sender_available and campaign_health_paused flags", "mailboxes:read") },
      "/api/v1/leads/readiness": {
        get: {
          summary: "Check lead provider configuration and search limits",
          "x-scope": "leads:read",
          responses: {
            "200": { description: "Stored provider settings, categories, input formats, cost confirmation requirements and search limits." },
            ...errors("401", "403", "429", "500"),
          },
        },
      },
      "/api/v1/mailboxes/plan": { post: { summary: "Preview mailbox addresses and check domain ownership and DNS without creating accounts", "x-scope": "mailboxes:read", requestBody: body(planInput), responses: { "200": { description: "Addresses, TXT proof instructions, DNS signals and next action. Recheck without an idempotency key to get fresh DNS results." }, ...errors("400", "401", "403", "429", "500") } } },
      "/api/v1/mailboxes/readiness": { get: { summary: "Check mailbox configuration readiness", "x-scope": "mailboxes:read", responses: { "200": { description: "Stored mailbox state, campaign_sender_available, campaign_sender_id, campaign_sender_issue and setup or health review handoff. Provider configuration alone does not establish permission to send." }, ...errors("401", "403", "429", "500") } } },
    },
    components: {
      securitySchemes: { bearer: { type: "http", scheme: "bearer", description: `Scopes: ${SCOPES.join(", ")}. A write scope includes the read of the same resource.` } },
      schemas: {
        Error: {
          type: "object",
          required: ["error"],
          properties: { error: { type: "object", required: ["code", "message", "request_id"], properties: { code: { type: "string" }, message: { type: "string" }, request_id: { type: "string" } } } },
        },
      },
    },
  };
}
