# Coverage gaps

Manifest files: 5979. Covered: 5005. Missing full path: 974. Of these, 965 have their file name mentioned in a ledger (grouped entries) and 9 are not mentioned at all.

A path counts as covered when its full string appears in a file under `docs/port-map/ledger/`.

## internal/api/handler (135)

- `internal/api/handler/agent_api.go` (name only)
- `internal/api/handler/agent_api_test.go` (name only)
- `internal/api/handler/agent_tools.go` (name only)
- `internal/api/handler/ai_agent.go` (name only)
- `internal/api/handler/ai_agent_cache_test.go` (name only)
- `internal/api/handler/ai_connections.go` (name only)
- `internal/api/handler/ai_inbox_agent.go` (name only)
- `internal/api/handler/ai_inbox_agent_test.go` (name only)
- `internal/api/handler/ai_reply.go` (name only)
- `internal/api/handler/ai_research.go` (name only)
- `internal/api/handler/ai_skills.go` (name only)
- `internal/api/handler/ai_voice.go` (name only)
- `internal/api/handler/analytics.go` (name only)
- `internal/api/handler/analytics_range_test.go` (name only)
- `internal/api/handler/api_key.go` (name only)
- `internal/api/handler/apollo.go` (name only)
- `internal/api/handler/app_directory.go` (name only)
- `internal/api/handler/attachment.go` (name only)
- `internal/api/handler/attachment_download_test.go` (name only)
- `internal/api/handler/attachment_upload_test.go` (name only)
- `internal/api/handler/audit.go` (name only)
- `internal/api/handler/auth.go` (name only)
- `internal/api/handler/auth_app_attest.go` (name only)
- `internal/api/handler/auth_config.go` (name only)
- `internal/api/handler/auth_external.go` (name only)
- `internal/api/handler/auth_instance.go` (name only)
- `internal/api/handler/auth_setup.go` (name only)
- `internal/api/handler/auth_sso.go` (name only)
- `internal/api/handler/avatar.go` (name only)
- `internal/api/handler/balance_burn_test.go` (name only)
- `internal/api/handler/billing_return_url.go` (name only)
- `internal/api/handler/billing_return_url_test.go` (name only)
- `internal/api/handler/brand.go` (name only)
- `internal/api/handler/brand_image_test.go` (name only)
- `internal/api/handler/broker_access_log.go` (name only)
- `internal/api/handler/campaign.go` (name only)
- `internal/api/handler/campaign_lead_cc.go` (name only)
- `internal/api/handler/campaign_lead_hold.go` (name only)
- `internal/api/handler/campaign_log_scope.go` (name only)
- `internal/api/handler/campaign_log_scope_test.go` (name only)
- `internal/api/handler/campaign_review.go` (name only)
- `internal/api/handler/campaign_warmup_placement.go` (name only)
- `internal/api/handler/card_setup_test.go` (name only)
- `internal/api/handler/clay.go` (name only)
- `internal/api/handler/cli_auth.go` (name only)
- `internal/api/handler/client_report.go` (name only)
- `internal/api/handler/cloudlink.go` (name only)
- `internal/api/handler/compose_draft.go` (name only)
- `internal/api/handler/compose_drafts.go` (name only)
- `internal/api/handler/connect_links.go` (name only)
- `internal/api/handler/contact.go` (name only)
- `internal/api/handler/contact_add_test.go` (name only)
- `internal/api/handler/contact_detail.go` (name only)
- `internal/api/handler/contact_imports.go` (name only)
- `internal/api/handler/contact_io.go` (name only)
- `internal/api/handler/contact_selection.go` (name only)
- `internal/api/handler/credits.go` (name only)
- `internal/api/handler/crm.go` (name only)
- `internal/api/handler/crm_provider.go` (name only)
- `internal/api/handler/crm_provider_test.go` (name only)
- `internal/api/handler/crossorg_copy.go` (name only)
- `internal/api/handler/crossorg_copy_test.go` (name only)
- `internal/api/handler/danger_zone.go` (name only)
- `internal/api/handler/dashboard_image.go` (name only)
- `internal/api/handler/dashboard_image_test.go` (name only)
- `internal/api/handler/device_token.go` (name only)
- `internal/api/handler/discount.go` (name only)
- `internal/api/handler/email.go` (name only)
- `internal/api/handler/email_authcheck.go` (name only)
- `internal/api/handler/email_behavior.go` (name only)
- `internal/api/handler/email_bulk.go` (name only)
- `internal/api/handler/email_bulk_test.go` (name only)
- `internal/api/handler/email_certificates.go` (name only)
- `internal/api/handler/email_identity.go` (name only)
- `internal/api/handler/email_image.go` (name only)
- `internal/api/handler/email_oauth_callback.go` (name only)
- `internal/api/handler/email_oauth_callback_test.go` (name only)
- `internal/api/handler/email_onboarding.go` (name only)
- `internal/api/handler/email_send.go` (name only)
- `internal/api/handler/email_sync.go` (name only)
- `internal/api/handler/email_verification.go` (name only)
- `internal/api/handler/fleet_node_identity_test.go` (name only)
- `internal/api/handler/fleet_nodes.go` (name only)
- `internal/api/handler/fleet_nodes_test.go` (name only)
- `internal/api/handler/form.go` (name only)
- `internal/api/handler/form_submissions_cursor_test.go` (name only)
- `internal/api/handler/generation.go` (name only)
- `internal/api/handler/generation_ai_variable.go` (name only)
- `internal/api/handler/generation_deliverability.go` (name only)
- `internal/api/handler/generation_deliverability_test.go` (name only)
- `internal/api/handler/generation_edit.go` (name only)
- `internal/api/handler/generation_edit_test.go` (name only)
- `internal/api/handler/generation_stream.go` (name only)
- `internal/api/handler/generation_stream_test.go` (name only)
- `internal/api/handler/handler.go` (name only)
- `internal/api/handler/identity.go` (name only)
- `internal/api/handler/image_upload.go` (name only)
- `internal/api/handler/inbox_tag.go` (name only)
- `internal/api/handler/integration.go` (name only)
- `internal/api/handler/internal_arrival_test.go` (name only)
- `internal/api/handler/internal_blobs.go` (name only)
- `internal/api/handler/internal_blobs_test.go` (name only)
- `internal/api/handler/internal_connect.go` (name only)
- `internal/api/handler/internal_connect_test.go` (name only)
- `internal/api/handler/internal_dek.go` (name only)
- `internal/api/handler/internal_dek_test.go` (name only)
- `internal/api/handler/internal_diagnostic_auth.go` (name only)
- `internal/api/handler/internal_email_message_map.go` (name only)
- `internal/api/handler/internal_email_message_map_batch_test.go` (name only)
- `internal/api/handler/internal_form.go` (name only)
- `internal/api/handler/internal_sync.go` (name only)
- `internal/api/handler/internal_tracked_link.go` (name only)
- `internal/api/handler/internal_tracked_link_test.go` (name only)
- `internal/api/handler/internal_warmup_actions.go` (name only)
- `internal/api/handler/internal_warmup_actions_test.go` (name only)
- `internal/api/handler/internal_warmup_dispatch.go` (name only)
- `internal/api/handler/internal_worker_config.go` (name only)
- `internal/api/handler/join_script.go` (name only)
- `internal/api/handler/lead_finder.go` (name only)
- `internal/api/handler/lead_sync.go` (name only)
- `internal/api/handler/limit_requests.go` (name only)
- `internal/api/handler/mailbox_connect.go` (name only)
- `internal/api/handler/mailbox_connect_page.go` (name only)
- `internal/api/handler/mailbox_grants.go` (name only)
- `internal/api/handler/mailbox_import.go` (name only)
- `internal/api/handler/mailbox_lock.go` (name only)
- `internal/api/handler/mailbox_lock_test.go` (name only)
- `internal/api/handler/mailbox_oauth_apps.go` (name only)
- `internal/api/handler/mailbox_push.go` (name only)
- `internal/api/handler/mailbox_push_test.go` (name only)
- `internal/api/handler/mailbox_vendors.go` (name only)
- `internal/api/handler/mcp_agency.go` (name only)
- `internal/api/handler/mcp_agency_test.go` (name only)
- `internal/api/handler/mcp_partner_paused_test.go` (name only)
- `internal/api/handler/mcp_server.go` (name only)

## internal/app/aitools (37)

