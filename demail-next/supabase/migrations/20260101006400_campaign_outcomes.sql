create function public.campaign_outcomes(p_org uuid, p_campaign uuid, p_from date, p_until date)
returns table (messages_sent bigint, contacts_replied bigint, bounce_events bigint, currently_unsubscribed_contacts bigint)
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_from timestamptz;
  v_until timestamptz;
begin
  if p_from is null or p_until is null or p_until <= p_from or p_until - p_from > 366 then
    raise sqlstate 'PT400' using message = 'Choose a UTC reporting window of 1 to 366 days';
  end if;
  v_from := p_from::timestamp at time zone 'UTC';
  v_until := p_until::timestamp at time zone 'UTC';

  return query
  select
    (select count(*) from public.messages m where m.organization_id = campaign.organization_id
      and m.campaign_id = campaign.id and m.status = 'sent' and m.sent_at >= v_from and m.sent_at < v_until),
    (select count(distinct t.contact_id)
      from public.threads t join public.thread_messages m on m.thread_id = t.id and m.organization_id = t.organization_id
      where t.organization_id = campaign.organization_id and t.campaign_id = campaign.id
        and m.direction = 'in' and m.kind = 'reply' and m.sent_at >= v_from and m.sent_at < v_until),
    (select count(*) from public.delivery_events e where e.organization_id = campaign.organization_id
      and e.campaign_id = campaign.id and e.type = 'bounce' and e.occurred_at >= v_from and e.occurred_at < v_until),
    (select count(*)
      from public.campaign_contacts enrollment
      join public.contacts contact on contact.id = enrollment.contact_id and contact.organization_id = enrollment.organization_id
      where enrollment.organization_id = campaign.organization_id and enrollment.campaign_id = campaign.id and not contact.subscribed)
  from public.campaigns campaign
  where campaign.organization_id = p_org and campaign.id = p_campaign;
end;
$$;

revoke all on function public.campaign_outcomes(uuid, uuid, date, date) from public, anon, authenticated;
grant execute on function public.campaign_outcomes(uuid, uuid, date, date) to authenticated, service_role;
