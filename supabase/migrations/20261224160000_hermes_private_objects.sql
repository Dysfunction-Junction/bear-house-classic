-- Hermes object memory: private objects for adults.
-- owner_member_id is null for a shared object. A private object is visible only
-- to its owner, and the filter is here so that no server code can skip it.

alter table public.hermes_objects
  add column owner_member_id uuid references public.household_members(id) on delete cascade;

-- The household is part of the private key because a member can move to another one.
-- A private name must never conflict with a name that someone else can see.
alter table public.hermes_objects drop constraint hermes_objects_household_name_key;
create unique index hermes_objects_shared_name_key
  on public.hermes_objects (household_id, normalized_name) where owner_member_id is null;
create unique index hermes_objects_private_name_key
  on public.hermes_objects (owner_member_id, household_id, normalized_name) where owner_member_id is not null;

-- Dropped, not replaced: a new parameter would leave a second overload behind.
-- The default keeps the server version that is live before the deploy working.
drop function public.hermes_object_remember(uuid, uuid, text, text, text);

create function public.hermes_object_remember(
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
  v_private boolean;
  v_object public.hermes_objects;
  v_last public.hermes_object_sightings;
begin
  perform public.hermes_object_require_adult(p_household_id, p_member_id);

  -- true: private. false: the user said it is the shared one.
  -- null: a later report of your own private object stays private, even without the word.
  v_private := coalesce(p_private, exists (
    select 1 from public.hermes_objects o
    where o.owner_member_id = p_member_id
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
begin
  perform public.hermes_object_require_adult(p_household_id, p_member_id);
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
      and (o.owner_member_id is null or o.owner_member_id = p_member_id)
  ), '[]'::jsonb);
end;
$$;

create or replace function public.hermes_object_forget(
  p_household_id uuid,
  p_member_id uuid,
  p_object_id uuid
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.hermes_object_require_adult(p_household_id, p_member_id);
  delete from public.hermes_objects
  where id = p_object_id
    and household_id = p_household_id
    and (owner_member_id is null or owner_member_id = p_member_id);
  return found;
end;
$$;

-- A dropped function loses its grants, and a new one is open to everyone by default.
revoke execute on function public.hermes_object_remember(uuid, uuid, text, text, text, boolean) from public, anon, authenticated;

do $grants$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.hermes_object_remember(uuid, uuid, text, text, text, boolean) to service_role';
  end if;
end
$grants$;