- `internal/app/aitools/tools_advisor.go` (name only)
- `internal/app/aitools/tools_agency.go` (name only)
- `internal/app/aitools/tools_ai_gates_test.go` (name only)
- `internal/app/aitools/tools_analytics.go` (name only)
- `internal/app/aitools/tools_apikeys.go` (name only)
- `internal/app/aitools/tools_automation.go` (name only)
- `internal/app/aitools/tools_billing.go` (name only)
- `internal/app/aitools/tools_campaign_access_test.go` (name only)
- `internal/app/aitools/tools_campaign_period_test.go` (name only)
- `internal/app/aitools/tools_campaigns.go` (name only)
- `internal/app/aitools/tools_contacts.go` (name only)
- `internal/app/aitools/tools_crm.go` (name only)
- `internal/app/aitools/tools_forms.go` (name only)
- `internal/app/aitools/tools_inbox.go` (name only)
- `internal/app/aitools/tools_inbox_send.go` (name only)
- `internal/app/aitools/tools_knowledge.go` (name only)
- `internal/app/aitools/tools_knowledge_test.go` (name only)
- `internal/app/aitools/tools_lead_surfaces_test.go` (name only)
- `internal/app/aitools/tools_mailbox_lock_test.go` (name only)
- `internal/app/aitools/tools_mailboxes.go` (name only)
- `internal/app/aitools/tools_migrations.go` (name only)
- `internal/app/aitools/tools_migrations_test.go` (name only)
- `internal/app/aitools/tools_openai_test.go` (name only)
- `internal/app/aitools/tools_placement.go` (name only)
- `internal/app/aitools/tools_segments.go` (name only)
- `internal/app/aitools/tools_sequences.go` (name only)
- `internal/app/aitools/tools_settings.go` (name only)
- `internal/app/aitools/tools_skills.go` (name only)
- `internal/app/aitools/tools_slack.go` (name only)
- `internal/app/aitools/tools_slack_test.go` (name only)
- `internal/app/aitools/tools_store.go` (name only)
- `internal/app/aitools/tools_store_test.go` (name only)
- `internal/app/aitools/tools_suppressions.go` (name only)
- `internal/app/aitools/tools_team.go` (name only)
- `internal/app/aitools/tools_unibox.go` (name only)
- `internal/app/aitools/tools_web.go` (name only)
- `internal/app/aitools/tools_webhooks.go` (name only)

## internal/app/auth (15)

- `internal/app/auth/account_exists_test.go` (name only)
- `internal/app/auth/attribution_test.go` (name only)
- `internal/app/auth/emailed_code_budget_test.go` (name only)
- `internal/app/auth/fail_closed_test.go` (name only)
- `internal/app/auth/initial_password_test.go` (name only)
- `internal/app/auth/invited_signup_test.go` (name only)
- `internal/app/auth/login_code_exempt_test.go` (name only)
- `internal/app/auth/login_risk_test.go` (name only)
- `internal/app/auth/portal_signup_test.go` (name only)
- `internal/app/auth/reauth_identity_test.go` (name only)
- `internal/app/auth/reset_password_test.go` (name only)
- `internal/app/auth/signup_origin_test.go` (name only)
- `internal/app/auth/sso_link_test.go` (name only)
- `internal/app/auth/sso_test.go` (name only)
- `internal/app/auth/verify_human_test.go` (name only)

## internal/app/brandkit (4)

- `internal/app/brandkit/brandkit_test.go`
- `internal/app/brandkit/edge_test.go` (name only)
- `internal/app/brandkit/portal_test.go` (name only)
- `internal/app/brandkit/theme_test.go`

## internal/app/campaign (6)

- `internal/app/campaign/attachment_compatibility_test.go` (name only)
- `internal/app/campaign/create_quota_test.go` (name only)
- `internal/app/campaign/duplicate_name_test.go` (name only)
- `internal/app/campaign/send_plan_cache_test.go` (name only)
- `internal/app/campaign/template_copy_test.go` (name only)
- `internal/app/campaign/update_validation_test.go` (name only)

## internal/app/cipher (3)

- `internal/app/cipher/cipher_test.go` (name only)
- `internal/app/cipher/decrypt_test.go` (name only)
- `internal/app/cipher/memory_test.go` (name only)

## internal/app/clientreport (3)

- `internal/app/clientreport/mail_test.go` (name only)
- `internal/app/clientreport/schedule_test.go` (name only)
- `internal/app/clientreport/service_test.go` (name only)

## internal/app/cloudlink (11)

- `internal/app/cloudlink/client_test.go` (name only)
- `internal/app/cloudlink/disconnect_managed_test.go` (name only)
- `internal/app/cloudlink/list_standing_test.go` (name only)
- `internal/app/cloudlink/managed_consent_test.go` (name only)
- `internal/app/cloudlink/participation_test.go` (name only)
- `internal/app/cloudlink/reconciliation_test.go` (name only)
- `internal/app/cloudlink/revoke_for_delete_test.go` (name only)
- `internal/app/cloudlink/standing_test.go` (name only)
- `internal/app/cloudlink/warmup_reports_test.go` (name only)
- `internal/app/cloudlink/warmup_settings_test.go` (name only)
- `internal/app/cloudlink/workspace_links_test.go` (name only)

## internal/app/connectlink (3)

- `internal/app/connectlink/partner_test.go` (name only)
- `internal/app/connectlink/service_test.go` (name only)
- `internal/app/connectlink/vendor_test.go` (name only)

## internal/app/inboxtag (26)

- `internal/app/inboxtag/act.go` (name only)
- `internal/app/inboxtag/act_test.go` (name only)
- `internal/app/inboxtag/action_required_test.go` (name only)
- `internal/app/inboxtag/backfill_test.go` (name only)
- `internal/app/inboxtag/client.go` (name only)
- `internal/app/inboxtag/custom.go` (name only)
- `internal/app/inboxtag/custom_test.go` (name only)
- `internal/app/inboxtag/decide.go` (name only)
- `internal/app/inboxtag/followup.go` (name only)
- `internal/app/inboxtag/followup_test.go` (name only)
- `internal/app/inboxtag/gate.go` (name only)
- `internal/app/inboxtag/gate_test.go` (name only)
- `internal/app/inboxtag/german_test.go` (name only)
- `internal/app/inboxtag/inboxtag_test.go` (name only)
- `internal/app/inboxtag/label_test.go` (name only)
- `internal/app/inboxtag/phase_test.go` (name only)
- `internal/app/inboxtag/policy.go` (name only)
- `internal/app/inboxtag/record_test.go` (name only)
- `internal/app/inboxtag/replylayer.go` (name only)
- `internal/app/inboxtag/replylayer_test.go` (name only)
- `internal/app/inboxtag/returndate.go` (name only)
- `internal/app/inboxtag/returndate_test.go` (name only)
- `internal/app/inboxtag/seed.go` (name only)
- `internal/app/inboxtag/service.go` (name only)
- `internal/app/inboxtag/state.go` (name only)
- `internal/app/inboxtag/sweep.go` (name only)

## internal/app/instancecheck (17)

- `internal/app/instancecheck/checks_access.go` (name only)
- `internal/app/instancecheck/checks_access_db_test.go` (name only)
- `internal/app/instancecheck/checks_access_test.go` (name only)
- `internal/app/instancecheck/checks_fleet.go` (name only)
- `internal/app/instancecheck/checks_fleet_test.go` (name only)
- `internal/app/instancecheck/checks_infra.go` (name only)
- `internal/app/instancecheck/checks_mail.go` (name only)
- `internal/app/instancecheck/checks_security.go` (name only)
- `internal/app/instancecheck/checks_signin_test.go` (name only)
- `internal/app/instancecheck/checks_store.go` (name only)
- `internal/app/instancecheck/checks_store_test.go` (name only)
- `internal/app/instancecheck/checks_updates.go` (name only)
- `internal/app/instancecheck/checks_urls.go` (name only)
- `internal/app/instancecheck/checks_urls_test.go` (name only)
- `internal/app/instancecheck/checks_urls_tracking_test.go` (name only)
- `internal/app/instancecheck/helpers.go` (name only)
- `internal/app/instancecheck/instancecheck.go` (name only)

## internal/app/instanceconfig (4)

- `internal/app/instanceconfig/entries.go` (name only)
- `internal/app/instanceconfig/instanceconfig.go` (name only)
- `internal/app/instanceconfig/limits.go` (name only)
- `internal/app/instanceconfig/redact.go` (name only)

## internal/app/instancesettings (8)

- `internal/app/instancesettings/document.go` (name only)
- `internal/app/instancesettings/document_test.go` (name only)
- `internal/app/instancesettings/full_check_test.go` (name only)
- `internal/app/instancesettings/notifications.go` (name only)
- `internal/app/instancesettings/service.go` (name only)
- `internal/app/instancesettings/store.go` (name only)
- `internal/app/instancesettings/store_retail.go` (name only)
- `internal/app/instancesettings/usage.go` (name only)

## internal/app/integration (30)

- `internal/app/integration/account_label_test.go` (name only)
- `internal/app/integration/action_provider_test.go` (name only)
- `internal/app/integration/actions.go` (name only)
- `internal/app/integration/ai_actions.go` (name only)
- `internal/app/integration/automation_run_event_test.go` (name only)
- `internal/app/integration/calendly.go` (name only)
- `internal/app/integration/catalog.go` (name only)
- `internal/app/integration/clay.go` (name only)
- `internal/app/integration/condition_list_test.go` (name only)
- `internal/app/integration/dispatch.go` (name only)
- `internal/app/integration/google_sheets.go` (name only)
- `internal/app/integration/graph_executor.go` (name only)
- `internal/app/integration/inbound_signature.go` (name only)
- `internal/app/integration/inbound_signature_test.go` (name only)
- `internal/app/integration/native_actions.go` (name only)
- `internal/app/integration/native_actions_test.go` (name only)
- `internal/app/integration/oauth.go` (name only)
- `internal/app/integration/oauth_origin_test.go` (name only)
- `internal/app/integration/popularity.go` (name only)
- `internal/app/integration/popularity_test.go` (name only)
- `internal/app/integration/project.go` (name only)
- `internal/app/integration/public_error.go` (name only)
- `internal/app/integration/push.go` (name only)
- `internal/app/integration/salesforce_instance_test.go` (name only)
- `internal/app/integration/service.go` (name only)
- `internal/app/integration/slack.go` (name only)
- `internal/app/integration/slack_escape_test.go` (name only)
- `internal/app/integration/template.go` (name only)
- `internal/app/integration/template_test.go` (name only)
- `internal/app/integration/verification_test.go` (name only)

