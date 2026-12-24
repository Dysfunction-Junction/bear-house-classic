-- Hermes object memory: undo the newest report, see past places, use a second name.
-- Adults only. Each function checks the member and hides other people's private objects.

-- Normalized second names. Empty for every object that exists today.
alter table public.hermes_objects
  add column other_names text[] not null default '{}'
    check (cardinality(other_names) <= 5);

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
        'otherNames', to_jsonb(o.other_names),
        'place', s.place,
        'seenAt', s.seen_at,
        'sightingId', s.id,
        'reportedBy', m.name,
        'reportedByMe', s.reported_by is not distinct from p_member_id,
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

create function public.hermes_object_history(
  p_household_id uuid,
  p_member_id uuid,
  p_object_id uuid
) returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.hermes_object_require_adult(p_household_id, p_member_id);
  return coalesce((
    select jsonb_agg(
      jsonb_build_object('place', s.place, 'seenAt', s.seen_at, 'reportedBy', m.name)
      order by s.seen_at desc, s.id desc
    )
    from (
      select x.* from public.hermes_object_sightings x
      join public.hermes_objects o on o.id = x.object_id
      where o.id = p_object_id
        and o.household_id = p_household_id
        and (o.owner_member_id is null or o.owner_member_id = p_member_id)
      order by x.seen_at desc, x.id desc
      limit 10
    ) s
    left join public.household_members m on m.id = s.reported_by
  ), '[]'::jsonb);
end;
$$;

-- Removes the newest report, but only the one the caller was looking at.
create function public.hermes_object_undo(
  p_household_id uuid,
  p_member_id uuid,
  p_object_id uuid,
  p_sighting_id bigint
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ids bigint[];
begin
  perform public.hermes_object_require_adult(p_household_id, p_member_id);

  -- The same row lock as a save, so an undo and a new report run in turn.
  perform 1 from public.hermes_objects o
  where o.id = p_object_id
    and o.household_id = p_household_id
    and (o.owner_member_id is null or o.owner_member_id = p_member_id)
  for update;
  if not found then
    return jsonb_build_object('status', 'changed');
  end if;

  select array_agg(t.id order by t.seen_at desc, t.id desc) into v_ids
  from (
    select s.id, s.seen_at from public.hermes_object_sightings s
    where s.object_id = p_object_id
    order by s.seen_at desc, s.id desc
    limit 2
  ) t;

  if v_ids[1] is distinct from p_sighting_id then
    return jsonb_build_object('status', 'changed');
  end if;
  if v_ids[2] is null then
    return jsonb_build_object('status', 'only');
  end if;

  delete from public.hermes_object_sightings where id = p_sighting_id;
  return (
    select jsonb_build_object('status', 'undone', 'place', s.place, 'seenAt', s.seen_at, 'reportedBy', m.name)
    from public.hermes_object_sightings s
    left join public.household_members m on m.id = s.reported_by
    where s.id = v_ids[2]
  );
end;
$$;

create function public.hermes_object_other_name(
  p_household_id uuid,
  p_member_id uuid,
  p_object_id uuid,
  p_normalized_name text,
  p_remove boolean default false
) returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_object public.hermes_objects;
begin
  perform public.hermes_object_require_adult(p_household_id, p_member_id);
  if char_length(coalesce(p_normalized_name, '')) not between 1 and 160 then
    raise exception 'invalid_name' using errcode = '22023';
  end if;

  -- One name must not end up on two objects when two people add it at once.
  perform pg_advisory_xact_lock(hashtextextended('hermes_object_other_name:' || p_household_id::text, 0));

  select * into v_object from public.hermes_objects o
  where o.id = p_object_id
    and o.household_id = p_household_id
    and (o.owner_member_id is null or o.owner_member_id = p_member_id)
  for update;
  if not found then
    return 'missing';
  end if;

  if p_remove then
    if not p_normalized_name = any(v_object.other_names) then
      return 'missing';
    end if;
    update public.hermes_objects
    set other_names = array_remove(other_names, p_normalized_name)
    where id = p_object_id;
    return 'removed';
  end if;

  if p_normalized_name = v_object.normalized_name or p_normalized_name = any(v_object.other_names) then
    return 'exists';
  end if;
  -- Only objects the caller can see. Someone else's private name must not show up as taken.
  if exists (
    select 1 from public.hermes_objects o
    where o.household_id = p_household_id
      and (o.owner_member_id is null or o.owner_member_id = p_member_id)
      and (o.normalized_name = p_normalized_name or p_normalized_name = any(o.other_names))
  ) then
    return 'taken';
  end if;
  if cardinality(v_object.other_names) >= 5 then
    return 'full';
  end if;
  update public.hermes_objects
  set other_names = array_append(other_names, p_normalized_name)
  where id = p_object_id;
  return 'added';
end;
$$;

revoke execute on function public.hermes_object_history(uuid, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.hermes_object_undo(uuid, uuid, uuid, bigint) from public, anon, authenticated;
revoke execute on function public.hermes_object_other_name(uuid, uuid, uuid, text, boolean) from public, anon, authenticated;

do $grants$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.hermes_object_history(uuid, uuid, uuid) to service_role';
    execute 'grant execute on function public.hermes_object_undo(uuid, uuid, uuid, bigint) to service_role';
    execute 'grant execute on function public.hermes_object_other_name(uuid, uuid, uuid, text, boolean) to service_role';
  end if;
end
$grants$;
