-- A preview never writes. Applying requires the same resolved IDs and target membership.
create function public.filtered_contact_label(
  p_org uuid, p_label uuid, p_assign boolean, p_rules jsonb, p_segment uuid,
  p_q text, p_exclude uuid[], p_preview text
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  target_name text;
  saved jsonb;
  condition jsonb;
  field_name text;
  operator_name text;
  operand text;
  matches uuid[];
  selected uuid[];
  changing uuid[];
  fingerprint text;
  affected integer := 0;
begin
  if current_user <> 'service_role' and public.can_write_org(p_org) is not true then
    raise insufficient_privilege;
  end if;
  if p_assign is null or p_exclude is null or cardinality(p_exclude) > 1000
    or array_position(p_exclude, null) is not null or length(p_q) > 200
    or (p_rules is not null and public.segment_rules_valid(p_rules) is not true) then
    raise sqlstate 'PT400' using message = 'invalid selection';
  end if;
  select name into target_name from public.labels
    where organization_id = p_org and id = p_label for update;
  if not found then raise sqlstate 'PT404' using message = 'unknown label'; end if;
  if p_segment is not null then
    select rules into saved from public.segments where organization_id = p_org and id = p_segment;
    if not found or public.segment_rules_valid(saved) is not true or jsonb_array_length(saved->'conditions') = 0 then
      raise sqlstate 'PT404' using message = 'invalid segment';
    end if;
  end if;
  if saved is null and coalesce(jsonb_array_length(p_rules->'conditions'),0) = 0 and nullif(btrim(p_q),'') is null then
    raise sqlstate 'PT400' using message = 'filter required';
  end if;
  -- The base segment constraint allows partially edited conditions. A bulk write must not.
  for condition in select value from jsonb_array_elements(coalesce(saved->'conditions','[]') || coalesce(p_rules->'conditions','[]'))
  loop
    field_name := condition->>'field';
    operator_name := condition->>'op';
    operand := condition->>'value';
    if (case
      when field_name in ('first_name','last_name','company','email','phone') then
        operator_name in ('is_empty','not_empty') or
        (operator_name in ('equals','starts_with','contains','not_contains') and btrim(operand) <> '')
      when field_name = 'label' then operator_name in ('has','not_has') and operand ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      when field_name = 'subscribed' then operator_name = 'is' and operand in ('true','false')
      when field_name = 'verify_status' then operator_name = 'is' and operand in ('valid','invalid','unknown','unverified','risky')
      when field_name = 'created_at' then operator_name in ('before','after') and operand ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    end) is not true then raise sqlstate 'PT400' using message = 'invalid filter'; end if;
    if field_name = 'label' then
      perform 1 from public.labels where organization_id = p_org and id = operand::uuid for key share;
      if not found then raise sqlstate 'PT409' using message = 'label filter changed'; end if;
    end if;
  end loop;

  matches := array(select c.id from public.contacts_search(p_org, saved, p_rules, p_q) c limit 1001);
  if cardinality(matches) > 1000 then raise sqlstate 'PT413' using message = 'narrow the filter'; end if;
  if not p_exclude <@ matches then raise sqlstate 'PT409' using message = 'exclusion changed'; end if;
  selected := array(select id from unnest(matches) id where not (id = any(p_exclude)) order by id);
  changing := array(
    select id from unnest(selected) id
    where p_assign <> exists (
      select 1 from public.contact_labels cl where cl.organization_id = p_org and cl.contact_id = id and cl.label_id = p_label
    ) order by id
  );
  fingerprint := encode(sha256(convert_to(jsonb_build_array(
    p_org,p_label,target_name,p_assign,p_rules,p_segment,saved,p_q,selected,changing
  )::text,'UTF8')), 'hex');
  if p_preview is not null then
    if fingerprint <> p_preview then raise sqlstate 'PT409' using message = 'selection changed'; end if;
    if p_assign then
      insert into public.contact_labels(organization_id, contact_id, label_id)
        select p_org,id,p_label from unnest(changing) id on conflict do nothing;
    else
      delete from public.contact_labels where organization_id = p_org and label_id = p_label and contact_id = any(changing);
    end if;
    get diagnostics affected = row_count;
    if affected <> cardinality(changing) or
      (select count(*) from public.contact_labels where organization_id = p_org and label_id = p_label and contact_id = any(selected))
        <> (case when p_assign then cardinality(selected) else 0 end) then raise sqlstate 'PT409' using message = 'membership changed'; end if;
  end if;
  return jsonb_build_object('matched',cardinality(matches),'selected',cardinality(selected),
    'would_change',cardinality(changing),'changed',affected,'preview_id',fingerprint);
end;
$$;
revoke all on function public.filtered_contact_label(uuid,uuid,boolean,jsonb,uuid,text,uuid[],text) from public, anon;
grant execute on function public.filtered_contact_label(uuid,uuid,boolean,jsonb,uuid,text,uuid[],text) to authenticated, service_role;