## internal/app/keystatus (2)

- `internal/app/keystatus/keystatus.go` (name only)
- `internal/app/keystatus/keystatus_test.go`

## internal/app/leadfinder (24)

- `internal/app/leadfinder/categories.go` (name only)
- `internal/app/leadfinder/contacts.go` (name only)
- `internal/app/leadfinder/crawl.go` (name only)
- `internal/app/leadfinder/enrich.go` (name only)
- `internal/app/leadfinder/export.go` (name only)
- `internal/app/leadfinder/foursquare.go` (name only)
- `internal/app/leadfinder/geo.go` (name only)
- `internal/app/leadfinder/geocode.go` (name only)
- `internal/app/leadfinder/google.go` (name only)
- `internal/app/leadfinder/jina.go` (name only)
- `internal/app/leadfinder/keys.go` (name only)
- `internal/app/leadfinder/leadfinder_test.go` (name only)
- `internal/app/leadfinder/normalize.go` (name only)
- `internal/app/leadfinder/osm.go` (name only)
- `internal/app/leadfinder/outscraper.go` (name only)
- `internal/app/leadfinder/people.go` (name only)
- `internal/app/leadfinder/people_service.go` (name only)
- `internal/app/leadfinder/people_test.go` (name only)
- `internal/app/leadfinder/provider.go` (name only)
- `internal/app/leadfinder/service.go` (name only)
- `internal/app/leadfinder/sitefind.go` (name only)
- `internal/app/leadfinder/sitefind_test.go` (name only)
- `internal/app/leadfinder/websearch.go` (name only)
- `internal/app/leadfinder/websearch_test.go` (name only)

## internal/app/leadreview (4)

- `internal/app/leadreview/service.go` (name only)
- `internal/app/leadreview/service_test.go` (name only)
- `internal/app/leadreview/write_ahead.go` (name only)
- `internal/app/leadreview/write_ahead_test.go`

## internal/app/leadsync (2)

- `internal/app/leadsync/service.go` (name only)
- `internal/app/leadsync/service_test.go` (name only)

## internal/app/lifecycle (2)

- `internal/app/lifecycle/lifecycle.go` (name only)
- `internal/app/lifecycle/lifecycle_test.go` (name only)

## internal/app/listgate (2)

- `internal/app/listgate/listgate.go` (name only)
- `internal/app/listgate/listgate_test.go`

## internal/app/mailboxavatar (2)

- `internal/app/mailboxavatar/service.go` (name only)
- `internal/app/mailboxavatar/service_test.go` (name only)

## internal/app/mailboxconnect (4)

- `internal/app/mailboxconnect/grant.go` (name only)
- `internal/app/mailboxconnect/grant_test.go` (name only)
- `internal/app/mailboxconnect/service.go` (name only)
- `internal/app/mailboxconnect/service_test.go` (name only)

## internal/app/mailboximport (12)

- `internal/app/mailboximport/causes.go` (name only)
- `internal/app/mailboximport/detect_cache.go` (name only)
- `internal/app/mailboximport/fields.go` (name only)
- `internal/app/mailboximport/input.go` (name only)
- `internal/app/mailboximport/mailboximport_test.go`
- `internal/app/mailboximport/mapping.go` (name only)
- `internal/app/mailboximport/merge_settings_test.go`
- `internal/app/mailboximport/retry_test.go` (name only)
- `internal/app/mailboximport/rows.go` (name only)
- `internal/app/mailboximport/runner.go` (name only)
- `internal/app/mailboximport/service.go` (name only)
- `internal/app/mailboximport/vendor_consent_test.go` (name only)

## internal/app/mailcred (3)

- `internal/app/mailcred/mailcred.go` (name only)
- `internal/app/mailcred/mailcred_test.go`
- `internal/app/mailcred/worker.go` (name only)

## internal/app/mailpush (2)

- `internal/app/mailpush/gmail_push_test.go` (name only)
- `internal/app/mailpush/mailpush_test.go` (name only)

## internal/app/mcp (1)

- `internal/app/mcp/search_test.go` (name only)

## internal/app/monitoring (1)

- `internal/app/monitoring/service_test.go` (name only)

## internal/app/nodelogs (1)

- `internal/app/nodelogs/service_test.go` (name only)

## internal/app/nodescope (2)

- `internal/app/nodescope/bench_test.go` (name only)
- `internal/app/nodescope/service_test.go` (name only)

## internal/app/notification (4)

- `internal/app/notification/audience_test.go` (name only)
- `internal/app/notification/email_body_test.go` (name only)
- `internal/app/notification/email_partition_test.go` (name only)
- `internal/app/notification/message_test.go` (name only)

## internal/app/oauth (2)

- `internal/app/oauth/naming_test.go` (name only)
- `internal/app/oauth/scope_cap_test.go` (name only)

## internal/app/oauthapp (1)

- `internal/app/oauthapp/service_test.go` (name only)

## internal/app/organization (5)

- `internal/app/organization/attach_tester_test.go` (name only)
- `internal/app/organization/create_tester_workspace_test.go` (name only)
- `internal/app/organization/create_timezone_test.go` (name only)
- `internal/app/organization/restricted_security_test.go` (name only)
- `internal/app/organization/tester_sample_data_test.go` (name only)

## internal/app/orgrisk (1)

- `internal/app/orgrisk/service_test.go` (name only)

## internal/app/orgtransfer (8)

- `internal/app/orgtransfer/attachment_compatibility_test.go` (name only)
- `internal/app/orgtransfer/attachment_inventory_test.go` (name only)
- `internal/app/orgtransfer/blobkey_image_test.go` (name only)
- `internal/app/orgtransfer/blobkey_scope_test.go` (name only)
- `internal/app/orgtransfer/export_test.go` (name only)
- `internal/app/orgtransfer/import_rules_oauth_test.go` (name only)
- `internal/app/orgtransfer/import_rules_test.go` (name only)
- `internal/app/orgtransfer/preflight_warnings_test.go` (name only)

## internal/app/owndomain (1)

- `internal/app/owndomain/owndomain_test.go` (name only)

## internal/app/partner (19)

- `internal/app/partner/apikeys.go` (name only)
- `internal/app/partner/connect.go` (name only)
- `internal/app/partner/events.go` (name only)
- `internal/app/partner/groups.go` (name only)
- `internal/app/partner/hold.go` (name only)
- `internal/app/partner/hold_test.go` (name only)
- `internal/app/partner/idempotency.go` (name only)
- `internal/app/partner/keys.go` (name only)
- `internal/app/partner/keys_test.go` (name only)
- `internal/app/partner/mailbox_lock_test.go` (name only)
- `internal/app/partner/mailboxes.go` (name only)
- `internal/app/partner/mailboxes_test.go` (name only)
- `internal/app/partner/orgs.go` (name only)
- `internal/app/partner/people.go` (name only)
- `internal/app/partner/people_test.go` (name only)
- `internal/app/partner/service.go` (name only)
- `internal/app/partner/sweep.go` (name only)
- `internal/app/partner/tokens.go` (name only)
- `internal/app/partner/usage.go` (name only)

## internal/app/partners (1)

- `internal/app/partners/dub_test.go` (name only)

## internal/app/pipedrive (1)

- `internal/app/pipedrive/pipedrive_test.go` (name only)

## internal/app/placement (2)

- `internal/app/placement/batch_test.go` (name only)
- `internal/app/placement/service_test.go` (name only)

## internal/app/planoffer (1)

- `internal/app/planoffer/service_test.go` (name only)

## internal/app/poollink (15)

- `internal/app/poollink/adopt_hosted_test.go` (name only)
- `internal/app/poollink/adopt_warmup_test.go` (name only)
- `internal/app/poollink/delegated_adoption_test.go` (name only)
- `internal/app/poollink/detached_stop_test.go` (name only)
- `internal/app/poollink/executor_test.go` (name only)
- `internal/app/poollink/list_mailboxes_test.go` (name only)
- `internal/app/poollink/managed_operations_test.go`
- `internal/app/poollink/oauth_status_test.go` (name only)
- `internal/app/poollink/oauth_test.go` (name only)
- `internal/app/poollink/revoke_race_test.go` (name only)
- `internal/app/poollink/smtp_association_test.go` (name only)
- `internal/app/poollink/unenroll_test.go` (name only)
- `internal/app/poollink/warmup_reports_test.go` (name only)
- `internal/app/poollink/warmup_settings_test.go` (name only)
- `internal/app/poollink/warmup_verification_test.go` (name only)

## internal/app/portalhandoff (1)

- `internal/app/portalhandoff/service_test.go` (name only)

## internal/infrastructure/eventbus (11)

