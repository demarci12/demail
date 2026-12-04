create function public.campaign_audience_readiness(p_org uuid, p_campaign uuid)
returns table (enrolled bigint, active bigint, blocked_active bigint)
language sql stable security invoker set search_path = ''
as $$
  select
    (select count(*) from public.campaign_contacts enrollment
      where enrollment.organization_id = campaign.organization_id and enrollment.campaign_id = campaign.id),
    (select count(*) from public.campaign_contacts enrollment
      where enrollment.organization_id = campaign.organization_id and enrollment.campaign_id = campaign.id and enrollment.status = 'active'),
    coalesce((select blocked.total from public.campaign_blocked_enrollments(campaign.id) blocked limit 1), 0)
  from public.campaigns campaign
  where campaign.organization_id = p_org and campaign.id = p_campaign;
$$;
revoke all on function public.campaign_audience_readiness(uuid, uuid) from public, anon, authenticated;
grant execute on function public.campaign_audience_readiness(uuid, uuid) to authenticated, service_role;
