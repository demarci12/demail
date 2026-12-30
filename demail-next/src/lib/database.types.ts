// Hand-written to match supabase/migrations. Regenerate with `supabase gen types typescript` when a database is available.
export type ReplyIntent = "interested" | "meeting" | "question" | "not_interested" | "unsubscribe" | "out_of_office" | "referral" | "other";
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type MeetingStatus = "booked" | "rescheduled" | "canceled" | "completed" | "no_show";
export type BookingProvider = "cal" | "calendly";
export type Database = {
  public: {
    Tables: {
      campaign_dispatch_control: {
        Row: { singleton: boolean; held: boolean };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      pilot_feedback: {
        Row: { id: string; organization_id: string; order_id: string; actor: string | null; answer: string; created_at: string };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      outreach_orders: {
        Row: {
          id: string;
          organization_id: string;
          requested_by: string | null;
          created_at: string;
          amount_usd: number;
          days: number;
          status: "requested" | "invoiced" | "paid" | "cancelled" | "closed";
          paid_at: string | null;
        };
        Insert: { organization_id: string };
        Update: { status?: string; paid_at?: string | null };
        Relationships: [];
      };
      organizations: {
        Row: {
          id: string;
          name: string;
          created_by: string | null;
          created_at: string;
          updated_at: string;
          is_agency: boolean;
          agency_id: string | null;
        };
        Insert: {
          id?: string;
          name: string;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          is_agency?: boolean;
          agency_id?: string | null;
        };
        Update: {
          id?: string;
          name?: string;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          is_agency?: boolean;
          agency_id?: string | null;
        };
        Relationships: [];
      };
      organization_members: {
        Row: {
          organization_id: string;
          user_id: string;
          role: Database['public']['Enums']['member_role'];
          created_at: string;
        };
        Insert: {
          organization_id: string;
          user_id: string;
          role?: Database['public']['Enums']['member_role'];
          created_at?: string;
        };
        Update: {
          organization_id?: string;
          user_id?: string;
          role?: Database['public']['Enums']['member_role'];
          created_at?: string;
        };
        Relationships: [];
      };
      invitations: {
        Row: {
          id: string;
          organization_id: string;
          email: string;
          role: Database['public']['Enums']['member_role'];
          token_hash: string;
          invited_by: string | null;
          expires_at: string;
          accepted_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          email: string;
          role?: Database['public']['Enums']['member_role'];
          token_hash: string;
          invited_by?: string | null;
          expires_at: string;
          accepted_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          email?: string;
          role?: Database['public']['Enums']['member_role'];
          token_hash?: string;
          invited_by?: string | null;
          expires_at?: string;
          accepted_at?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      contacts: {
        Row: {
          id: string;
          organization_id: string;
          email: string;
          first_name: string | null;
          last_name: string | null;
          company: string | null;
          phone: string | null;
          timezone: string | null;
          timezone_guess: string | null;
          custom_fields: Json;
          import_origin: Json | null;
          subscribed: boolean;
          created_by: string | null;
          created_at: string;
          updated_at: string;
          verify_status: string | null;
          verify_reason: string | null;
          verify_suggestion: string | null;
          verify_flags: string[];
          verified_at: string | null;
          consensus_status: string | null;
          consensus_votes: number | null;
          consensus_catch_all: boolean;
          consensus_at: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          email: string;
          first_name?: string | null;
          last_name?: string | null;
          company?: string | null;
          phone?: string | null;
          timezone?: string | null;
          custom_fields?: Json;
          import_origin?: Json | null;
          subscribed?: boolean;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          verify_status?: string | null;
          verify_reason?: string | null;
          verify_suggestion?: string | null;
          verify_flags?: string[];
          verified_at?: string | null;
          consensus_status?: string | null;
          consensus_votes?: number | null;
          consensus_catch_all?: boolean;
          consensus_at?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          email?: string;
          first_name?: string | null;
          last_name?: string | null;
          company?: string | null;
          phone?: string | null;
          timezone?: string | null;
          custom_fields?: Json;
          import_origin?: Json | null;
          subscribed?: boolean;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          verify_status?: string | null;
          verify_reason?: string | null;
          verify_suggestion?: string | null;
          verify_flags?: string[];
          verified_at?: string | null;
          consensus_status?: string | null;
          consensus_votes?: number | null;
          consensus_catch_all?: boolean;
          consensus_at?: string | null;
        };
        Relationships: [];
      };
      cron_heartbeats: {
        Row: { job: string; last_run_at: string; last_ok_at: string | null; last_ok: boolean; last_ms: number | null; runs: number };
        Insert: { job: string; last_run_at?: string; last_ok_at?: string | null; last_ok?: boolean; last_ms?: number | null; runs?: number };
        Update: { job?: string; last_run_at?: string; last_ok_at?: string | null; last_ok?: boolean; last_ms?: number | null; runs?: number };
        Relationships: [];
      };
      email_templates: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          category: string | null;
          subject: string;
          body_plain: string;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          category?: string | null;
          subject: string;
          body_plain: string;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          name?: string;
          category?: string | null;
          subject?: string;
          body_plain?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      pipelines: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          position: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          position?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          name?: string;
          position?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      pipeline_stages: {
        Row: {
          id: string;
          organization_id: string;
          pipeline_id: string;
          name: string;
          color: string;
          position: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          pipeline_id: string;
          name: string;
          color?: string;
          position?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          pipeline_id?: string;
          name?: string;
          color?: string;
          position?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      deals: {
        Row: {
          id: string;
          organization_id: string;
          pipeline_id: string;
          stage_id: string;
          contact_id: string | null;
          campaign_id: string | null;
          thread_id: string | null;
          name: string;
          value: number | null;
          currency: string;
          status: "open" | "won" | "lost";
          expected_close_date: string | null;
          won_at: string | null;
          lost_at: string | null;
          lost_reason: string | null;
          notes: string | null;
          owner_id: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          pipeline_id: string;
          stage_id: string;
          contact_id?: string | null;
          campaign_id?: string | null;
          thread_id?: string | null;
          name: string;
          value?: number | null;
          currency?: string;
          status?: "open" | "won" | "lost";
          expected_close_date?: string | null;
          won_at?: string | null;
          lost_at?: string | null;
          lost_reason?: string | null;
          notes?: string | null;
          owner_id?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          pipeline_id?: string;
          stage_id?: string;
          contact_id?: string | null;
          campaign_id?: string | null;
          thread_id?: string | null;
          name?: string;
          value?: number | null;
          currency?: string;
          status?: "open" | "won" | "lost";
          expected_close_date?: string | null;
          won_at?: string | null;
          lost_at?: string | null;
          lost_reason?: string | null;
          notes?: string | null;
          owner_id?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      deal_tasks: {
        Row: {
          id: string;
          organization_id: string;
          deal_id: string;
          title: string;
          due_at: string | null;
          done_at: string | null;
          assigned_to: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          deal_id: string;
          title: string;
          due_at?: string | null;
          done_at?: string | null;
          assigned_to?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          deal_id?: string;
          title?: string;
          due_at?: string | null;
          done_at?: string | null;
          assigned_to?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      booking_integrations: {
        Row: {
          id: string; organization_id: string; provider: BookingProvider; token: string; signing_secret: string; enabled: boolean;
          last_event_at: string | null; created_by: string | null; created_at: string; updated_at: string;
        };
        Insert: {
          id?: string; organization_id: string; provider: BookingProvider; token: string; signing_secret: string; enabled?: boolean;
          last_event_at?: string | null; created_by?: string | null; created_at?: string; updated_at?: string;
        };
        Update: { token?: string; signing_secret?: string; enabled?: boolean; last_event_at?: string | null };
        Relationships: [];
      };
      meetings: {
        Row: {
          id: string; organization_id: string; source: "manual" | "calendly" | "calcom"; external_event_id: string | null; title: string;
          starts_at: string; ends_at: string | null; status: MeetingStatus; invitee_email: string | null; invitee_name: string | null;
          join_url: string | null; location: string | null; notes: string | null; canceled_reason: string | null;
          contact_id: string | null; campaign_id: string | null; deal_id: string | null; thread_id: string | null;
          created_by: string | null; created_at: string; updated_at: string;
        };
        Insert: {
          id?: string; organization_id: string; source?: "manual" | "calendly" | "calcom"; external_event_id?: string | null; title: string;
          starts_at: string; ends_at?: string | null; status?: MeetingStatus; invitee_email?: string | null; invitee_name?: string | null;
          join_url?: string | null; location?: string | null; notes?: string | null; canceled_reason?: string | null;
          contact_id?: string | null; campaign_id?: string | null; deal_id?: string | null; thread_id?: string | null;
          created_by?: string | null; created_at?: string; updated_at?: string;
        };
        Update: {
          external_event_id?: string | null; title?: string; starts_at?: string; ends_at?: string | null; status?: MeetingStatus; invitee_email?: string | null; invitee_name?: string | null;
          join_url?: string | null; location?: string | null; notes?: string | null; canceled_reason?: string | null;
          contact_id?: string | null; campaign_id?: string | null; deal_id?: string | null; thread_id?: string | null;
        };
        Relationships: [];
      };
      advisor_dismissals: {
        Row: { id: string; organization_id: string; rule: string; subject: string; severity: "critical" | "high" | "medium"; hidden_until: string | null; created_by: string | null; created_at: string };
        Insert: { id?: string; organization_id: string; rule: string; subject: string; severity: "critical" | "high" | "medium"; hidden_until?: string | null; created_by?: string | null; created_at?: string };
        Update: { severity?: "critical" | "high" | "medium"; hidden_until?: string | null; created_by?: string | null; created_at?: string };
        Relationships: [];
      };
      suppressed_domains: {
        Row: { id: string; organization_id: string; domain: string; reason: string | null; source: string; created_at: string };
        Insert: { id?: string; organization_id: string; domain: string; reason?: string | null; source?: string; created_at?: string };
        Update: { reason?: string | null };
        Relationships: [];
      };
      contact_research: {
        Row: { contact_id: string; organization_id: string; status: "queued" | "running" | "done" | "nothing_found" | "failed"; reason: string | null; language: "en" | "hu"; website: string | null; summary: string | null; summary_url: string | null; facts: Json; opening_line: string | null; opening_url: string | null; requested_by: string | null; requested_at: string; finished_at: string | null; attempts: number; next_attempt_at: string; lease_token: string | null; lease_until: string | null };
        Insert: { contact_id: string; organization_id: string };
        Update: { status?: "queued" | "running" | "done" | "nothing_found" | "failed"; reason?: string | null; website?: string | null; summary?: string | null; summary_url?: string | null; facts?: Json; opening_line?: string | null; opening_url?: string | null; finished_at?: string | null; attempts?: number; next_attempt_at?: string; lease_token?: string | null; lease_until?: string | null };
        Relationships: [];
      };
      contact_research_usage: {
        Row: { organization_id: string; day: string; contacts: number };
        Insert: { organization_id: string; day: string; contacts?: number };
        Update: { contacts?: number };
        Relationships: [];
      };
      tool_migrations: {
        Row: { id: string; organization_id: string; provider: string; status: string; options: Json; preview: Json; progress: Json; counts: Json; error: string | null; attempts: number; next_run_at: string; lease_token: string | null; lease_until: string | null; created_by: string | null; created_at: string; started_at: string | null; finished_at: string | null; updated_at: string };
        Insert: { id?: string; organization_id: string; provider: string; status?: string; created_by?: string | null };
        Update: { status?: string; options?: Json; preview?: Json; progress?: Json; counts?: Json; error?: string | null; attempts?: number; next_run_at?: string; lease_token?: string | null; lease_until?: string | null; started_at?: string | null; finished_at?: string | null };
        Relationships: [];
      };
      tool_migration_campaigns: {
        Row: { id: string; organization_id: string; migration_id: string; provider: string; source_id: string; campaign_id: string | null; name: string; senders: string[]; notes: Json; created_at: string };
        Insert: { id?: string; organization_id: string; migration_id: string; provider: string; source_id: string; campaign_id?: string | null; name: string; senders?: string[]; notes?: Json };
        Update: { campaign_id?: string | null; name?: string; senders?: string[]; notes?: Json };
        Relationships: [];
      };
      tool_migration_leads: {
        Row: { migration_id: string; organization_id: string; email: string; source_id: string; steps: number; replied: boolean; bounced: boolean; unsubscribed: boolean; held: boolean };
        Insert: { migration_id: string; organization_id: string; email: string; source_id: string; steps?: number; replied?: boolean; bounced?: boolean; unsubscribed?: boolean; held?: boolean };
        Update: { held?: boolean };
        Relationships: [];
      };
      slack_connections: {
        Row: { organization_id: string; url_sealed: string; events: ("reply" | "interested" | "meeting" | "mailbox" | "campaign" | "deal" | "form")[]; locale: "en" | "hu"; status: "active" | "revoked"; last_error: string | null; last_posted_at: string | null; paused_until: string | null; lease_token: string | null; lease_until: string | null; created_by: string | null; created_at: string; updated_at: string };
        Insert: { organization_id: string; url_sealed: string; events: ("reply" | "interested" | "meeting" | "mailbox" | "campaign" | "deal" | "form")[]; locale?: "en" | "hu"; created_by?: string | null };
        Update: { url_sealed?: string; events?: ("reply" | "interested" | "meeting" | "mailbox" | "campaign" | "deal" | "form")[]; locale?: "en" | "hu"; status?: "active" | "revoked"; last_error?: string | null; last_posted_at?: string | null; paused_until?: string | null; lease_token?: string | null; lease_until?: string | null };
        Relationships: [];
      };
      slack_deliveries: {
        Row: { id: string; organization_id: string; event: "reply" | "interested" | "meeting" | "mailbox" | "campaign" | "deal" | "form"; dedupe_key: string; params: Json; link: string; status: "pending" | "sending" | "sent" | "failed"; attempts: number; next_attempt_at: string; lease_token: string | null; started_at: string | null; last_error: string | null; created_at: string; sent_at: string | null };
        Insert: { id?: string; organization_id: string; event: "reply" | "interested" | "meeting" | "mailbox" | "campaign" | "deal" | "form"; dedupe_key: string; params?: Json; link: string };
        Update: { status?: "pending" | "sending" | "sent" | "failed"; last_error?: string | null };
        Relationships: [];
      };
      placement_tests: {
        Row: { id: string; organization_id: string; sender_mailbox_id: string; token: string; subject: string; created_by: string | null; created_at: string };
        Insert: { id?: string; organization_id: string; sender_mailbox_id: string; token: string; subject: string; created_by?: string | null; created_at?: string };
        Update: { subject?: string };
        Relationships: [];
      };
      placement_test_results: {
        Row: { id: string; organization_id: string; test_id: string; recipient_mailbox_id: string; recipient_provider: "google" | "microsoft" | "other"; status: "sending" | "sent" | "failed"; error: string | null; rfc_message_id: string | null; sent_at: string | null; placement: "inbox" | "spam" | "other" | null; placed_at: string | null; created_at: string };
        Insert: { id?: string; organization_id: string; test_id: string; recipient_mailbox_id: string; recipient_provider: "google" | "microsoft" | "other"; status?: "sending" | "sent" | "failed"; error?: string | null; rfc_message_id?: string | null; sent_at?: string | null; placement?: "inbox" | "spam" | "other" | null; placed_at?: string | null; created_at?: string };
        Update: { status?: "sending" | "sent" | "failed"; error?: string | null; rfc_message_id?: string | null; sent_at?: string | null; placement?: "inbox" | "spam" | "other" | null; placed_at?: string | null };
        Relationships: [];
      };
      report_links: {
        Row: { id: string; organization_id: string; campaign_id: string | null; token: string; title: string; created_by: string | null; expires_at: string | null; revoked_at: string | null; created_at: string };
        Insert: { id?: string; organization_id: string; campaign_id?: string | null; token: string; title: string; created_by?: string | null; expires_at?: string | null; revoked_at?: string | null; created_at?: string };
        Update: { revoked_at?: string | null };
        Relationships: [];
      };
      notifications: {
        Row: { id: string; user_id: string; organization_id: string; category: "reply" | "mailbox" | "campaign" | "deal" | "form"; params: Json; link: string; group_key: string | null; count: number; read_at: string | null; created_at: string; updated_at: string };
        Insert: { id?: string; user_id: string; organization_id: string; category: "reply" | "mailbox" | "campaign" | "deal" | "form"; params?: Json; link: string; group_key?: string | null; count?: number; read_at?: string | null; created_at?: string; updated_at?: string };
        Update: { read_at?: string | null };
        Relationships: [];
      };
      notification_settings: {
        Row: { user_id: string; muted: string[]; updated_at: string };
        Insert: { user_id?: string; muted?: string[]; updated_at?: string };
        Update: { muted?: string[]; updated_at?: string };
        Relationships: [];
      };
      segments: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          rules: Json;
          campaign_id: string | null;
          live: boolean;
          last_synced_at: string | null;
          last_enrolled: number;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          rules?: Json;
          campaign_id?: string | null;
          live?: boolean;
          last_synced_at?: string | null;
          last_enrolled?: number;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          name?: string;
          rules?: Json;
          campaign_id?: string | null;
          live?: boolean;
          last_synced_at?: string | null;
          last_enrolled?: number;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      labels: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          color: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          color?: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          name?: string;
          color?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      contact_labels: {
        Row: {
          contact_id: string;
          label_id: string;
          organization_id: string;
        };
        Insert: {
          contact_id: string;
          label_id: string;
          organization_id: string;
        };
        Update: {
          contact_id?: string;
          label_id?: string;
          organization_id?: string;
        };
        Relationships: [];
      };
      recipient_hosts: {
        Row: {
          domain: string;
          esp: string;
          checked_at: string;
        };
        Insert: {
          domain: string;
          esp: string;
          checked_at?: string;
        };
        Update: {
          domain?: string;
          esp?: string;
          checked_at?: string;
        };
        Relationships: [];
      };
      mailboxes: {
        Row: {
          id: string;
          organization_id: string;
          email: string;
          from_name: string;
          reply_to: string | null;
          provider: 'resend' | 'google' | 'microsoft' | 'smtp';
          status: Database['public']['Enums']['mailbox_status'];
          daily_limit: number;
          min_gap_seconds: number;
          signature_plain: string | null;
          signature_html: string | null;
          timezone: string;
          created_by: string | null;
          created_at: string;
          updated_at: string;
          last_synced_at: string | null;
          last_error: string | null;
          provider_account_id: string | null;
          warmup_enabled: boolean;
          warmup_started_at: string | null;
          warmup_disabled_at: string | null;
          warmup_start: string;
          warmup_end: string;
          warmup_filter_tag_enabled: boolean;
          warmup_filter_tag: string | null;
          warmup_language: string;
          ramp_enabled: boolean;
          ramp_start: number;
          ramp_step: number;
          ramp_started_at: string | null;
          send_days: number;
          send_end: string;
          send_start: string;
          send_window_enabled: boolean;
        };
        Insert: {
          id?: string;
          organization_id: string;
          email: string;
          from_name?: string;
          reply_to?: string | null;
          provider?: 'resend' | 'google' | 'microsoft' | 'smtp';
          status?: Database['public']['Enums']['mailbox_status'];
          daily_limit?: number;
          min_gap_seconds?: number;
          signature_plain?: string | null;
          signature_html?: string | null;
          timezone?: string;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          last_synced_at?: string | null;
          last_error?: string | null;
          provider_account_id?: string | null;
          warmup_enabled?: boolean;
          warmup_started_at?: string | null;
          warmup_disabled_at?: string | null;
          warmup_start?: string;
          warmup_end?: string;
          warmup_filter_tag_enabled?: boolean;
          warmup_filter_tag?: string | null;
          warmup_language?: string;
          ramp_enabled?: boolean;
          ramp_start?: number;
          ramp_step?: number;
          ramp_started_at?: string | null;
          send_days?: number;
          send_end?: string;
          send_start?: string;
          send_window_enabled?: boolean;
        };
        Update: {
          id?: string;
          organization_id?: string;
          email?: string;
          from_name?: string;
          reply_to?: string | null;
          provider?: 'resend' | 'google' | 'microsoft' | 'smtp';
          status?: Database['public']['Enums']['mailbox_status'];
          daily_limit?: number;
          min_gap_seconds?: number;
          signature_plain?: string | null;
          signature_html?: string | null;
          timezone?: string;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          last_synced_at?: string | null;
          last_error?: string | null;
          provider_account_id?: string | null;
          warmup_enabled?: boolean;
          warmup_started_at?: string | null;
          warmup_disabled_at?: string | null;
          warmup_start?: string;
          warmup_end?: string;
          warmup_filter_tag_enabled?: boolean;
          warmup_filter_tag?: string | null;
          warmup_language?: string;
          ramp_enabled?: boolean;
          ramp_start?: number;
          ramp_step?: number;
          ramp_started_at?: string | null;
          send_days?: number;
          send_end?: string;
          send_start?: string;
          send_window_enabled?: boolean;
        };
        Relationships: [];
      };
      campaigns: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          status: Database['public']['Enums']['campaign_status'];
          stop_on_reply: boolean;
          daily_limit: number | null;
          timezone: string;
          send_days: number;
          send_start: string;
          send_end: string;
          unsubscribe_header: boolean;
          track_opens: boolean;
          track_clicks: boolean;
          skip_holidays: boolean;
          esp_matching: boolean;
          lead_local_time: boolean;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          status?: Database['public']['Enums']['campaign_status'];
          stop_on_reply?: boolean;
          daily_limit?: number | null;
          timezone?: string;
          send_days?: number;
          send_start?: string;
          send_end?: string;
          unsubscribe_header?: boolean;
          track_opens?: boolean;
          track_clicks?: boolean;
          skip_holidays?: boolean;
          esp_matching?: boolean;
          lead_local_time?: boolean;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          name?: string;
          status?: Database['public']['Enums']['campaign_status'];
          stop_on_reply?: boolean;
          daily_limit?: number | null;
          timezone?: string;
          send_days?: number;
          send_start?: string;
          send_end?: string;
          unsubscribe_header?: boolean;
          track_opens?: boolean;
          track_clicks?: boolean;
          skip_holidays?: boolean;
          esp_matching?: boolean;
          lead_local_time?: boolean;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      campaign_steps: {
        Row: {
          id: string;
          campaign_id: string;
          organization_id: string;
          position: number;
          type: Database['public']['Enums']['step_type'];
          name: string | null;
          subject: string | null;
          body_plain: string | null;
          body_html: string | null;
          wait_seconds: number | null;
          branch_condition: string | null;
          branch_tracker_id: string | null;
          branch_path: string | null;
          yes_action: string | null;
          yes_step_id: string | null;
          no_action: string | null;
          no_step_id: string | null;
          promote_winner: boolean;
          promote_min_sample: number;
          promoted_label: string | null;
          promoted_at: string | null;
          promotion_decision: Json | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          campaign_id: string;
          organization_id: string;
          position: number;
          type: Database['public']['Enums']['step_type'];
          name?: string | null;
          subject?: string | null;
          body_plain?: string | null;
          body_html?: string | null;
          wait_seconds?: number | null;
          branch_condition?: string | null;
          branch_tracker_id?: string | null;
          branch_path?: string | null;
          yes_action?: string | null;
          yes_step_id?: string | null;
          no_action?: string | null;
          no_step_id?: string | null;
          promote_winner?: boolean;
          promote_min_sample?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          campaign_id?: string;
          organization_id?: string;
          position?: number;
          type?: Database['public']['Enums']['step_type'];
          name?: string | null;
          subject?: string | null;
          body_plain?: string | null;
          body_html?: string | null;
          wait_seconds?: number | null;
          branch_condition?: string | null;
          branch_tracker_id?: string | null;
          branch_path?: string | null;
          yes_action?: string | null;
          yes_step_id?: string | null;
          no_action?: string | null;
          no_step_id?: string | null;
          promote_winner?: boolean;
          promote_min_sample?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      campaign_branch_results: {
        Row: {
          enrollment_id: string;
          step_id: string;
          organization_id: string;
          campaign_id: string;
          outcome: boolean;
          decided_at: string;
        };
        Insert: {
          enrollment_id: string;
          step_id: string;
          organization_id: string;
          campaign_id: string;
          outcome: boolean;
          decided_at?: string;
        };
        Update: {
          enrollment_id?: string;
          step_id?: string;
          organization_id?: string;
          campaign_id?: string;
          outcome?: boolean;
          decided_at?: string;
        };
        Relationships: [];
      };
      campaign_rules: {
        Row: {
          id: string;
          organization_id: string;
          campaign_id: string;
          name: string;
          trigger: string;
          intents: string[];
          url_contains: string | null;
          target_campaign_id: string | null;
          target_step_id: string | null;
          enabled: boolean;
          enabled_at: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          campaign_id: string;
          name: string;
          trigger: string;
          intents?: string[];
          url_contains?: string | null;
          target_campaign_id?: string | null;
          target_step_id?: string | null;
          enabled?: boolean;
        };
        Update: {
          name?: string;
          intents?: string[];
          url_contains?: string | null;
          enabled?: boolean;
        };
        Relationships: [];
      };
      campaign_rule_moves: {
        Row: {
          id: string;
          organization_id: string;
          rule_id: string;
          contact_id: string;
          from_campaign_id: string;
          outcome: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          rule_id: string;
          contact_id: string;
          from_campaign_id: string;
          outcome: string;
          created_at?: string;
        };
        Update: {
          outcome?: string;
        };
        Relationships: [];
      };
      campaign_step_variants: {
        Row: {
          id: string;
          organization_id: string;
          step_id: string;
          label: string;
          subject: string;
          body_plain: string;
          active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          step_id: string;
          label: string;
          subject: string;
          body_plain: string;
          active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          step_id?: string;
          label?: string;
          subject?: string;
          body_plain?: string;
          active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [{
          foreignKeyName: "campaign_step_variants_step_id_organization_id_fkey";
          columns: ["step_id", "organization_id"];
          isOneToOne: false;
          referencedRelation: "campaign_steps";
          referencedColumns: ["id", "organization_id"];
        }];
      };
      campaign_mailboxes: {
        Row: {
          campaign_id: string;
          mailbox_id: string;
          organization_id: string;
        };
        Insert: {
          campaign_id: string;
          mailbox_id: string;
          organization_id: string;
        };
        Update: {
          campaign_id?: string;
          mailbox_id?: string;
          organization_id?: string;
        };
        Relationships: [];
      };
      campaign_contacts: {
        Row: {
          id: string;
          campaign_id: string;
          contact_id: string;
          organization_id: string;
          status: Database['public']['Enums']['enrollment_status'];
          current_step: number;
          next_send_at: string | null;
          last_sent_at: string | null;
          mailbox_id: string | null;
          attempts: number;
          error: string | null;
          stopped_reason: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          campaign_id: string;
          contact_id: string;
          organization_id: string;
          status?: Database['public']['Enums']['enrollment_status'];
          current_step?: number;
          next_send_at?: string | null;
          last_sent_at?: string | null;
          mailbox_id?: string | null;
          attempts?: number;
          error?: string | null;
          stopped_reason?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          campaign_id?: string;
          contact_id?: string;
          organization_id?: string;
          status?: Database['public']['Enums']['enrollment_status'];
          current_step?: number;
          next_send_at?: string | null;
          last_sent_at?: string | null;
          mailbox_id?: string | null;
          attempts?: number;
          error?: string | null;
          stopped_reason?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      messages: {
        Row: {
          id: string;
          organization_id: string;
          campaign_id: string;
          contact_id: string;
          step_id: string | null;
          mailbox_id: string | null;
          status: Database['public']['Enums']['message_status'];
          resend_id: string | null;
          idempotency_key: string;
          subject: string | null;
          error: string | null;
          sent_at: string | null;
          provider_message_id: string | null;
          provider_thread_id: string | null;
          rfc_message_id: string | null;
          variant_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          campaign_id: string;
          contact_id: string;
          step_id?: string | null;
          mailbox_id?: string | null;
          status?: Database['public']['Enums']['message_status'];
          resend_id?: string | null;
          idempotency_key: string;
          subject?: string | null;
          error?: string | null;
          sent_at?: string | null;
          provider_message_id?: string | null;
          provider_thread_id?: string | null;
          rfc_message_id?: string | null;
          variant_id?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          campaign_id?: string;
          contact_id?: string;
          step_id?: string | null;
          mailbox_id?: string | null;
          status?: Database['public']['Enums']['message_status'];
          resend_id?: string | null;
          idempotency_key?: string;
          subject?: string | null;
          error?: string | null;
          sent_at?: string | null;
          provider_message_id?: string | null;
          provider_thread_id?: string | null;
          rfc_message_id?: string | null;
          variant_id?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      unsubscribe_tickets: {
        Row: { digest: string; organization_id: string; contact_id: string; expires_at: string };
        Insert: { digest: string; organization_id: string; contact_id: string; expires_at: string };
        Update: { digest?: string; organization_id?: string; contact_id?: string; expires_at?: string };
        Relationships: [];
      };
      suppressed_recipients: {
        Row: {
          id: string;
          organization_id: string;
          email: string;
          reason: string | null;
          source: string;
          campaign_id: string | null;
          expires_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          email: string;
          reason?: string | null;
          source?: string;
          campaign_id?: string | null;
          expires_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          email?: string;
          reason?: string | null;
          source?: string;
          campaign_id?: string | null;
          expires_at?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      mailbox_credentials: {
        Row: {
          mailbox_id: string;
          organization_id: string;
          ciphertext: string;
          key_version: number;
          version: number;
          scopes: string | null;
          expires_at: string | null;
          updated_at: string;
        };
        Insert: {
          mailbox_id: string;
          organization_id: string;
          ciphertext: string;
          key_version?: number;
          version?: number;
          scopes?: string | null;
          expires_at?: string | null;
          updated_at?: string;
        };
        Update: {
          mailbox_id?: string;
          organization_id?: string;
          ciphertext?: string;
          key_version?: number;
          version?: number;
          scopes?: string | null;
          expires_at?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      mailbox_servers: {
        Row: {
          mailbox_id: string;
          organization_id: string;
          smtp_host: string;
          smtp_port: number;
          smtp_security: string;
          imap_host: string | null;
          imap_port: number | null;
          imap_security: string | null;
          spam_folder: string | null;
          updated_at: string;
        };
        Insert: {
          mailbox_id: string;
          organization_id: string;
          smtp_host: string;
          smtp_port: number;
          smtp_security: string;
          imap_host?: string | null;
          imap_port?: number | null;
          imap_security?: string | null;
          spam_folder?: string | null;
          updated_at?: string;
        };
        Update: {
          mailbox_id?: string;
          organization_id?: string;
          smtp_host?: string;
          smtp_port?: number;
          smtp_security?: string;
          imap_host?: string | null;
          imap_port?: number | null;
          imap_security?: string | null;
          spam_folder?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      mailbox_sync_state: {
        Row: {
          mailbox_id: string;
          organization_id: string;
          cursor: string | null;
          next_sync_at: string;
          last_synced_at: string | null;
          consecutive_errors: number;
          hot: boolean;
        };
        Insert: {
          mailbox_id: string;
          organization_id: string;
          cursor?: string | null;
          next_sync_at?: string;
          last_synced_at?: string | null;
          consecutive_errors?: number;
          hot?: boolean;
        };
        Update: {
          mailbox_id?: string;
          organization_id?: string;
          cursor?: string | null;
          next_sync_at?: string;
          last_synced_at?: string | null;
          consecutive_errors?: number;
          hot?: boolean;
        };
        Relationships: [];
      };
      threads: {
        Row: {
          id: string;
          organization_id: string;
          mailbox_id: string;
          provider_thread_id: string;
          subject: string | null;
          contact_id: string | null;
          campaign_id: string | null;
          snippet: string | null;
          last_message_at: string;
          is_unread: boolean;
          status: 'open' | 'archived';
          intent: ReplyIntent | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          mailbox_id: string;
          provider_thread_id: string;
          subject?: string | null;
          contact_id?: string | null;
          campaign_id?: string | null;
          snippet?: string | null;
          last_message_at: string;
          is_unread?: boolean;
          status?: 'open' | 'archived';
          intent?: ReplyIntent | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          mailbox_id?: string;
          provider_thread_id?: string;
          subject?: string | null;
          contact_id?: string | null;
          campaign_id?: string | null;
          snippet?: string | null;
          last_message_at?: string;
          is_unread?: boolean;
          status?: 'open' | 'archived';
          intent?: ReplyIntent | null;
          created_at?: string;
        };
        Relationships: [];
      };
      thread_messages: {
        Row: {
          id: string;
          organization_id: string;
          thread_id: string;
          direction: 'in' | 'out';
          kind: 'reply' | 'auto_reply' | 'bounce' | 'sent';
          provider_message_id: string;
          rfc_message_id: string | null;
          in_reply_to: string | null;
          from_email: string | null;
          from_name: string | null;
          to_emails: string[];
          subject: string | null;
          body_text: string | null;
          sent_at: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          thread_id: string;
          direction: 'in' | 'out';
          kind: 'reply' | 'auto_reply' | 'bounce' | 'sent';
          provider_message_id: string;
          rfc_message_id?: string | null;
          in_reply_to?: string | null;
          from_email?: string | null;
          from_name?: string | null;
          to_emails?: string[];
          subject?: string | null;
          body_text?: string | null;
          sent_at: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          thread_id?: string;
          direction?: 'in' | 'out';
          kind?: 'reply' | 'auto_reply' | 'bounce' | 'sent';
          provider_message_id?: string;
          rfc_message_id?: string | null;
          in_reply_to?: string | null;
          from_email?: string | null;
          from_name?: string | null;
          to_emails?: string[];
          subject?: string | null;
          body_text?: string | null;
          sent_at?: string;
          created_at?: string;
        };
        Relationships: [{
          foreignKeyName: "thread_messages_thread_id_organization_id_fkey";
          columns: ["thread_id", "organization_id"];
          isOneToOne: false;
          referencedRelation: "threads";
          referencedColumns: ["id", "organization_id"];
        }];
      };
      tracking_events: {
        Row: {
          id: string;
          organization_id: string;
          message_id: string;
          contact_id: string | null;
          campaign_id: string | null;
          mailbox_id: string | null;
          type: 'open' | 'click';
          url: string | null;
          counted: boolean;
          filter_reason: 'bot' | 'prefetch' | 'privacy_proxy' | 'too_early' | 'own_read' | 'burst' | null;
          user_agent: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          message_id: string;
          contact_id?: string | null;
          campaign_id?: string | null;
          mailbox_id?: string | null;
          type: 'open' | 'click';
          url?: string | null;
          counted: boolean;
          filter_reason?: 'bot' | 'prefetch' | 'privacy_proxy' | 'too_early' | 'own_read' | 'burst' | null;
          user_agent?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          message_id?: string;
          contact_id?: string | null;
          campaign_id?: string | null;
          mailbox_id?: string | null;
          type?: 'open' | 'click';
          url?: string | null;
          counted?: boolean;
          filter_reason?: 'bot' | 'prefetch' | 'privacy_proxy' | 'too_early' | 'own_read' | 'burst' | null;
          user_agent?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      delivery_events: {
        Row: {
          id: string;
          organization_id: string;
          mailbox_id: string | null;
          message_id: string | null;
          contact_id: string | null;
          campaign_id: string | null;
          type: 'bounce' | 'complaint';
          source: 'sync' | 'resend';
          confirmed_hard_bounce: boolean | null;
          detail: string | null;
          occurred_at: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          mailbox_id?: string | null;
          message_id?: string | null;
          contact_id?: string | null;
          campaign_id?: string | null;
          type: 'bounce' | 'complaint';
          source: 'sync' | 'resend';
          confirmed_hard_bounce?: boolean | null;
          detail?: string | null;
          occurred_at?: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          mailbox_id?: string | null;
          message_id?: string | null;
          contact_id?: string | null;
          campaign_id?: string | null;
          type?: 'bounce' | 'complaint';
          source?: 'sync' | 'resend';
          confirmed_hard_bounce?: boolean | null;
          detail?: string | null;
          occurred_at?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      warmup_content_bank: {
        Row: { id: string; organization_id: string; theme: string; subject: string; turns: string[]; subject_key: string; opening_key: string };
        Insert: { id?: string; organization_id: string; theme: string; subject: string; turns: string[]; subject_key: string; opening_key: string };
        Update: { id?: string; organization_id?: string; theme?: string; subject?: string; turns?: string[]; subject_key?: string; opening_key?: string };
        Relationships: [];
      };
      warmup_threads: {
        Row: {
          id: string;
          organization_id: string;
          library_key: string;
          initiator_mailbox_id: string;
          partner_mailbox_id: string;
          turns_total: number;
          turns_sent: number;
          status: 'open' | 'closed';
          created_at: string;
          last_turn_at: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          library_key: string;
          initiator_mailbox_id: string;
          partner_mailbox_id: string;
          turns_total: number;
          turns_sent?: number;
          status?: 'open' | 'closed';
          created_at?: string;
          last_turn_at?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          library_key?: string;
          initiator_mailbox_id?: string;
          partner_mailbox_id?: string;
          turns_total?: number;
          turns_sent?: number;
          status?: 'open' | 'closed';
          created_at?: string;
          last_turn_at?: string | null;
        };
        Relationships: [];
      };
      warmup_messages: {
        Row: {
          id: string;
          organization_id: string;
          thread_id: string;
          turn: number;
          sender_mailbox_id: string;
          recipient_mailbox_id: string;
          rfc_message_id: string | null;
          provider_message_id: string | null;
          provider_thread_id: string | null;
          recipient_provider_message_id: string | null;
          recipient_provider_thread_id: string | null;
          subject: string;
          sent_at: string;
          placement: 'inbox' | 'spam' | 'other' | 'missing' | null;
          placement_checked_at: string | null;
          check_attempts: number;
          rescued: boolean;
        };
        Insert: {
          id?: string;
          organization_id: string;
          thread_id: string;
          turn: number;
          sender_mailbox_id: string;
          recipient_mailbox_id: string;
          rfc_message_id?: string | null;
          provider_message_id?: string | null;
          provider_thread_id?: string | null;
          recipient_provider_message_id?: string | null;
          recipient_provider_thread_id?: string | null;
          subject: string;
          sent_at?: string;
          placement?: 'inbox' | 'spam' | 'other' | 'missing' | null;
          placement_checked_at?: string | null;
          check_attempts?: number;
          rescued?: boolean;
        };
        Update: {
          id?: string;
          organization_id?: string;
          thread_id?: string;
          turn?: number;
          sender_mailbox_id?: string;
          recipient_mailbox_id?: string;
          rfc_message_id?: string | null;
          provider_message_id?: string | null;
          provider_thread_id?: string | null;
          recipient_provider_message_id?: string | null;
          recipient_provider_thread_id?: string | null;
          subject?: string;
          sent_at?: string;
          placement?: 'inbox' | 'spam' | 'other' | 'missing' | null;
          placement_checked_at?: string | null;
          check_attempts?: number;
          rescued?: boolean;
        };
        Relationships: [];
      };
      warmup_jobs: {
        Row: {
          id: string;
          organization_id: string;
          mailbox_id: string;
          kind: 'start' | 'check' | 'reply';
          thread_id: string | null;
          message_id: string | null;
          plan_day: string | null;
          slot: number | null;
          run_at: string;
          status: 'pending' | 'done' | 'failed' | 'skipped';
          attempts: number;
          error: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          mailbox_id: string;
          kind: 'start' | 'check' | 'reply';
          thread_id?: string | null;
          message_id?: string | null;
          plan_day?: string | null;
          slot?: number | null;
          run_at: string;
          status?: 'pending' | 'done' | 'failed' | 'skipped';
          attempts?: number;
          error?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          mailbox_id?: string;
          kind?: 'start' | 'check' | 'reply';
          thread_id?: string | null;
          message_id?: string | null;
          plan_day?: string | null;
          slot?: number | null;
          run_at?: string;
          status?: 'pending' | 'done' | 'failed' | 'skipped';
          attempts?: number;
          error?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      mailbox_health: {
        Row: {
          mailbox_id: string;
          organization_id: string;
          band: 'healthy' | 'watch' | 'throttled' | 'paused';
          sent_7d: number;
          hard_bounces_7d: number | null;
          bounces_7d: number;
          complaints_7d: number;
          bounce_rate: number;
          complaint_rate: number;
          spam_rate: number | null;
          reason: string | null;
          band_changed_at: string;
          updated_at: string;
        };
        Insert: {
          mailbox_id: string;
          organization_id: string;
          band?: 'healthy' | 'watch' | 'throttled' | 'paused';
          sent_7d?: number;
          hard_bounces_7d?: number | null;
          bounces_7d?: number;
          complaints_7d?: number;
          bounce_rate?: number;
          complaint_rate?: number;
          spam_rate?: number | null;
          reason?: string | null;
          band_changed_at?: string;
          updated_at?: string;
        };
        Update: {
          mailbox_id?: string;
          organization_id?: string;
          band?: 'healthy' | 'watch' | 'throttled' | 'paused';
          sent_7d?: number;
          hard_bounces_7d?: number | null;
          bounces_7d?: number;
          complaints_7d?: number;
          bounce_rate?: number;
          complaint_rate?: number;
          spam_rate?: number | null;
          reason?: string | null;
          band_changed_at?: string;
          updated_at?: string;
        };
        Relationships: [{
          foreignKeyName: "mailbox_health_mailbox_id_organization_id_fkey";
          columns: ["mailbox_id", "organization_id"];
          isOneToOne: true;
          referencedRelation: "mailboxes";
          referencedColumns: ["id", "organization_id"];
        }];
      };
      mailbox_health_events: {
        Row: {
          id: string;
          organization_id: string;
          mailbox_id: string;
          from_band: 'healthy' | 'watch' | 'throttled' | 'paused';
          to_band: 'healthy' | 'watch' | 'throttled' | 'paused';
          reason: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          mailbox_id: string;
          from_band: 'healthy' | 'watch' | 'throttled' | 'paused';
          to_band: 'healthy' | 'watch' | 'throttled' | 'paused';
          reason?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          mailbox_id?: string;
          from_band?: 'healthy' | 'watch' | 'throttled' | 'paused';
          to_band?: 'healthy' | 'watch' | 'throttled' | 'paused';
          reason?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      sending_domains: {
        Row: {
          id: string;
          organization_id: string;
          domain: string;
          provider_hint: 'google' | 'microsoft' | 'resend' | 'other';
          dkim_selector: string | null;
          spf_status: 'pass' | 'missing' | 'fail' | 'unknown';
          dkim_status: 'pass' | 'missing' | 'fail' | 'unknown';
          dmarc_status: 'pass' | 'missing' | 'fail' | 'unknown';
          spf_record: string | null;
          dmarc_record: string | null;
          last_checked_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          domain: string;
          provider_hint?: 'google' | 'microsoft' | 'resend' | 'other';
          dkim_selector?: string | null;
          spf_status?: 'pass' | 'missing' | 'fail' | 'unknown';
          dkim_status?: 'pass' | 'missing' | 'fail' | 'unknown';
          dmarc_status?: 'pass' | 'missing' | 'fail' | 'unknown';
          spf_record?: string | null;
          dmarc_record?: string | null;
          last_checked_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          domain?: string;
          provider_hint?: 'google' | 'microsoft' | 'resend' | 'other';
          dkim_selector?: string | null;
          spf_status?: 'pass' | 'missing' | 'fail' | 'unknown';
          dkim_status?: 'pass' | 'missing' | 'fail' | 'unknown';
          dmarc_status?: 'pass' | 'missing' | 'fail' | 'unknown';
          spf_record?: string | null;
          dmarc_record?: string | null;
          last_checked_at?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      ai_settings: {
        Row: {
          organization_id: string;
          enabled: boolean;
          base_url: string | null;
          model: string | null;
          daily_call_limit: number;
          classify_replies: boolean;
          classify_enabled_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          organization_id: string;
          enabled?: boolean;
          base_url?: string | null;
          model?: string | null;
          daily_call_limit?: number;
          classify_replies?: boolean;
          classify_enabled_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          organization_id?: string;
          enabled?: boolean;
          base_url?: string | null;
          model?: string | null;
          daily_call_limit?: number;
          classify_replies?: boolean;
          classify_enabled_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      enrichment_settings: {
        Row: { organization_id: string; enabled: boolean; daily_call_limit: number; created_at: string; updated_at: string };
        Insert: { organization_id: string; enabled?: boolean; daily_call_limit?: number; created_at?: string; updated_at?: string };
        Update: { organization_id?: string; enabled?: boolean; daily_call_limit?: number; created_at?: string; updated_at?: string };
        Relationships: [];
      };
      enrichment_providers: {
        Row: { id: string; organization_id: string; role: "enrich" | "verify"; kind: "hunter" | "apollo" | "millionverifier" | "http"; label: string; base_url: string | null; position: number; enabled: boolean; created_at: string };
        Insert: { id?: string; organization_id: string; role: "enrich" | "verify"; kind: "hunter" | "apollo" | "millionverifier" | "http"; label: string; base_url?: string | null; position?: number; enabled?: boolean; created_at?: string };
        Update: { id?: string; organization_id?: string; role?: "enrich" | "verify"; kind?: "hunter" | "apollo" | "millionverifier" | "http"; label?: string; base_url?: string | null; position?: number; enabled?: boolean; created_at?: string };
        Relationships: [];
      };
      enrichment_credentials: {
        Row: { provider_id: string; organization_id: string; ciphertext: string; key_hint: string; updated_at: string };
        Insert: { provider_id: string; organization_id: string; ciphertext: string; key_hint: string; updated_at?: string };
        Update: { provider_id?: string; organization_id?: string; ciphertext?: string; key_hint?: string; updated_at?: string };
        Relationships: [];
      };
      enrichment_usage: {
        Row: { organization_id: string; day: string; calls: number };
        Insert: { organization_id: string; day: string; calls?: number };
        Update: { organization_id?: string; day?: string; calls?: number };
        Relationships: [];
      };
      contact_enrichment: {
        Row: { contact_id: string; organization_id: string; field: "email" | "phone"; value: string; source: string; found_at: string };
        Insert: { contact_id: string; organization_id: string; field: "email" | "phone"; value: string; source: string; found_at?: string };
        Update: { contact_id?: string; organization_id?: string; field?: "email" | "phone"; value?: string; source?: string; found_at?: string };
        Relationships: [];
      };
      ai_credentials: {
        Row: {
          organization_id: string;
          ciphertext: string;
          key_hint: string;
          updated_at: string;
        };
        Insert: {
          organization_id: string;
          ciphertext: string;
          key_hint: string;
          updated_at?: string;
        };
        Update: {
          organization_id?: string;
          ciphertext?: string;
          key_hint?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      ai_usage: {
        Row: {
          organization_id: string;
          day: string;
          source: "workspace" | "instance" | "agency";
          calls: number;
          prompt_tokens: number;
          completion_tokens: number;
        };
        Insert: {
          organization_id: string;
          day: string;
          source: "workspace" | "instance" | "agency";
          calls?: number;
          prompt_tokens?: number;
          completion_tokens?: number;
        };
        Update: {
          organization_id?: string;
          day?: string;
          source?: "workspace" | "instance" | "agency";
          calls?: number;
          prompt_tokens?: number;
          completion_tokens?: number;
        };
        Relationships: [];
      };
      ai_drafts: {
        Row: {
          id: string;
          organization_id: string;
          kind: "step" | "reply";
          campaign_id: string | null;
          thread_id: string | null;
          brief: string | null;
          subject: string | null;
          body: string;
          status: "draft" | "used" | "sent" | "discarded";
          created_by: string | null;
          approved_by: string | null;
          approved_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          kind: "step" | "reply";
          campaign_id?: string | null;
          thread_id?: string | null;
          brief?: string | null;
          subject?: string | null;
          body: string;
          status?: "draft" | "used" | "sent" | "discarded";
          created_by?: string | null;
          approved_by?: string | null;
          approved_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          kind?: "step" | "reply";
          campaign_id?: string | null;
          thread_id?: string | null;
          brief?: string | null;
          subject?: string | null;
          body?: string;
          status?: "draft" | "used" | "sent" | "discarded";
          created_by?: string | null;
          approved_by?: string | null;
          approved_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      reply_intents: {
        Row: {
          thread_message_id: string;
          organization_id: string;
          thread_id: string;
          status: "running" | "done" | "failed";
          intent: ReplyIntent | null;
          summary: string | null;
          attempts: number;
          lease_until: string | null;
          next_attempt_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          thread_message_id: string;
          organization_id: string;
          thread_id: string;
          status?: "running" | "done" | "failed";
          intent?: ReplyIntent | null;
          summary?: string | null;
          attempts?: number;
          lease_until?: string | null;
          next_attempt_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          thread_message_id?: string;
          organization_id?: string;
          thread_id?: string;
          status?: "running" | "done" | "failed";
          intent?: ReplyIntent | null;
          summary?: string | null;
          attempts?: number;
          lease_until?: string | null;
          next_attempt_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      crm_connections: {
        Row: {
          organization_id: string;
          provider: "hubspot";
          enabled: boolean;
          pull_contacts: boolean;
          push_replies: boolean;
          label_id: string | null;
          portal_id: string | null;
          pull_cursor: number | null;
          push_cursor: string;
          push_cursor_id: string | null;
          pull_after: string | null;
          next_sync_at: string;
          lease_until: string | null;
          last_synced_at: string | null;
          last_error: string | null;
          consecutive_errors: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          organization_id: string;
          provider: "hubspot";
          enabled?: boolean;
          pull_contacts?: boolean;
          push_replies?: boolean;
          label_id?: string | null;
          portal_id?: string | null;
          pull_cursor?: number | null;
          push_cursor?: string;
          push_cursor_id?: string | null;
          pull_after?: string | null;
          next_sync_at?: string;
          lease_until?: string | null;
          last_synced_at?: string | null;
          last_error?: string | null;
          consecutive_errors?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          organization_id?: string;
          provider?: "hubspot";
          enabled?: boolean;
          pull_contacts?: boolean;
          push_replies?: boolean;
          label_id?: string | null;
          portal_id?: string | null;
          pull_cursor?: number | null;
          push_cursor?: string;
          push_cursor_id?: string | null;
          pull_after?: string | null;
          next_sync_at?: string;
          lease_until?: string | null;
          last_synced_at?: string | null;
          last_error?: string | null;
          consecutive_errors?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      crm_credentials: {
        Row: {
          organization_id: string;
          provider: "hubspot";
          ciphertext: string;
          key_hint: string;
          updated_at: string;
        };
        Insert: {
          organization_id: string;
          provider: "hubspot";
          ciphertext: string;
          key_hint: string;
          updated_at?: string;
        };
        Update: {
          organization_id?: string;
          provider?: "hubspot";
          ciphertext?: string;
          key_hint?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      crm_contact_links: {
        Row: {
          organization_id: string;
          provider: "hubspot";
          contact_id: string;
          external_id: string;
          synced_at: string;
        };
        Insert: {
          organization_id: string;
          provider: "hubspot";
          contact_id: string;
          external_id: string;
          synced_at?: string;
        };
        Update: {
          organization_id?: string;
          provider?: "hubspot";
          contact_id?: string;
          external_id?: string;
          synced_at?: string;
        };
        Relationships: [];
      };
      org_branding: {
        Row: {
          organization_id: string;
          brand_name: string;
          logo_url: string | null;
          support_url: string | null;
          privacy_url: string | null;
          terms_url: string | null;
          accent_color: string;
          hide_powered_by: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          organization_id: string;
          brand_name: string;
          logo_url?: string | null;
          support_url?: string | null;
          privacy_url?: string | null;
          terms_url?: string | null;
          accent_color?: string;
          hide_powered_by?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          organization_id?: string;
          brand_name?: string;
          logo_url?: string | null;
          support_url?: string | null;
          privacy_url?: string | null;
          terms_url?: string | null;
          accent_color?: string;
          hide_powered_by?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      agency_attach_invites: {
        Row: {
          id: string;
          organization_id: string;
          token_hash: string;
          created_by: string | null;
          expires_at: string;
          accepted_org: string | null;
          accepted_by: string | null;
          accepted_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          token_hash: string;
          created_by?: string | null;
          expires_at: string;
          accepted_org?: string | null;
          accepted_by?: string | null;
          accepted_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          token_hash?: string;
          created_by?: string | null;
          expires_at?: string;
          accepted_org?: string | null;
          accepted_by?: string | null;
          accepted_at?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      agency_pools: {
        Row: {
          organization_id: string;
          monthly_send_pool: number | null;
          monthly_ai_pool: number | null;
          share_ai_key: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          organization_id: string;
          monthly_send_pool?: number | null;
          monthly_ai_pool?: number | null;
          share_ai_key?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          organization_id?: string;
          monthly_send_pool?: number | null;
          monthly_ai_pool?: number | null;
          share_ai_key?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      agency_client_caps: {
        Row: {
          organization_id: string;
          agency_id: string;
          monthly_send_cap: number | null;
          monthly_ai_cap: number | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          organization_id: string;
          agency_id: string;
          monthly_send_cap?: number | null;
          monthly_ai_cap?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          organization_id?: string;
          agency_id?: string;
          monthly_send_cap?: number | null;
          monthly_ai_cap?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      crm_push_skips: {
        Row: {
          organization_id: string;
          provider: "hubspot";
          message_id: string;
          skipped_at: string;
          attempts: number;
          retry_requested: boolean;
        };
        Insert: {
          organization_id: string;
          provider: "hubspot";
          message_id: string;
          skipped_at?: string;
          attempts?: number;
          retry_requested?: boolean;
        };
        Update: {
          organization_id?: string;
          provider?: "hubspot";
          message_id?: string;
          skipped_at?: string;
          attempts?: number;
          retry_requested?: boolean;
        };
        Relationships: [];
      };
      forms: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          slug: string;
          published: boolean;
          title: string;
          intro: string;
          submit_label: string;
          success_message: string;
          consent_text: string | null;
          fields: Json;
          accent_color: string;
          layout: "card" | "plain";
          theme: string;
          focus_mode: boolean;
          redirect_url: string | null;
          label_id: string | null;
          campaign_id: string | null;
          daily_limit: number;
          notify_enabled: boolean;
          double_opt_in: boolean;
          mail_mailbox_id: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          slug?: string;
          published?: boolean;
          title?: string;
          intro?: string;
          submit_label?: string;
          success_message?: string;
          consent_text?: string | null;
          fields?: Json;
          accent_color?: string;
          layout?: "card" | "plain";
          theme?: string;
          focus_mode?: boolean;
          redirect_url?: string | null;
          label_id?: string | null;
          campaign_id?: string | null;
          daily_limit?: number;
          notify_enabled?: boolean;
          double_opt_in?: boolean;
          mail_mailbox_id?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          name?: string;
          slug?: string;
          published?: boolean;
          title?: string;
          intro?: string;
          submit_label?: string;
          success_message?: string;
          consent_text?: string | null;
          fields?: Json;
          accent_color?: string;
          layout?: "card" | "plain";
          theme?: string;
          focus_mode?: boolean;
          redirect_url?: string | null;
          label_id?: string | null;
          campaign_id?: string | null;
          daily_limit?: number;
          notify_enabled?: boolean;
          double_opt_in?: boolean;
          mail_mailbox_id?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      form_submissions: {
        Row: {
          id: string;
          organization_id: string;
          form_id: string;
          contact_id: string;
          answers: Json;
          consented: boolean;
          enrolled: boolean;
          optin_confirmed_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          form_id: string;
          contact_id: string;
          answers: Json;
          consented?: boolean;
          enrolled?: boolean;
          optin_confirmed_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          form_id?: string;
          contact_id?: string;
          answers?: Json;
          consented?: boolean;
          enrolled?: boolean;
          optin_confirmed_at?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      form_rate_buckets: {
        Row: {
          organization_id: string;
          form_id: string;
          bucket: string;
          window_start: string;
          hits: number;
        };
        Insert: {
          organization_id: string;
          form_id: string;
          bucket: string;
          window_start: string;
          hits?: number;
        };
        Update: {
          organization_id?: string;
          form_id?: string;
          bucket?: string;
          window_start?: string;
          hits?: number;
        };
        Relationships: [];
      };
      form_notify_recipients: {
        Row: {
          organization_id: string;
          form_id: string;
          user_id: string;
          created_at: string;
        };
        Insert: {
          organization_id: string;
          form_id: string;
          user_id: string;
          created_at?: string;
        };
        Update: {
          organization_id?: string;
          form_id?: string;
          user_id?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      form_confirmations: {
        Row: {
          id: string;
          organization_id: string;
          form_id: string;
          contact_id: string;
          submission_id: string;
          contact_was_pending: boolean;
          expires_at: string;
          confirmed_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          form_id: string;
          contact_id: string;
          submission_id: string;
          contact_was_pending?: boolean;
          expires_at?: string;
          confirmed_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          form_id?: string;
          contact_id?: string;
          submission_id?: string;
          contact_was_pending?: boolean;
          expires_at?: string;
          confirmed_at?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      form_mail_jobs: {
        Row: {
          id: string;
          organization_id: string;
          form_id: string;
          submission_id: string;
          kind: "confirm" | "notify";
          confirmation_id: string | null;
          recipient_user_id: string | null;
          status: "pending" | "sent" | "failed" | "skipped";
          attempts: number;
          next_attempt_at: string;
          last_error: string | null;
          sent_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          form_id: string;
          submission_id: string;
          kind: "confirm" | "notify";
          confirmation_id?: string | null;
          recipient_user_id?: string | null;
          status?: "pending" | "sent" | "failed" | "skipped";
          attempts?: number;
          next_attempt_at?: string;
          last_error?: string | null;
          sent_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          form_id?: string;
          submission_id?: string;
          kind?: "confirm" | "notify";
          confirmation_id?: string | null;
          recipient_user_id?: string | null;
          status?: "pending" | "sent" | "failed" | "skipped";
          attempts?: number;
          next_attempt_at?: string;
          last_error?: string | null;
          sent_at?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      form_files: {
        Row: {
          id: string;
          organization_id: string;
          form_id: string;
          submission_id: string;
          field_key: string;
          storage_path: string;
          original_name: string;
          content_type: string;
          size_bytes: number;
          status: "pending" | "stored" | "failed";
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          form_id: string;
          submission_id: string;
          field_key: string;
          storage_path: string;
          original_name: string;
          content_type: string;
          size_bytes: number;
          status?: "pending" | "stored" | "failed";
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          form_id?: string;
          submission_id?: string;
          field_key?: string;
          storage_path?: string;
          original_name?: string;
          content_type?: string;
          size_bytes?: number;
          status?: "pending" | "stored" | "failed";
          created_at?: string;
        };
        Relationships: [];
      };
      form_file_deletions: {
        Row: {
          id: number;
          storage_path: string;
          created_at: string;
        };
        Insert: {
          id?: number;
          storage_path: string;
          created_at?: string;
        };
        Update: {
          id?: number;
          storage_path?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      mailbox_connect_links: {
        Row: {
          id: string;
          organization_id: string;
          token_hash: string;
          label: string;
          created_by: string | null;
          expires_at: string;
          max_uses: number;
          uses: number;
          last_used_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          token_hash: string;
          label?: string;
          created_by?: string | null;
          expires_at: string;
          max_uses?: number;
          uses?: number;
          last_used_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          token_hash?: string;
          label?: string;
          created_by?: string | null;
          expires_at?: string;
          max_uses?: number;
          uses?: number;
          last_used_at?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      site_trackers: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          public_key: string;
          domains: string[];
          consent_mode: "ask" | "record";
          identify_from_email: boolean;
          enabled: boolean;
          retention_days: number;
          daily_limit: number;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          public_key?: string;
          domains: string[];
          consent_mode?: "ask" | "record";
          identify_from_email?: boolean;
          enabled?: boolean;
          retention_days?: number;
          daily_limit?: number;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          name?: string;
          public_key?: string;
          domains?: string[];
          consent_mode?: "ask" | "record";
          identify_from_email?: boolean;
          enabled?: boolean;
          retention_days?: number;
          daily_limit?: number;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      site_visitors: {
        Row: {
          id: string;
          organization_id: string;
          tracker_id: string;
          visitor_key: string;
          contact_id: string | null;
          first_seen_at: string;
          last_seen_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          tracker_id: string;
          visitor_key: string;
          contact_id?: string | null;
          first_seen_at?: string;
          last_seen_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          tracker_id?: string;
          visitor_key?: string;
          contact_id?: string | null;
          first_seen_at?: string;
          last_seen_at?: string;
        };
        Relationships: [];
      };
      site_page_views: {
        Row: {
          id: string;
          organization_id: string;
          tracker_id: string;
          visitor_id: string;
          host: string;
          path: string;
          referrer_host: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          tracker_id: string;
          visitor_id: string;
          host: string;
          path: string;
          referrer_host?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          tracker_id?: string;
          visitor_id?: string;
          host?: string;
          path?: string;
          referrer_host?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      site_rate_buckets: {
        Row: {
          organization_id: string;
          tracker_id: string;
          bucket: string;
          window_start: string;
          hits: number;
        };
        Insert: {
          organization_id: string;
          tracker_id: string;
          bucket: string;
          window_start: string;
          hits?: number;
        };
        Update: {
          organization_id?: string;
          tracker_id?: string;
          bucket?: string;
          window_start?: string;
          hits?: number;
        };
        Relationships: [];
      };
      dnsbl_results: {
        Row: {
          organization_id: string;
          domain: string;
          kind: 'sending' | 'portal';
          list: string;
          status: 'clean' | 'listed' | 'unknown';
          answer: string | null;
          listed_since: string | null;
          checked_at: string;
        };
        Insert: {
          organization_id: string;
          domain: string;
          kind: 'sending' | 'portal';
          list: string;
          status: 'clean' | 'listed' | 'unknown';
          answer?: string | null;
          listed_since?: string | null;
          checked_at?: string;
        };
        Update: Partial<Database['public']['Tables']['dnsbl_results']['Insert']>;
        Relationships: [];
      };
      dnsbl_settings: {
        Row: { organization_id: string; auto_pause: boolean; updated_at: string };
        Insert: { organization_id: string; auto_pause?: boolean; updated_at?: string };
        Update: { auto_pause?: boolean; updated_at?: string };
        Relationships: [];
      };
      contact_permission_events: {
        Row: { id: string; organization_id: string; contact_id: string; decision: string; country: string | null; evidence: string | null; actor: string | null; created_at: string };
        Insert: { organization_id: string; contact_id: string; decision: string; country?: string; evidence?: string };
        Update: never;
        Relationships: [];
      };
      workspace_security: {
        Row: { organization_id: string; campaign_hold: boolean; campaign_countries: string[]; require_campaign_dns: boolean; require_two_factor: boolean; audit_retention_days: number; updated_at: string };
        Insert: { organization_id: string; campaign_hold?: boolean; campaign_countries?: string[]; require_campaign_dns?: boolean; require_two_factor?: boolean; audit_retention_days?: number; updated_at?: string };
        Update: { campaign_hold?: boolean; campaign_countries?: string[]; require_campaign_dns?: boolean; require_two_factor?: boolean; audit_retention_days?: number; updated_at?: string };
        Relationships: [];
      };
      audit_events: {
        Row: {
          id: string;
          organization_id: string;
          actor: string | null;
          action: string;
          target_type: string | null;
          target_id: string | null;
          metadata: Json;
          ip_prefix: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          actor?: string | null;
          action: string;
          target_type?: string | null;
          target_id?: string | null;
          metadata?: Json;
          ip_prefix?: string | null;
          created_at?: string;
        };
        Update: Partial<Database['public']['Tables']['audit_events']['Insert']>;
        Relationships: [];
      };
      dnsbl_pauses: {
        Row: {
          organization_id: string;
          domain: string;
          active: boolean;
          reason: string | null;
          paused_at: string;
          resumed_at: string | null;
          resumed_by: string | null;
        };
        Insert: {
          organization_id: string;
          domain: string;
          active?: boolean;
          reason?: string | null;
          paused_at?: string;
          resumed_at?: string | null;
          resumed_by?: string | null;
        };
        Update: Partial<Database['public']['Tables']['dnsbl_pauses']['Insert']>;
        Relationships: [];
      };
      portal_domains: {
        Row: {
          organization_id: string;
          hostname: string;
          verify_token: string;
          verified_at: string | null;
          last_checked_at: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          organization_id: string;
          hostname: string;
          verify_token?: string;
          verified_at?: string | null;
          last_checked_at?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          organization_id?: string;
          hostname?: string;
          verify_token?: string;
          verified_at?: string | null;
          last_checked_at?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: { [_ in never]: never };
    Functions: {
      pilot_results: { Args: { p_org: string; p_order: string }; Returns: { sent: number; repliers: number; meetings: number }[] };
      save_pilot_feedback: { Args: { p_org: string; p_order: string; p_previous: string | null; p_answer: string }; Returns: boolean };
      advisor_mailbox_stats: {
        Args: { p_org: string };
        Returns: { mailbox_id: string; sent_30d: number; sent_1d: number; bounces_30d: number; complaints_30d: number; active_campaigns: number }[];
      };
      advisor_campaign_stats: {
        Args: { p_org: string };
        Returns: { campaign_id: string; name: string; enrolled: number; waiting: number; senders: number; sendable: number; fed: boolean }[];
      };
      campaign_lead_timezones: {
        Args: { p_org: string; p_campaign: string };
        Returns: { known: number; guessed: number; missing: number }[];
      };
      campaign_audience_readiness: {
        Args: { p_org: string; p_campaign: string };
        Returns: { enrolled: number; active: number; blocked_active: number }[];
      };
      save_smtp_mailbox: {
        Args: { p_org: string; p_creator: string; p_email: string; p_name: string; p_ciphertext: string; p_servers: Json };
        Returns: string;
      };
      read_smtp_mailbox_config: {
        Args: { p_org: string; p_mailbox: string };
        Returns: { smtp_host: string; smtp_port: number; smtp_security: string; imap_host: string | null;
          imap_port: number | null; imap_security: string | null; spam_folder: string | null; ciphertext: string }[];
      };
      reset_mailbox_sync: { Args: { p_org: string; p_mailbox: string }; Returns: undefined };
      finish_mailbox_sync: {
        Args: { p_org: string; p_mailbox: string; p_lease: string; p_next: string; p_cursor?: string | null; p_error?: string };
        Returns: boolean;
      };
      reserve_campaign_send: {
        Args: {
          p_org: string; p_campaign: string; p_enrollment: string; p_lease: string; p_position: number;
          p_mailbox: string; p_step: string; p_recipient: string; p_message: string; p_subject: string;
          p_mailbox_cap: number; p_instance_cap: number;
          p_variant?: string; p_rfc_message_id?: string; p_window_day?: string;
        };
        Returns: boolean;
      };
      edit_campaign_step_order: {
        Args: { p_org: string; p_campaign: string; p_step: string; p_action: "up" | "down" | "delete" };
        Returns: boolean;
      };
      campaign_outcomes: {
        Args: { p_org: string; p_campaign: string; p_from: string; p_until: string };
        Returns: { messages_sent: number; contacts_replied: number; bounce_events: number; currently_unsubscribed_contacts: number }[];
      };
      commit_inbound_bounce: {
        Args: { p_org: string; p_thread: string; p_message: Json; p_detail: string; p_confirmed_email: string | null };
        Returns: boolean;
      };
      apply_contact_unsubscribe: { Args: { p_org: string; p_contact: string }; Returns: boolean };
      open_contact_import: {
        Args: { p_org: string; p_actor: string; p_hashes: string[]; p_blocks: number; p_label: string | null; p_origin: Json | null; p_source: string; p_restart: string | null };
        Returns: Json;
      };
      apply_contact_import: {
        Args: { p_org: string; p_actor: string; p_job: string; p_index: number; p_hash: string; p_rows: Json; p_origin: Json | null; p_reason: string | null };
        Returns: Json;
      };
      import_contact_batch_with_origin: {
        Args: { p_org: string; p_rows: Json; p_origin: Json };
        Returns: { created: number; updated: number; skipped: number }[];
      };
      import_contact_batch: {
        Args: { p_org: string; p_rows: Json };
        Returns: { created: number; updated: number; skipped: number }[];
      };
      save_oauth_mailbox: {
        Args: {
          p_org: string;
          p_provider: string;
          p_provider_account: string | null;
          p_email: string;
          p_name: string;
          p_creator: string | null;
          p_ciphertext: string;
          p_scopes: string | null;
          p_expires_at: string;
          p_link?: string;
        };
        Returns: string;
      };
      save_reviewed_senders: {
        Args: { p_org: string; p_campaign: string; p_mailbox_ids: string[]; p_expected: string[] };
        Returns: number;
      };
      replace_campaign_senders: {
        Args: { p_org: string; p_campaign: string; p_mailbox_ids: string[]; p_require_draft?: boolean };
        Returns: number;
      };
      append_campaign_step: {
        Args: {
          p_org: string;
          p_campaign: string;
          p_type: Database["public"]["Enums"]["step_type"];
          p_name: string | null;
          p_subject: string | null;
          p_body_plain: string | null;
          p_wait_seconds: number | null;
          p_branch_condition?: string | null;
          p_branch_tracker_id?: string | null;
          p_branch_path?: string | null;
          p_yes_action?: string | null;
          p_no_action?: string | null;
        };
        Returns: Database["public"]["Tables"]["campaign_steps"]["Row"];
      };
      warmup_placement_signals: { Args: { p_org: string; p_now: string; p_mailbox_ids: string[] }; Returns: { mailbox_id: string; frozen_ms: number; latest_at: string | null }[] };
      warmup_mailbox_stats: { Args: { p_org: string; p_now: string }; Returns: { mailbox_id: string; sent_today: number; checked_7d: number; inbox_7d: number }[] };
      warmup_campaign_mailboxes: { Args: { p_org: string; p_mailbox_ids: string[] }; Returns: { mailbox_id: string }[] };
      save_reviewed_warmup_thread: {
        Args: { p_org: string; p_theme: string; p_subject: string; p_turns: string[]; p_subject_key: string; p_opening_key: string };
        Returns: boolean;
      };
      warmup_content_recency: {
        Args: { p_org: string; p_mailbox_ids: string[]; p_keys: string[] };
        Returns: { library_key: string; created_at: string }[];
      };
      cold_ramp_feedback: { Args: { p_org: string; p_mailbox_ids: string[]; p_now: string }; Returns: { mailbox_id: string; clean_days: number; confirmed_replies: number }[] };
      accept_invitation: { Args: { token: string }; Returns: string };
      claim_due_enrollments: {
        Args: { batch: number };
        Returns: Database["public"]["Tables"]["campaign_contacts"]["Row"][];
      };
      ensure_unsubscribe_ticket: {
        Args: { p_digest: string; p_org: string; p_contact: string; p_anchor: string };
        Returns: boolean;
      };
      apply_unsubscribe_ticket: {
        Args: { p_digest: string };
        Returns: boolean;
      };
      claim_send_batch: {
        Args: { batch: number };
        Returns: Database["public"]["Tables"]["campaign_contacts"]["Row"][];
      };
      dnsbl_due_targets: { Args: { p_limit: number; p_stale_hours: number }; Returns: { organization_id: string; domain: string; kind: string }[] };
      create_tool_migration: { Args: { p_org: string; p_provider: string; p_key: string; p_user: string }; Returns: string };
      claim_slack_connections: { Args: { p_limit: number; p_lease_seconds: number }; Returns: { organization_id: string; lease_token: string; url_sealed: string; locale: string }[] };
      next_slack_delivery: { Args: { p_org: string; p_token: string }; Returns: { id: string; event: string; params: Json; link: string; attempts: number }[] };
      finish_slack_delivery: { Args: { p_id: string; p_token: string; p_outcome: string; p_error: string | null; p_wait: number; p_pause: number }; Returns: undefined };
      claim_tool_migration: { Args: { p_lease_seconds: number }; Returns: { id: string; organization_id: string; provider: string; status: string; options: Json; preview: Json; progress: Json; attempts: number; lease_token: string; key_sealed: string | null; authorized: boolean }[] };
      import_tool_blocklist: { Args: { p_migration: string; p_token: string; p_rows: Json; p_reason: string; p_progress: Json }; Returns: boolean };
      import_tool_campaign: { Args: { p_migration: string; p_token: string; p_source: string; p_campaign: Json; p_progress: Json }; Returns: boolean };
      save_tool_lead_stats: { Args: { p_migration: string; p_token: string; p_source: string; p_rows: Json; p_progress: Json }; Returns: boolean };
      import_tool_leads: { Args: { p_migration: string; p_token: string; p_source: string; p_rows: Json; p_label: string; p_tool: string; p_progress: Json }; Returns: boolean };
      link_tool_senders: { Args: { p_org: string }; Returns: number };
      queue_contact_research: { Args: { p_org: string; p_contacts: string[]; p_language: string; p_again: boolean }; Returns: { queued: number; skipped: number; over_limit: number }[] };
      claim_contact_research: { Args: { p_limit: number; p_contact?: string | null }; Returns: Database["public"]["Tables"]["contact_research"]["Row"][] };
      set_contact_opening_line: { Args: { p_org: string; p_contact: string; p_line: string; p_expected: string }; Returns: boolean };
      record_cron_heartbeat: { Args: { p_job: string; p_ok: boolean; p_ms: number }; Returns: undefined };
      contacts_to_verify: { Args: { p_limit: number }; Returns: { id: string; organization_id: string; email: string }[] };
      set_contact_verification: { Args: { p_org: string; p_results: Json }; Returns: number };
      reserve_enrichment_call: { Args: { p_org: string }; Returns: boolean };
      set_contact_enrichment: { Args: { p_org: string; p_results: Json }; Returns: number };
      set_contact_consensus: { Args: { p_org: string; p_results: Json }; Returns: number };
      filtered_contact_label: {
        Args: { p_org: string; p_label: string; p_assign: boolean; p_rules: Json | null; p_segment: string | null; p_q: string | null; p_exclude: string[]; p_preview: string | null };
        Returns: Json;
      };
      contacts_search: {
        Args: { p_org: string; p_rules: Json | null; p_extra: Json | null; p_q: string | null };
        Returns: Database["public"]["Tables"]["contacts"]["Row"][];
      };
      sync_live_segments: { Args: Record<string, never>; Returns: number };
      evaluate_step_promotion: { Args: { p_step: string }; Returns: Json };
      can_write_org: { Args: { org: string }; Returns: boolean };
      remove_campaign_variant: { Args: { p_org: string; p_campaign: string; p_variant: string }; Returns: string };
      undo_promotion: { Args: { p_step: string }; Returns: boolean };
      run_campaign_rules: { Args: Record<string, never>; Returns: number };
      promote_variant_winners: { Args: Record<string, never>; Returns: number };
      decide_branch: { Args: { p_enrollment: string; p_step: string }; Returns: boolean };
      claim_due_mailbox_syncs: {
        Args: { batch: number; p_org?: string | null };
        Returns: Database["public"]["Tables"]["mailbox_sync_state"]["Row"][];
      };
      stop_enrollments_on_reply: { Args: { p_org: string; p_contact: string; p_campaign?: string | null }; Returns: number };
      refresh_sync_hotness: { Args: Record<string, never>; Returns: undefined };
      record_tracking_event: {
        Args: { p_message: string; p_type: string; p_url: string | null; p_counted: boolean; p_reason: string | null; p_ua: string | null };
        Returns: boolean;
      };
      queue_tracking_click: {
        Args: { p_message: string; p_url: string; p_source_key: string; p_reason: string | null; p_ua: string | null };
        Returns: string | null;
      };
      record_site_view_for_click: {
        Args: { p_key: string; p_bucket: string; p_visitor: string; p_host: string; p_path: string; p_referrer: string | null; p_consented: boolean; p_message: string; p_click: string };
        Returns: string;
      };
      finalize_tracking_clicks: { Args: { p_limit: number }; Returns: number };
      campaign_engagement: {
        Args: { p_campaign: string };
        Returns: { sent: number; opened: number; clicked: number; replied: number; bounced: number }[];
      };
      campaign_message_stats: {
        Args: { p_campaign: string };
        Returns: {
          step_id: string | null;
          variant_id: string | null;
          mailbox_id: string | null;
          sent: number;
          opened: number;
          clicked: number;
          replied: number;
          bounced: number;
        }[];
      };
      campaign_policy_issue: { Args: { p_org: string; p_campaign: string }; Returns: string | null };
      campaign_permission_issue: { Args: { p_org: string; p_contact: string }; Returns: string | null };
      record_campaign_permission: { Args: { p_org: string; p_contact: string; p_email: string; p_decision: string; p_country: string | null; p_evidence: string | null }; Returns: boolean };
      campaign_blocked_enrollments: {
        Args: { p_campaign: string };
        Returns: { contact_id: string; email: string; reason: string; total: number }[];
      };
      campaign_missing_merge_fields: {
        Args: { p_campaign: string; p_fields: string[] };
        Returns: { contact_id: string; email: string; missing: string[]; total: number }[];
      };
      refresh_mailbox_health: { Args: Record<string, never>; Returns: number };
      claim_due_warmup_jobs: {
        Args: { batch: number };
        Returns: Database["public"]["Tables"]["warmup_jobs"]["Row"][];
      };
      plan_warmup_jobs: { Args: { p_now?: string }; Returns: number };
      purge_old_events: { Args: Record<string, never>; Returns: number };
      count_sent_today: { Args: { p_mailbox: string }; Returns: number };
      create_invitation: {
        Args: { org: string; invitee_email: string; invitee_role: Database["public"]["Enums"]["member_role"] };
        Returns: string;
      };
      create_organization: { Args: { org_name: string }; Returns: string };
      enroll_contacts: { Args: { p_campaign: string; p_contact_ids: string[] }; Returns: number };
      ensure_default_pipeline: { Args: { p_org: string; p_name: string; p_stages: string[] }; Returns: string | null };
      has_org_role: {
        Args: { org: string; roles: Database["public"]["Enums"]["member_role"][] };
        Returns: boolean;
      };
      is_org_member: { Args: { org: string }; Returns: boolean };
      is_display_name: { Args: { p: string }; Returns: boolean };
      reserve_ai_call: {
        Args: { p_org: string; p_source: "workspace" | "instance" | "agency"; p_instance_limit: number };
        Returns: boolean;
      };
      record_ai_tokens: {
        Args: { p_org: string; p_source: "workspace" | "instance" | "agency"; p_prompt: number; p_completion: number };
        Returns: undefined;
      };
      claim_reply_classifications: {
        Args: { batch: number };
        Returns: Database["public"]["Tables"]["reply_intents"]["Row"][];
      };
      crm_configure_hubspot: {
        Args: { p_org: string; p_actor: string; p_disconnect: boolean; p_portal: string | null; p_ciphertext: string | null; p_hint: string | null };
        Returns: undefined;
      };
      crm_update_link: {
        Args: { p_org: string; p_lease: string; p_contact: string; p_external: string; p_remove: boolean };
        Returns: boolean;
      };
      crm_sync_allowed: {
        Args: { p_org: string; p_lease: string; p_portal: string | null; p_credential_at: string; p_push: boolean };
        Returns: boolean;
      };
      crm_settle_reply: {
        Args: { p_org: string; p_lease: string; p_message: string; p_rejected: boolean };
        Returns: boolean;
      };
      crm_apply_contacts: {
        Args: { p_org: string; p_lease: string; p_portal: string | null; p_credential_at: string; p_rows: Json };
        Returns: number;
      };
      crm_reply_page: {
        Args: { p_org: string; p_lease: string };
        Returns: Pick<Database["public"]["Tables"]["thread_messages"]["Row"], "id" | "thread_id" | "from_email" | "subject" | "body_text" | "sent_at" | "created_at">[];
      };
      claim_due_crm_syncs: {
        Args: { batch: number; p_org?: string };
        Returns: Database["public"]["Tables"]["crm_connections"]["Row"][];
      };
      submit_form: {
        Args: { p_form: string; p_bucket: string; p_contact: Json; p_answers: Json; p_consented: boolean };
        Returns: string;
      };
      submit_form_files: {
        Args: { p_form: string; p_bucket: string; p_contact: Json; p_answers: Json; p_consented: boolean; p_files: Json };
        Returns: Json;
      };
      confirm_form_optin: { Args: { p_confirmation: string }; Returns: string };
      claim_form_mail: {
        Args: { batch: number };
        Returns: Database["public"]["Tables"]["form_mail_jobs"]["Row"][];
      };
      my_workspaces: {
        Args: Record<string, never>;
        Returns: {
          id: string;
          name: string;
          role: Database["public"]["Enums"]["member_role"];
          is_agency: boolean;
          agency_id: string | null;
          via_agency: boolean;
        }[];
      };
      set_agency_mode: { Args: { p_org: string; p_on: boolean }; Returns: undefined };
      create_client_workspace: { Args: { p_agency: string; p_name: string }; Returns: string };
      detach_client_workspace: { Args: { p_client: string }; Returns: undefined };
      agency_clients: {
        Args: { p_agency: string };
        Returns: {
          id: string;
          name: string;
          created_at: string;
          contacts: number;
          active_campaigns: number;
          sent_7d: number;
          unread_threads: number;
          direct_owners: number;
        }[];
      };
      workspace_agency: { Args: { p_org: string }; Returns: { agency_id: string; agency_name: string }[] };
      workspace_branding: { Args: { p_org: string }; Returns: Database["public"]["Tables"]["org_branding"]["Row"][] };
      create_agency_attach_invite: { Args: { p_agency: string }; Returns: string };
      agency_attach_preview: { Args: { p_token: string }; Returns: { agency_id: string; agency_name: string; expires_at: string }[] };
      accept_agency_attach: { Args: { p_token: string; p_org: string }; Returns: string };
      send_pool_state: { Args: { p_org: string }; Returns: { agency_id: string; pool_left: number | null; cap_left: number | null }[] };
      workspace_pool_usage: {
        Args: { p_org: string };
        Returns: {
          agency_id: string;
          monthly_send_cap: number | null;
          sent_this_month: number;
          send_pool_reached: boolean;
          monthly_ai_cap: number | null;
          ai_calls_this_month: number;
          ai_pool_reached: boolean;
          agency_key_available: boolean;
        }[];
      };
      agency_pool_usage: {
        Args: { p_agency: string };
        Returns: { organization_id: string; sent_this_month: number; ai_calls_this_month: number }[];
      };
      create_connect_link: { Args: { p_org: string; p_label: string; p_days: number; p_max_uses: number }; Returns: string };
      connect_link_lookup: {
        Args: { p_token: string };
        Returns: { id: string; organization_id: string; label: string; created_by: string | null; expires_at: string }[];
      };
      consume_connect_link: { Args: { p_id: string }; Returns: boolean };
      record_site_view: {
        Args: {
          p_key: string;
          p_bucket: string;
          p_visitor: string;
          p_host: string;
          p_path: string;
          p_referrer: string | null;
          p_consented: boolean;
          p_message?: string | null;
        };
        Returns: string;
      };
    };
    Enums: {
      member_role: "owner" | "admin" | "member" | "viewer";
      mailbox_status: "active" | "paused" | "disconnected";
      campaign_status: "draft" | "active" | "paused" | "completed";
      step_type: "email" | "wait" | "branch";
      enrollment_status: "active" | "completed" | "stopped" | "failed";
      message_status: "queued" | "sent" | "failed" | "skipped";
    };
    CompositeTypes: { [_ in never]: never };
  };
};