- `internal/infrastructure/eventbus/kafka_diagnostics_test.go` (name only)
- `internal/infrastructure/eventbus/kafka_test.go` (name only)
- `internal/infrastructure/eventbus/kafka_topics_test.go` (name only)
- `internal/infrastructure/eventbus/migration_test.go` (name only)
- `internal/infrastructure/eventbus/nats_creds_test.go` (name only)
- `internal/infrastructure/eventbus/nats_diagnostics_test.go` (name only)
- `internal/infrastructure/eventbus/nats_key_test.go` (name only)
- `internal/infrastructure/eventbus/nats_lanes_test.go` (name only)
- `internal/infrastructure/eventbus/nats_maxbytes_test.go` (name only)
- `internal/infrastructure/eventbus/nats_settings_test.go` (name only)
- `internal/infrastructure/eventbus/nats_test.go` (name only)

## internal/infrastructure/kafka (4)

- `internal/infrastructure/kafka/client_shutdown_test.go` (name only)
- `internal/infrastructure/kafka/consumer_concurrent_test.go` (name only)
- `internal/infrastructure/kafka/consumer_retry_test.go` (name only)
- `internal/infrastructure/kafka/producer_delivery_test.go` (name only)

## internal/models (3)

- `internal/models/event_schema_process_test.go` (name only)
- `internal/models/event_schema_registry_test.go` (name only)
- `internal/models/event_schema_test.go` (name only)

## internal/pkg/attachmenttype (5)

- `internal/pkg/attachmenttype/conformance_test.go` (name only)
- `internal/pkg/attachmenttype/csv_test.go` (name only)
- `internal/pkg/attachmenttype/office_test.go` (name only)
- `internal/pkg/attachmenttype/pdf_test.go` (name only)
- `internal/pkg/attachmenttype/zip_test.go` (name only)

## internal/pkg/boundedcsv (1)

- `internal/pkg/boundedcsv/reader_test.go` (name only)

## internal/pkg/cfsaas (1)

- `internal/pkg/cfsaas/routes_test.go` (name only)

## internal/pkg/crypt (1)

- `internal/pkg/crypt/hash_test.go` (name only)

## internal/pkg/dsn (2)

- `internal/pkg/dsn/dsn_test.go` (name only)
- `internal/pkg/dsn/reason_test.go` (name only)

## internal/pkg/emailverify (7)

- `internal/pkg/emailverify/classify_test.go` (name only)
- `internal/pkg/emailverify/cleanmylist_test.go` (name only)
- `internal/pkg/emailverify/millionverifier_test.go` (name only)
- `internal/pkg/emailverify/probe_smtp_test.go` (name only)
- `internal/pkg/emailverify/provider_redirect_test.go` (name only)
- `internal/pkg/emailverify/score_test.go` (name only)
- `internal/pkg/emailverify/vocab_test.go` (name only)

## internal/pkg/emsg (1)

- `internal/pkg/emsg/emsg_test.go` (name only)

## internal/pkg/encrypt (2)

- `internal/pkg/encrypt/decrypt_test.go` (name only)
- `internal/pkg/encrypt/rotation_test.go` (name only)

## internal/pkg/generation (9)

- `internal/pkg/generation/agent_final_response_test.go` (name only)
- `internal/pkg/generation/batch_test.go` (name only)
- `internal/pkg/generation/diagnostic_test.go` (name only)
- `internal/pkg/generation/openai_adapt_test.go` (name only)
- `internal/pkg/generation/openai_tools_test.go` (name only)
- `internal/pkg/generation/search_providers_test.go` (name only)
- `internal/pkg/generation/thread_test.go` (name only)
- `internal/pkg/generation/tool_catalog_test.go` (name only)
- `internal/pkg/generation/warmup_review_test.go` (name only)

## internal/pkg/geo (3)

- `internal/pkg/geo/fetch_test.go` (name only)
- `internal/pkg/geo/refresh_test.go` (name only)
- `internal/pkg/geo/resolve_test.go` (name only)

## internal/pkg/graphkit (5)

- `internal/pkg/graphkit/client_test.go` (name only)
- `internal/pkg/graphkit/fake_test.go` (name only)
- `internal/pkg/graphkit/provider_unavailable_test.go` (name only)
- `internal/pkg/graphkit/search_exact_test.go` (name only)
- `internal/pkg/graphkit/webhook_test.go` (name only)

## internal/pkg/humanlint (1)

- `internal/pkg/humanlint/humanlint_test.go` (name only)

## internal/pkg/idlepoll (1)

- `internal/pkg/idlepoll/idlepoll_test.go` (name only)

## internal/pkg/imagetype (1)

- `internal/pkg/imagetype/imagetype_test.go` (name only)

## internal/pkg/listquality (1)

- `internal/pkg/listquality/listquality_test.go` (name only)

## internal/pkg/mailauth (1)

- `internal/pkg/mailauth/mailauth_test.go` (name only)

## internal/pkg/mailcause (1)

- `internal/pkg/mailcause/mailcause_test.go` (name only)

## internal/pkg/mailclient (1)

- `internal/pkg/mailclient/mailclient_test.go` (name only)

## internal/pkg/mailhdr (5)

- `internal/pkg/mailhdr/bare_legacy_test.go` (name only)
- `internal/pkg/mailhdr/evidence_test.go` (name only)
- `internal/pkg/mailhdr/mailhdr_test.go` (name only)
- `internal/pkg/mailhdr/references_chain_test.go` (name only)
- `internal/pkg/mailhdr/references_test.go` (name only)

## internal/pkg/mailhost (2)

- `internal/pkg/mailhost/mailhost_test.go` (name only)
- `internal/pkg/mailhost/recipient_test.go` (name only)

## internal/pkg/mailhtml (6)

- `internal/pkg/mailhtml/append_test.go` (name only)
- `internal/pkg/mailhtml/fromtext_test.go` (name only)
- `internal/pkg/mailhtml/fuzz_test.go` (name only)
- `internal/pkg/mailhtml/mailhtml_test.go` (name only)
- `internal/pkg/mailhtml/outbound_test.go` (name only)
- `internal/pkg/mailhtml/tracking_test.go` (name only)

## internal/pkg/mailvendor (5)

- `internal/pkg/mailvendor/consent_test.go` (name only)
- `internal/pkg/mailvendor/domains_test.go` (name only)
- `internal/pkg/mailvendor/inboxkit_authorize_test.go` (name only)
- `internal/pkg/mailvendor/mailvendor_test.go` (name only)
- `internal/pkg/mailvendor/vendors_test.go` (name only)

## internal/pkg/mcp (1)

- `internal/pkg/mcp/client_test.go` (name only)

## internal/pkg/nodeagent (6)

- `internal/pkg/nodeagent/address_test.go` (name only)
- `internal/pkg/nodeagent/boot_retry_test.go` (name only)
- `internal/pkg/nodeagent/capacity_test.go` (name only)
- `internal/pkg/nodeagent/identity_test.go` (name only)
- `internal/pkg/nodeagent/logs_test.go` (name only)
- `internal/pkg/nodeagent/usage_test.go` (name only)

## internal/pkg/nodeauth (1)

- `internal/pkg/nodeauth/nodeauth_test.go` (name only)

## internal/pkg/nodebackend (1)

- `internal/pkg/nodebackend/nodebackend_test.go` (name only)

## web/src/app/app/unibox (13)

- `web/src/app/app/unibox/uniboxBulkArchive.test.tsx` (name only)
- `web/src/app/app/unibox/uniboxContextMenu.test.tsx` (name only)
- `web/src/app/app/unibox/uniboxKeyboard.test.tsx` (name only)
- `web/src/app/app/unibox/uniboxLayout.test.tsx` (name only)
- `web/src/app/app/unibox/uniboxLongPress.test.tsx` (name only)
- `web/src/app/app/unibox/uniboxMarkUnread.test.tsx` (name only)
- `web/src/app/app/unibox/uniboxRailResize.test.tsx` (name only)
- `web/src/app/app/unibox/uniboxScopeChange.test.tsx` (name only)
- `web/src/app/app/unibox/uniboxScroll.test.tsx` (name only)
- `web/src/app/app/unibox/uniboxSearch.test.tsx` (name only)
- `web/src/app/app/unibox/uniboxSelectMode.test.tsx` (name only)
- `web/src/app/app/unibox/uniboxTriage.test.tsx` (name only)
- `web/src/app/app/unibox/useInboxBrowseState.test.tsx` (name only)

## web/src/app/auth/register (1)

- `web/src/app/auth/register/layout.tsx` (name only)

## web/src/app/auth/reset-password (1)

- `web/src/app/auth/reset-password/layout.tsx` (name only)

## web/src/app/portal/return (1)

- `web/src/app/portal/return/page.tsx` (name only)

## web/src/app/portal/sign-in (1)

- `web/src/app/portal/sign-in/page.tsx` (name only)

## web/src/components (3)

- `web/src/components/input.tsx` (name only)
- `web/src/components/loader.tsx` (name only)
- `web/src/components/svg.tsx` (name only)

## web/src/components/app (5)

- `web/src/components/app/MultiInput.tsx` (name only)
- `web/src/components/app/Search.tsx` (name only)
- `web/src/components/app/Switch.tsx` (name only)
- `web/src/components/app/head.tsx` (name only)
- `web/src/components/app/note.tsx` (name only)

