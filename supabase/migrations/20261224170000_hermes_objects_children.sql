-- Hermes object memory: children can save and find shared objects.
-- Children never keep, see or learn of a private object, and cannot forget one.
-- The signatures do not change, so the grants stay. hermes_object_forget still
-- calls hermes_object_require_adult.

create function public.hermes_object_member_role(
  p_household_id uuid,
  p_member_id uuid
) returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_role text;
begin
  select m.role into v_role
  from public.household_members m
  where m.id = p_member_id
    and m.household_id = p_household_id
    and m.role in ('admin', 'superadmin', 'child');
  if v_role is null then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  return v_role;
end;
$$;

revoke execute on function public.hermes_object_member_role(uuid, uuid) from public, anon, authenticated;

create or replace function public.hermes_object_remember(
  p_household_id uuid,
  p_member_id uuid,
  p_name text,
  p_normalized_name text,
  p_place text,
  p_private boolean default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_private boolean;
  v_object public.hermes_objects;
  v_last public.hermes_object_sightings;
begin
  v_role := public.hermes_object_member_role(p_household_id, p_member_id);
  if v_role = 'child' and p_private then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  -- true: private. false: the user said it is the shared one.
  -- null: a later report of your own private object stays private, even without the word.
  v_private := coalesce(p_private, exists (
    select 1 from public.hermes_objects o
    where v_role <> 'child'
      and o.owner_member_id = p_member_id
      and o.household_id = p_household_id
      and o.normalized_name = p_normalized_name
  ));

  -- The no-op update locks an existing row, so two reports of one object run in turn.
  if v_private then
    insert into public.hermes_objects as o (household_id, name, normalized_name, owner_member_id)
    values (p_household_id, p_name, p_normalized_name, p_member_id)
    on conflict (owner_member_id, household_id, normalized_name) where owner_member_id is not null
      do update set name = o.name
    returning * into v_object;
  else
    insert into public.hermes_objects as o (household_id, name, normalized_name)
    values (p_household_id, p_name, p_normalized_name)
    on conflict (household_id, normalized_name) where owner_member_id is null
      do update set name = o.name
    returning * into v_object;
  end if;

  select * into v_last
  from public.hermes_object_sightings s
  where s.object_id = v_object.id
  order by s.seen_at desc, s.id desc
  limit 1;

  -- A retried request must not add a second copy of the same report.
  if v_last.id is null
    or lower(v_last.place) <> lower(p_place)
    or v_last.reported_by is distinct from p_member_id
    or v_last.seen_at < clock_timestamp() - interval '2 minutes'
  then
    insert into public.hermes_object_sightings (object_id, place, reported_by)
    values (v_object.id, p_place, p_member_id);
  end if;

  return jsonb_build_object(
    'name', v_object.name,
    'previousPlace', v_last.place,
    'private', v_private,
    'sharedCopy', v_private and exists (
      select 1 from public.hermes_objects o
      where o.household_id = p_household_id
        and o.owner_member_id is null
        and o.normalized_name = p_normalized_name
    )
  );
end;
$$;

create or replace function public.hermes_object_list(
  p_household_id uuid,
  p_member_id uuid
) returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_role text := public.hermes_object_member_role(p_household_id, p_member_id);
begin
  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', o.id,
        'name', o.name,
        'normalizedName', o.normalized_name,
        'place', s.place,
        'seenAt', s.seen_at,
        'reportedBy', m.name,
        'private', o.owner_member_id is not null
      ) order by s.seen_at desc, s.id desc
    )
    from public.hermes_objects o
    cross join lateral (
      select * from public.hermes_object_sightings x
      where x.object_id = o.id
      order by x.seen_at desc, x.id desc
      limit 1
    ) s
    left join public.household_members m on m.id = s.reported_by
    where o.household_id = p_household_id
      and (o.owner_member_id is null or (o.owner_member_id = p_member_id and v_role <> 'child'))
  ), '[]'::jsonb);
end;
$$;
