-- Run once in the Supabase SQL editor after the first deploy. Not a migration: it holds your URL and secret.
-- 1. Replace the two placeholders below.
-- 2. Run the whole file. Re-running replaces the jobs and the stored secrets.
-- Jobs: demail-tick (every minute, HTTP: send, sync, warmup, ai, forms, webhooks and automations in one call), demail-crm (every 5 minutes, HTTP),
-- demail-domains (hourly, HTTP), demail-verify (every 2 minutes, HTTP), demail-health (every 5 minutes, SQL: health bands and warmup planning), demail-segments (every 5 minutes, SQL: live segment links) demail-campaigns (every 5 minutes, SQL: campaign rules and winner promotion) demail-purge (daily 03:17, SQL) and demail-job-log (daily 03:43, SQL: clears old run history).
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
create extension if not exists supabase_vault with schema vault;

do $$
begin
  delete from vault.secrets where name in ('demail_app_url', 'demail_cron_secret');
  -- Public URL of your Vercel deployment, no trailing slash.
  perform vault.create_secret('https://YOUR-APP.vercel.app', 'demail_app_url');
  -- Must equal the CRON_SECRET environment variable on Vercel.
  perform vault.create_secret('REPLACE-WITH-CRON_SECRET', 'demail_cron_secret');
end
$$;

-- demail-tick: every minute, one HTTP call runs the send, sync, warmup, ai, forms, webhooks and automations lanes in parallel. Re-running drops the old per-lane jobs.
select cron.unschedule(j) from unnest(array['demail-send','demail-sync','demail-warmup','demail-ai','demail-forms','demail-webhooks','demail-automations','demail-tick']) as j
  where exists (select 1 from cron.job where jobname = j);
select cron.schedule(
  'demail-tick',
  '* * * * *',
  $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'demail_app_url') || '/api/cron/tick',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'demail_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
  $job$
);

select cron.unschedule('demail-health') where exists (select 1 from cron.job where jobname = 'demail-health');
select cron.schedule('demail-health', '*/5 * * * *', $job$ select public.refresh_mailbox_health(); select public.plan_warmup_jobs(); $job$);
select cron.unschedule('demail-segments') where exists (select 1 from cron.job where jobname = 'demail-segments');
select cron.schedule('demail-segments', '*/5 * * * *', $job$ select public.sync_live_segments(); $job$);
select cron.unschedule('demail-domains') where exists (select 1 from cron.job where jobname = 'demail-domains');
select cron.schedule(
  'demail-domains',
  '7 * * * *',
  $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'demail_app_url') || '/api/cron/domains',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'demail_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
  $job$
);
select cron.unschedule('demail-verify') where exists (select 1 from cron.job where jobname = 'demail-verify');
select cron.schedule(
  'demail-verify',
  '*/2 * * * *',
  $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'demail_app_url') || '/api/cron/verify',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'demail_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
  $job$
);
select cron.unschedule('demail-crm') where exists (select 1 from cron.job where jobname = 'demail-crm');
select cron.schedule(
  'demail-crm',
  '*/5 * * * *',
  $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'demail_app_url') || '/api/cron/crm',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'demail_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
  $job$
);
select cron.unschedule('demail-finalize-clicks') where exists (select 1 from cron.job where jobname = 'demail-finalize-clicks');
select cron.schedule('demail-finalize-clicks', '* * * * *', $job$ select public.finalize_tracking_clicks(500); $job$);
select cron.unschedule('demail-purge') where exists (select 1 from cron.job where jobname = 'demail-purge');
select cron.schedule('demail-purge', '17 3 * * *', $job$ select public.purge_old_events(); select public.purge_audit_events(); select public.purge_unsubscribe_tickets(); $job$);
-- pg_cron writes a row for every run and never clears them. Several jobs a minute fill the database within months, so only the last three days stay.
select cron.unschedule('demail-job-log') where exists (select 1 from cron.job where jobname = 'demail-job-log');
select cron.schedule('demail-job-log', '43 3 * * *', $job$ delete from cron.job_run_details where start_time < now() - interval '3 days'; $job$);

-- demail-campaigns (every 5 minutes, SQL): campaign rules (subsequences) and winner promotion.
select cron.unschedule('demail-campaigns') where exists (select 1 from cron.job where jobname = 'demail-campaigns');
select cron.schedule('demail-campaigns', '*/5 * * * *', $job$ select public.run_campaign_rules(); select public.promote_variant_winners(); $job$);

-- demail-dnsbl: every 30 minutes, checks the stalest sending and portal domains against public DNS blocklists and applies opt-in auto-pause. Idempotent.
select cron.unschedule('demail-dnsbl') where exists (select 1 from cron.job where jobname = 'demail-dnsbl');
select cron.schedule(
  'demail-dnsbl',
  '*/30 * * * *',
  $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'demail_app_url') || '/api/cron/dnsbl',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'demail_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
  $job$
);