## web/src/components/app/agency (6)

- `web/src/components/app/agency/AgencyPage.tsx` (name only)
- `web/src/components/app/agency/AgencySkeleton.tsx` (name only)
- `web/src/components/app/agency/AutoTopup.tsx` (name only)
- `web/src/components/app/agency/PoolMeter.tsx` (name only)
- `web/src/components/app/agency/planFeatures.ts` (name only)
- `web/src/components/app/agency/styles.ts` (name only)

## web/src/components/app/agent (8)

- `web/src/components/app/agent/AgentDevTools.tsx` (name only)
- `web/src/components/app/agent/RemieTip.tsx` (name only)
- `web/src/components/app/agent/agentDemo.ts` (name only)
- `web/src/components/app/agent/agentPulse.ts` (name only)
- `web/src/components/app/agent/askRemie.ts` (name only)
- `web/src/components/app/agent/markdownLinks.test.tsx` (name only)
- `web/src/components/app/agent/remieTips.test.ts` (name only)
- `web/src/components/app/agent/remieTips.ts` (name only)

## web/src/components/app/ai (18)

- `web/src/components/app/ai/AIDraftBar.tsx` (name only)
- `web/src/components/app/ai/AIEditPopover.tsx` (name only)
- `web/src/components/app/ai/AIRunCard.tsx` (name only)
- `web/src/components/app/ai/RichTextAIEdit.tsx` (name only)
- `web/src/components/app/ai/TextareaAIEdit.tsx` (name only)
- `web/src/components/app/ai/aiCard.tsx` (name only)
- `web/src/components/app/ai/aiWritten.ts` (name only)
- `web/src/components/app/ai/floatingBounds.ts` (name only)
- `web/src/components/app/ai/reportAIError.ts` (name only)
- `web/src/components/app/ai/richTextAIEdit.test.tsx` (name only)
- `web/src/components/app/ai/richTextPassage.test.ts` (name only)
- `web/src/components/app/ai/richTextPassage.ts` (name only)
- `web/src/components/app/ai/textareaAIEdit.test.tsx` (name only)
- `web/src/components/app/ai/textareaRange.ts` (name only)
- `web/src/components/app/ai/usage.ts` (name only)
- `web/src/components/app/ai/useEditorAIRun.ts` (name only)
- `web/src/components/app/ai/useEditorSheen.ts` (name only)
- `web/src/components/app/ai/useTypewriter.ts` (name only)

## web/src/components/app/analytics (3)

- `web/src/components/app/analytics/StatsShareCard.tsx` (name only)
- `web/src/components/app/analytics/campaignScope.test.ts` (name only)
- `web/src/components/app/analytics/campaignScope.ts` (name only)

## web/src/components/app/automations (3)

- `web/src/components/app/automations/automationActions.tsx` (name only)
- `web/src/components/app/automations/automationGraph.test.ts` (name only)
- `web/src/components/app/automations/useAutomationPanel.test.tsx` (name only)

## web/src/components/app/billing (10)

- `web/src/components/app/billing/AgencyPlansSection.tsx` (name only)
- `web/src/components/app/billing/BalanceOverview.tsx` (name only)
- `web/src/components/app/billing/BillingIntervalToggle.tsx` (name only)
- `web/src/components/app/billing/EnterpriseInquiryDialog.tsx` (name only)
- `web/src/components/app/billing/InsufficientBalanceDialog.tsx` (name only)
- `web/src/components/app/billing/OfferedPlanDialog.tsx` (name only)
- `web/src/components/app/billing/UsdStepper.tsx` (name only)
- `web/src/components/app/billing/balanceModel.ts` (name only)
- `web/src/components/app/billing/funds.test.ts` (name only)
- `web/src/components/app/billing/funds.ts` (name only)

## web/src/components/app/brand (8)

- `web/src/components/app/brand/BrandMark.tsx` (name only)
- `web/src/components/app/brand/BrandPreview.test.tsx` (name only)
- `web/src/components/app/brand/ImageField.tsx` (name only)
- `web/src/components/app/brand/PreviewScenes.tsx` (name only)
- `web/src/components/app/brand/controls.tsx` (name only)
- `web/src/components/app/brand/embedCode.test.ts` (name only)
- `web/src/components/app/brand/embedCode.ts` (name only)
- `web/src/components/app/brand/useBrandAutosave.ts` (name only)

## web/src/components/app/campaigns (8)

- `web/src/components/app/campaigns/CampaignFormsPanel.tsx` (name only)
- `web/src/components/app/campaigns/CampaignPeriodPicker.tsx` (name only)
- `web/src/components/app/campaigns/CampaignPicker.tsx` (name only)
- `web/src/components/app/campaigns/UndeliverableBanner.tsx` (name only)
- `web/src/components/app/campaigns/rampUp.test.ts` (name only)
- `web/src/components/app/campaigns/rampUp.ts` (name only)
- `web/src/components/app/campaigns/status.ts` (name only)
- `web/src/components/app/campaigns/useCampaignActions.ts` (name only)

## web/src/components/app/campaigns/new (5)

- `web/src/components/app/campaigns/new/EstimateTimeline.tsx` (name only)
- `web/src/components/app/campaigns/new/estimateText.ts` (name only)
- `web/src/components/app/campaigns/new/fields.tsx` (name only)
- `web/src/components/app/campaigns/new/serverDraft.test.ts` (name only)
- `web/src/components/app/campaigns/new/serverDraft.ts` (name only)

## web/src/components/app/emails (7)

- `web/src/components/app/emails/CloudPathsPanel.tsx` (name only)
- `web/src/components/app/emails/CloudPoolBanner.tsx` (name only)
- `web/src/components/app/emails/CloudWarmupCard.tsx` (name only)
- `web/src/components/app/emails/SyncStatusCard.test.tsx` (name only)
- `web/src/components/app/emails/WarmupDaysPicker.test.tsx` (name only)
- `web/src/components/app/emails/WarmupFilterTagField.test.tsx` (name only)
- `web/src/components/app/emails/useMailboxSwitch.ts` (name only)

## web/src/components/app/emails/add (7)

- `web/src/components/app/emails/add/AddBoxFeature.tsx` (name only)
- `web/src/components/app/emails/add/AddBoxFeatures.tsx` (name only)
- `web/src/components/app/emails/add/AddBoxStep.tsx` (name only)
- `web/src/components/app/emails/add/AddBoxStepButton.tsx` (name only)
- `web/src/components/app/emails/add/AddBoxTop.tsx` (name only)
- `web/src/components/app/emails/add/AddBoxTopBack.tsx` (name only)
- `web/src/components/app/emails/add/AddBoxTopTitle.tsx` (name only)

## web/src/components/app/emails/import/grants (3)

- `web/src/components/app/emails/import/grants/GrantSetupSteps.tsx` (name only)
- `web/src/components/app/emails/import/grants/MailboxGrantDialog.tsx` (name only)
- `web/src/components/app/emails/import/grants/grantSetup.ts` (name only)

## web/src/components/app/emails/migration (4)

- `web/src/components/app/emails/migration/SigninMigrationBanner.tsx` (name only)
- `web/src/components/app/emails/migration/SigninMigrationDialog.tsx` (name only)
- `web/src/components/app/emails/migration/migrationRoute.ts` (name only)
- `web/src/components/app/emails/migration/useGoogleReconnect.ts` (name only)

## web/src/components/app/forms (2)

- `web/src/components/app/forms/SubmissionsTab.test.tsx` (name only)
- `web/src/components/app/forms/dropSlot.test.ts` (name only)

## web/src/components/app/inputs (4)

- `web/src/components/app/inputs/BoolFieldTitle.tsx` (name only)
- `web/src/components/app/inputs/CheckFilter.tsx` (name only)
- `web/src/components/app/inputs/CheckFilterTime.tsx` (name only)
- `web/src/components/app/inputs/CheckLine.tsx` (name only)

## web/src/components/app/leads (5)

- `web/src/components/app/leads/badges.tsx` (name only)
- `web/src/components/app/leads/legend.ts` (name only)
- `web/src/components/app/leads/mapTheme.ts` (name only)
- `web/src/components/app/leads/unread.ts` (name only)
- `web/src/components/app/leads/verdict.tsx` (name only)

## web/src/components/app/leads/linkedin (2)

- `web/src/components/app/leads/linkedin/ResultsHeader.tsx` (name only)
- `web/src/components/app/leads/linkedin/ResultsList.tsx` (name only)

## web/src/components/app/modals (2)

- `web/src/components/app/modals/ReauthModal.test.tsx` (name only)
- `web/src/components/app/modals/TagsModal.tsx` (name only)

## web/src/components/app/placement (1)

- `web/src/components/app/placement/PlacementBrowse.test.tsx` (name only)

## web/src/components/app/placement/batches (1)

- `web/src/components/app/placement/batches/placementBatches.ts` (name only)

## web/src/components/app/placement/tests (2)

- `web/src/components/app/placement/tests/SeedInboxes.tsx` (name only)
- `web/src/components/app/placement/tests/placementTests.ts` (name only)

## web/src/components/app/store (6)

- `web/src/components/app/store/addMailboxesCopy.test.ts` (name only)
- `web/src/components/app/store/cardSave.test.ts` (name only)
- `web/src/components/app/store/purchasedDomainsPaused.test.tsx` (name only)
- `web/src/components/app/store/senders.test.tsx` (name only)
- `web/src/components/app/store/setupTrack.test.tsx` (name only)
- `web/src/components/app/store/storeLocked.test.tsx` (name only)

## web/src/components/app/text (3)

- `web/src/components/app/text/MiniTitle.tsx` (name only)
- `web/src/components/app/text/SubTitle.tsx` (name only)
- `web/src/components/app/text/Title.tsx` (name only)

## web/src/components/app/tour (4)

- `web/src/components/app/tour/TourStage.tsx` (name only)
- `web/src/components/app/tour/sceneTokens.ts` (name only)
- `web/src/components/app/tour/tourShots.ts` (name only)
- `web/src/components/app/tour/tourUi.ts` (name only)

## web/src/components/app/unibox (8)

- `web/src/components/app/unibox/AgentDraftCard.test.tsx` (name only)
- `web/src/components/app/unibox/browsePersistence.test.tsx` (name only)
- `web/src/components/app/unibox/conversationListDrafts.test.tsx` (name only)
- `web/src/components/app/unibox/emailBodyLayout.test.tsx` (name only)
- `web/src/components/app/unibox/emailBodyQuote.test.tsx` (name only)
- `web/src/components/app/unibox/emailBodyRemote.test.tsx` (name only)
- `web/src/components/app/unibox/replyComposerDraft.test.tsx` (name only)
- `web/src/components/app/unibox/scopeRail.test.tsx` (name only)

## web/src/components/icons (1)

- `web/src/components/icons/Warning.tsx` (name only)

## web/src/components/icons/editor (7)

- `web/src/components/icons/editor/Italic.tsx` (name only)
- `web/src/components/icons/editor/Link.tsx` (name only)
- `web/src/components/icons/editor/RotateLeft.tsx` (name only)
- `web/src/components/icons/editor/RotateRight.tsx` (name only)
- `web/src/components/icons/editor/Strikethrough.tsx` (name only)
- `web/src/components/icons/editor/Underline.tsx` (name only)
- `web/src/components/icons/editor/X.tsx` (name only)

## web/src/components/ui (22)

- `web/src/components/ui/DateTimePicker.tsx` (name only)
- `web/src/components/ui/RollingNumber.tsx` (name only)
- `web/src/components/ui/TimePicker.tsx` (name only)
- `web/src/components/ui/TimeSelect.tsx` (name only)
- `web/src/components/ui/accordion.tsx` (name only)
- `web/src/components/ui/alert-dialog.tsx` (name only)
- `web/src/components/ui/avatar.tsx` (name only)
- `web/src/components/ui/badge.tsx` (name only)
- `web/src/components/ui/breadcrumb.tsx` (name only)
- `web/src/components/ui/collapsible.tsx` (name only)
- `web/src/components/ui/dashboard-image.test.tsx` (name only)
- `web/src/components/ui/hover-card.tsx` (name only)
- `web/src/components/ui/progress.tsx` (name only)
- `web/src/components/ui/scroll-area.tsx` (name only)
- `web/src/components/ui/separator.tsx` (name only)
- `web/src/components/ui/sheet.tsx` (name only)
- `web/src/components/ui/skeleton.tsx` (name only)
- `web/src/components/ui/table.tsx` (name only)
- `web/src/components/ui/toaster.test.tsx` (name only)
- `web/src/components/ui/toaster.tsx` (name only)
- `web/src/components/ui/toggle-group.tsx` (name only)
- `web/src/components/ui/tooltip.tsx` (name only)

## web/src/hooks (16)

- `web/src/hooks/ErrorProvider.tsx` (name only)
- `web/src/hooks/WindowWidth.tsx` (name only)
- `web/src/hooks/realtimeChannels.test.tsx` (name only)
- `web/src/hooks/socketChannels.test.tsx` (name only)
- `web/src/hooks/use-mobile.ts` (name only)
- `web/src/hooks/useAnchoredMenu.test.tsx` (name only)
- `web/src/hooks/useBrandTheme.ts` (name only)
- `web/src/hooks/useBrowseDebouncedValue.ts` (name only)
- `web/src/hooks/useBrowseState.test.tsx` (name only)
- `web/src/hooks/useClientBrand.ts` (name only)
- `web/src/hooks/useDebouncedValue.ts` (name only)
- `web/src/hooks/useExportCard.ts` (name only)
- `web/src/hooks/useFocusOnOpen.ts` (name only)
- `web/src/hooks/useGmailOAuthConnect.test.tsx` (name only)
- `web/src/hooks/useHeaderBreadcrumbs.test.tsx` (name only)
- `web/src/hooks/useMailboxOAuth.test.tsx` (name only)

## web/src/lib/api/hooks/auth (9)

- `web/src/lib/api/hooks/auth/useLoginConfirm.ts` (name only)
- `web/src/lib/api/hooks/auth/useRegister.ts` (name only)
- `web/src/lib/api/hooks/auth/useRegisterConfirm.ts` (name only)
- `web/src/lib/api/hooks/auth/useRenamePasskey.ts` (name only)
- `web/src/lib/api/hooks/auth/useResetPassword.ts` (name only)
- `web/src/lib/api/hooks/auth/useResetPasswordConfirm.ts` (name only)
- `web/src/lib/api/hooks/auth/useRevokeSession.ts` (name only)
- `web/src/lib/api/hooks/auth/useSessions.ts` (name only)
- `web/src/lib/api/hooks/auth/useUpdateSendPreferences.ts` (name only)

## web/src/lib/api/models/app (4)

- `web/src/lib/api/models/app/Folder.ts` (name only)
- `web/src/lib/api/models/app/Pagination.ts` (name only)
- `web/src/lib/api/models/app/Tag.ts` (name only)
- `web/src/lib/api/models/app/Timezone.ts` (name only)

## web/src/lib/api/models/app/admin (2)

- `web/src/lib/api/models/app/admin/Permission.ts` (name only)
- `web/src/lib/api/models/app/admin/Role.ts` (name only)

## web/src/lib/api/models/app/agency (1)

- `web/src/lib/api/models/app/agency/AgencyStore.ts` (name only)

## web/src/lib/api/models/app/analytics (11)

- `web/src/lib/api/models/app/analytics/AccountStatus.ts` (name only)
- `web/src/lib/api/models/app/analytics/CampaignAnalytics.ts` (name only)
- `web/src/lib/api/models/app/analytics/CampaignComparison.ts` (name only)
- `web/src/lib/api/models/app/analytics/DailyStats.ts` (name only)
- `web/src/lib/api/models/app/analytics/DashboardOverview.ts` (name only)
- `web/src/lib/api/models/app/analytics/Deliverability.ts` (name only)
- `web/src/lib/api/models/app/analytics/DirectMailAnalytics.ts` (name only)
- `web/src/lib/api/models/app/analytics/HourlyStats.ts` (name only)
- `web/src/lib/api/models/app/analytics/UsageOverview.ts` (name only)
- `web/src/lib/api/models/app/analytics/WarmupAnalytics.ts` (name only)
- `web/src/lib/api/models/app/analytics/WarmupPlacement.ts` (name only)

## web/src/lib/api/models/app/apikeys (2)

- `web/src/lib/api/models/app/apikeys/APIKeyAnalytics.ts` (name only)
- `web/src/lib/api/models/app/apikeys/APIPermission.ts` (name only)

## web/src/lib/api/models/app/campaigns (13)

- `web/src/lib/api/models/app/campaigns/ABVariant.ts` (name only)
- `web/src/lib/api/models/app/campaigns/Attachment.ts` (name only)
- `web/src/lib/api/models/app/campaigns/Campaign.test.ts` (name only)
- `web/src/lib/api/models/app/campaigns/Campaign.ts` (name only)
- `web/src/lib/api/models/app/campaigns/EmailImage.ts` (name only)
- `web/src/lib/api/models/app/campaigns/GetCampaigns.ts` (name only)
- `web/src/lib/api/models/app/campaigns/LeadTimezones.ts` (name only)
- `web/src/lib/api/models/app/campaigns/MiniCampaign.ts` (name only)
- `web/src/lib/api/models/app/campaigns/Preflight.ts` (name only)
- `web/src/lib/api/models/app/campaigns/Review.ts` (name only)
- `web/src/lib/api/models/app/campaigns/SendPlan.ts` (name only)
- `web/src/lib/api/models/app/campaigns/TemplateScore.ts` (name only)
- `web/src/lib/api/models/app/campaigns/WarmupPlacement.ts` (name only)

## web/src/lib/api/models/app/campaigns/sequences (3)

- `web/src/lib/api/models/app/campaigns/sequences/Action.ts` (name only)
- `web/src/lib/api/models/app/campaigns/sequences/Branching.ts` (name only)
- `web/src/lib/api/models/app/campaigns/sequences/Sequence.ts` (name only)

## web/src/lib/api/models/app/cliauth (1)

- `web/src/lib/api/models/app/cliauth/CLIAuth.ts` (name only)

## web/src/lib/api/models/app/cloudlink (1)

- `web/src/lib/api/models/app/cloudlink/CloudLink.ts` (name only)

## web/src/lib/api/models/app/contacts (16)

- `web/src/lib/api/models/app/contacts/AddContact.ts` (name only)
- `web/src/lib/api/models/app/contacts/BulkEditContacts.ts` (name only)
- `web/src/lib/api/models/app/contacts/BulkEditContactsField.ts` (name only)
- `web/src/lib/api/models/app/contacts/Contact.ts` (name only)
- `web/src/lib/api/models/app/contacts/ContactCampaignState.ts` (name only)
- `web/src/lib/api/models/app/contacts/ContactDetail.ts` (name only)
- `web/src/lib/api/models/app/contacts/ContactImport.ts` (name only)
- `web/src/lib/api/models/app/contacts/ContactSelection.ts` (name only)
- `web/src/lib/api/models/app/contacts/ContactTimelineEvent.ts` (name only)
- `web/src/lib/api/models/app/contacts/ContactUpdate.ts` (name only)
- `web/src/lib/api/models/app/contacts/MiniCategory.ts` (name only)
- `web/src/lib/api/models/app/contacts/Research.ts` (name only)
- `web/src/lib/api/models/app/contacts/SearchContacts.ts` (name only)
- `web/src/lib/api/models/app/contacts/SearchContactsFilter.ts` (name only)
- `web/src/lib/api/models/app/contacts/SearchContactsResult.ts` (name only)
- `web/src/lib/api/models/app/contacts/search-contacts.types.ts` (name only)

## web/src/lib/api/models/app/crm (13)

- `web/src/lib/api/models/app/crm/CRMProvider.ts` (name only)
- `web/src/lib/api/models/app/crm/CRMTask.ts` (name only)
- `web/src/lib/api/models/app/crm/ContactActivity.ts` (name only)
- `web/src/lib/api/models/app/crm/ContactNote.ts` (name only)
- `web/src/lib/api/models/app/crm/Deal.ts` (name only)
- `web/src/lib/api/models/app/crm/DealsSearchResult.ts` (name only)
- `web/src/lib/api/models/app/crm/DealsSummary.ts` (name only)
- `web/src/lib/api/models/app/crm/Pipeline.ts` (name only)
- `web/src/lib/api/models/app/crm/SearchDeals.ts` (name only)
- `web/src/lib/api/models/app/crm/SearchTasks.ts` (name only)
- `web/src/lib/api/models/app/crm/TaskSelection.ts` (name only)
- `web/src/lib/api/models/app/crm/TaskType.ts` (name only)
- `web/src/lib/api/models/app/crm/TasksSearchResult.ts` (name only)

## web/src/lib/api/models/app/dangerzone (2)

- `web/src/lib/api/models/app/dangerzone/DangerZoneStatus.ts` (name only)
- `web/src/lib/api/models/app/dangerzone/ScheduledDeletion.ts` (name only)

## web/src/lib/api/models/app/emails (17)

- `web/src/lib/api/models/app/emails/AddEmail.ts` (name only)
- `web/src/lib/api/models/app/emails/AuthCheck.ts` (name only)
- `web/src/lib/api/models/app/emails/ConnectLink.ts` (name only)
- `web/src/lib/api/models/app/emails/GetEmails.ts` (name only)
- `web/src/lib/api/models/app/emails/Inbox.ts` (name only)
- `web/src/lib/api/models/app/emails/MailboxAllowance.ts` (name only)
- `web/src/lib/api/models/app/emails/MailboxImport.ts` (name only)
- `web/src/lib/api/models/app/emails/MailboxOAuthApp.ts` (name only)
- `web/src/lib/api/models/app/emails/MailboxSources.ts` (name only)
- `web/src/lib/api/models/app/emails/PartnerMailbox.ts` (name only)
- `web/src/lib/api/models/app/emails/SendIdentity.ts` (name only)
- `web/src/lib/api/models/app/emails/SendingBehavior.ts` (name only)
- `web/src/lib/api/models/app/emails/SendingDomain.ts` (name only)
- `web/src/lib/api/models/app/emails/Service.ts` (name only)
- `web/src/lib/api/models/app/emails/SyncState.ts` (name only)
- `web/src/lib/api/models/app/emails/TrackingDomain.ts` (name only)
- `web/src/lib/api/models/app/emails/WarmupBanStatus.ts` (name only)

## web/src/lib/api/models/app/forms (4)

- `web/src/lib/api/models/app/forms/CampaignFormStats.ts` (name only)
- `web/src/lib/api/models/app/forms/Form.ts` (name only)
- `web/src/lib/api/models/app/forms/FormStats.ts` (name only)
- `web/src/lib/api/models/app/forms/FormsDomain.ts` (name only)

## web/src/lib/api/models/app/generation (2)

- `web/src/lib/api/models/app/generation/AIVariable.ts` (name only)
- `web/src/lib/api/models/app/generation/Write.ts` (name only)

## web/src/lib/api/models/app/inboxtag (1)

- `web/src/lib/api/models/app/inboxtag/InboxTagReview.ts` (name only)

## web/src/lib/api/models/app/integrations (6)

- `web/src/lib/api/models/app/integrations/Apollo.ts` (name only)
- `web/src/lib/api/models/app/integrations/Clay.ts` (name only)
- `web/src/lib/api/models/app/integrations/Community.ts` (name only)
- `web/src/lib/api/models/app/integrations/Integration.ts` (name only)
- `web/src/lib/api/models/app/integrations/Salesforce.ts` (name only)
- `web/src/lib/api/models/app/integrations/Slack.ts` (name only)

## web/src/lib/api/models/app/leads (1)

- `web/src/lib/api/models/app/leads/Lead.ts` (name only)

## web/src/lib/api/models/app/leadsync (1)

- `web/src/lib/api/models/app/leadsync/LeadSync.ts` (name only)

## web/src/lib/api/models/app/mcp (1)

- `web/src/lib/api/models/app/mcp/MCPServer.ts` (name only)

## web/src/lib/api/models/app/notifications (1)

- `web/src/lib/api/models/app/notifications/Notification.ts` (name only)

## web/src/lib/api/models/app/oauth (1)

- `web/src/lib/api/models/app/oauth/OAuthApp.ts` (name only)

## web/src/lib/api/models/app/organizations (9)

- `web/src/lib/api/models/app/organizations/Invitation.ts` (name only)
- `web/src/lib/api/models/app/organizations/InvitationPreview.ts` (name only)
- `web/src/lib/api/models/app/organizations/LimitIncreaseRequest.ts` (name only)
- `web/src/lib/api/models/app/organizations/MemberAccess.ts` (name only)
- `web/src/lib/api/models/app/organizations/OrgRisk.ts` (name only)
- `web/src/lib/api/models/app/organizations/Organization.ts` (name only)
- `web/src/lib/api/models/app/organizations/OrganizationLimits.ts` (name only)
- `web/src/lib/api/models/app/organizations/OrganizationMember.ts` (name only)
- `web/src/lib/api/models/app/organizations/OrganizationRole.ts` (name only)

## web/src/lib/api/models/app/orgtransfer (1)

- `web/src/lib/api/models/app/orgtransfer/OrgTransfer.ts` (name only)

## web/src/lib/api/models/app/outreach (2)

- `web/src/lib/api/models/app/outreach/OutreachSettings.ts` (name only)
- `web/src/lib/api/models/app/outreach/warmupTags.test.ts` (name only)

## web/src/lib/api/models/app/placement (1)

- `web/src/lib/api/models/app/placement/Placement.ts` (name only)

## web/src/lib/api/models/app/reports (1)

- `web/src/lib/api/models/app/reports/ClientReport.ts` (name only)

## web/src/lib/api/models/app/segments (1)

- `web/src/lib/api/models/app/segments/Segment.ts` (name only)

## web/src/lib/api/models/app/skills (1)

- `web/src/lib/api/models/app/skills/Skill.ts` (name only)

## web/src/lib/api/models/app/social (1)

- `web/src/lib/api/models/app/social/Social.ts` (name only)

## web/src/lib/api/models/app/socket (1)

- `web/src/lib/api/models/app/socket/GetSocket.ts` (name only)

## web/src/lib/api/models/app/store (1)

- `web/src/lib/api/models/app/store/Store.ts` (name only)

## web/src/lib/api/models/app/subscription (9)

- `web/src/lib/api/models/app/subscription/Credits.ts` (name only)
- `web/src/lib/api/models/app/subscription/DiscountPreview.ts` (name only)
- `web/src/lib/api/models/app/subscription/DiscountRedemption.ts` (name only)
- `web/src/lib/api/models/app/subscription/FeatureStatus.ts` (name only)
- `web/src/lib/api/models/app/subscription/Plan.ts` (name only)
- `web/src/lib/api/models/app/subscription/PlanOffer.ts` (name only)
- `web/src/lib/api/models/app/subscription/Subscription.ts` (name only)
- `web/src/lib/api/models/app/subscription/SubscriptionLimits.ts` (name only)
- `web/src/lib/api/models/app/subscription/TrialStatus.ts` (name only)

## web/src/lib/api/models/app/suppressions (1)

- `web/src/lib/api/models/app/suppressions/Suppression.ts` (name only)

## web/src/lib/api/models/app/teams (1)

- `web/src/lib/api/models/app/teams/Team.ts` (name only)

## web/src/lib/api/models/app/templates (1)

- `web/src/lib/api/models/app/templates/Template.ts` (name only)

## web/src/lib/api/models/app/toolmigrate (1)

- `web/src/lib/api/models/app/toolmigrate/ToolMigration.ts` (name only)

## web/src/lib/api/models/app/unibox (7)

- `web/src/lib/api/models/app/unibox/Compose.ts` (name only)
- `web/src/lib/api/models/app/unibox/UniboxEmail.ts` (name only)
- `web/src/lib/api/models/app/unibox/UniboxOverview.ts` (name only)
- `web/src/lib/api/models/app/unibox/UniboxScheduled.ts` (name only)
- `web/src/lib/api/models/app/unibox/UniboxSearch.ts` (name only)
- `web/src/lib/api/models/app/unibox/UniboxThread.ts` (name only)
- `web/src/lib/api/models/app/unibox/UnseenCount.ts` (name only)

## web/src/lib/api/models/app/views (1)

- `web/src/lib/api/models/app/views/ViewPreferences.ts` (name only)

## web/src/lib/api/models/app/webhooks (1)

- `web/src/lib/api/models/app/webhooks/Webhook.ts` (name only)

## web/src/lib/api/models/app/websitetracking (1)

- `web/src/lib/api/models/app/websitetracking/WebsiteTrackingSettings.ts` (name only)

## web/src/lib/api/models/app/workspaceCopy (1)

- `web/src/lib/api/models/app/workspaceCopy/WorkspaceCopy.ts` (name only)

## web/src/lib/api/models/auth (20)

- `web/src/lib/api/models/auth/ActiveSession.ts` (name only)
- `web/src/lib/api/models/auth/AuthConfig.ts` (name only)
- `web/src/lib/api/models/auth/InstanceUpdate.ts` (name only)
- `web/src/lib/api/models/auth/InstanceVersion.ts` (name only)
- `web/src/lib/api/models/auth/LinkedIdentity.ts` (name only)
- `web/src/lib/api/models/auth/Login.ts` (name only)
- `web/src/lib/api/models/auth/LoginConfirm.ts` (name only)
- `web/src/lib/api/models/auth/LoginResult.ts` (name only)
- `web/src/lib/api/models/auth/Passkey.ts` (name only)
- `web/src/lib/api/models/auth/PasskeyLoginBegin.ts` (name only)
- `web/src/lib/api/models/auth/PasskeyRegisterBegin.ts` (name only)
- `web/src/lib/api/models/auth/ReauthMethods.ts` (name only)
- `web/src/lib/api/models/auth/RefreshToken.ts` (name only)
- `web/src/lib/api/models/auth/Register.ts` (name only)
- `web/src/lib/api/models/auth/RegisterConfirm.ts` (name only)
- `web/src/lib/api/models/auth/ResetPassword.ts` (name only)
- `web/src/lib/api/models/auth/ResetPasswordConfirm.ts` (name only)
- `web/src/lib/api/models/auth/Session.ts` (name only)
- `web/src/lib/api/models/auth/Token.ts` (name only)
- `web/src/lib/api/models/auth/User.ts` (name only)

## web/src/lib/buy (13)

- `web/src/lib/buy/addresses.test.ts` (name only)
- `web/src/lib/buy/approval.test.ts` (name only)
- `web/src/lib/buy/checkout.test.ts` (name only)
- `web/src/lib/buy/connection.test.ts` (name only)
- `web/src/lib/buy/errors.test.ts` (name only)
- `web/src/lib/buy/money.test.ts` (name only)
- `web/src/lib/buy/motion.ts` (name only)
- `web/src/lib/buy/patterns.test.ts` (name only)
- `web/src/lib/buy/photo.test.ts` (name only)
- `web/src/lib/buy/purchased.test.ts` (name only)
- `web/src/lib/buy/registrant.test.ts` (name only)
- `web/src/lib/buy/resume.test.ts` (name only)
- `web/src/lib/buy/track.test.ts` (name only)

## web/src/lib/errors (2)

- `web/src/lib/errors/message.test.ts` (name only)
- `web/src/lib/errors/message.ts` (name only)

## web/src/lib/helper (24)

- `web/src/lib/helper/buildError.test.ts` (name only)
- `web/src/lib/helper/buildError.ts` (name only)
- `web/src/lib/helper/clippedTitle.test.ts` (name only)
- `web/src/lib/helper/clippedTitle.ts` (name only)
- `web/src/lib/helper/dueDate.ts` (name only)
- `web/src/lib/helper/emailAddress.test.ts` (name only)
- `web/src/lib/helper/emailAddress.ts` (name only)
- `web/src/lib/helper/formatBytes.ts` (name only)
- `web/src/lib/helper/getToken.ts` (name only)
- `web/src/lib/helper/guardrail.ts` (name only)
- `web/src/lib/helper/isExpired.ts` (name only)
- `web/src/lib/helper/nextSlot.test.ts` (name only)
- `web/src/lib/helper/nextSlot.ts` (name only)
- `web/src/lib/helper/reviveDates.test.ts` (name only)
- `web/src/lib/helper/reviveDates.ts` (name only)
- `web/src/lib/helper/rowSelection.test.ts` (name only)
- `web/src/lib/helper/rowSelection.ts` (name only)
- `web/src/lib/helper/safeNext.test.ts` (name only)
- `web/src/lib/helper/safeNext.ts` (name only)
- `web/src/lib/helper/serializeDates.ts` (name only)
- `web/src/lib/helper/setToken.ts` (name only)
- `web/src/lib/helper/shareDeep.test.ts` (name only)
- `web/src/lib/helper/shareDeep.ts` (name only)
- `web/src/lib/helper/timeAgo.ts` (name only)

## web/src/lib/integrations (3)

- `web/src/lib/integrations/freshInboundUrl.ts` (name only)
- `web/src/lib/integrations/oauthPopup.test.ts` (name only)
- `web/src/lib/integrations/oauthPopup.ts` (name only)

## web/src/lib/realtime (4)

- `web/src/lib/realtime/campaignDeleted.ts` (name only)
- `web/src/lib/realtime/refreshCoalescer.test.ts` (name only)
- `web/src/lib/realtime/refreshCoalescer.ts` (name only)
- `web/src/lib/realtime/selfActivity.ts` (name only)

## web/src/lib/social (2)

- `web/src/lib/social/channels.ts` (name only)
- `web/src/lib/social/errors.ts` (name only)

## web/src/lib/socket/models (3)

- `web/src/lib/socket/models/ChatMessage.ts` (name only)
- `web/src/lib/socket/models/ServerMessage.ts` (name only)
- `web/src/lib/socket/models/SocketProviderProps.ts` (name only)

## web/src/lib/unibox (12)

- `web/src/lib/unibox/messageDetails.test.ts` (name only)
- `web/src/lib/unibox/messageDetails.ts` (name only)
- `web/src/lib/unibox/replyDraft.test.ts` (name only)
- `web/src/lib/unibox/replyDraft.ts` (name only)
- `web/src/lib/unibox/replyInbox.test.ts` (name only)
- `web/src/lib/unibox/replyInbox.ts` (name only)
- `web/src/lib/unibox/rowMotion.ts` (name only)
- `web/src/lib/unibox/snooze.ts` (name only)
- `web/src/lib/unibox/tagMeanings.test.ts` (name only)
- `web/src/lib/unibox/tagMeanings.ts` (name only)
- `web/src/lib/unibox/useReplyDraft.ts` (name only)
- `web/src/lib/unibox/views.ts` (name only)

## web/src/stores (3)

- `web/src/stores/index.ts` (name only)
- `web/src/stores/useAppStore.test.ts` (name only)
- `web/src/stores/useAppStore.ts` (name only)

## web/src/stores/slices (13)

- `web/src/stores/slices/agentSlice.ts` (name only)
- `web/src/stores/slices/analyticsSlice.ts` (name only)
- `web/src/stores/slices/apiKeysSlice.ts` (name only)
- `web/src/stores/slices/crmSlice.ts` (name only)
- `web/src/stores/slices/dataSlice.ts` (name only)
- `web/src/stores/slices/organizationSlice.ts` (name only)
- `web/src/stores/slices/presenceSlice.ts` (name only)
- `web/src/stores/slices/realtimeSlice.ts` (name only)
- `web/src/stores/slices/shortcutSlice.ts` (name only)
- `web/src/stores/slices/subscriptionSlice.ts` (name only)
- `web/src/stores/slices/uiSlice.ts` (name only)
- `web/src/stores/slices/uniboxSlice.ts` (name only)
- `web/src/stores/slices/userSlice.ts` (name only)

## web/src/test (1)

- `web/src/test/routerHarness.tsx` (name only)

## Old brand name hits

Lines in `docs/port-map` containing the old product name (case-insensitive). The ledgers quote Go identifiers verbatim, so these are expected. Not rewritten.

- `./ledger/go-001-003.md`: 41 lines
- `./ledger/go-013-015.md`: 1 lines
- `./ledger/go-058-060.md`: 1 lines
- `./ledger/repo-001-002.md`: 1 lines
- `./ledger/ui-010-012.md`: 6 lines
- Other files in `docs/port-map`: 0 lines
