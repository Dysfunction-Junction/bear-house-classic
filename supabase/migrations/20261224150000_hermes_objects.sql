-- Hermes object memory, phase 1: shared household objects, adults only.
-- A move adds a sighting and never overwrites one. The current location is the
-- newest sighting and is worked out on read. The chat server calls these
-- functions with service_role, which bypasses row-level security, so every
-- function checks the member itself.

create table public.hermes_objects (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 160),
  normalized_name text not null check (char_length(normalized_name) between 1 and 160),
  created_at timestamptz not null default now(),
  constraint hermes_objects_household_name_key unique (household_id, normalized_name)
);

create table public.hermes_object_sightings (
  id bigint generated always as identity primary key,
  object_id uuid not null references public.hermes_objects(id) on delete cascade,
  place text not null check (char_length(place) between 1 and 200),
  -- The sighting belongs to the household, so it outlives the member who reported it.
  reported_by uuid references public.household_members(id) on delete set null,
  seen_at timestamptz not null default clock_timestamp()
);

create index hermes_object_sightings_latest_idx
  on public.hermes_object_sightings (object_id, seen_at desc, id desc);

create index hermes_object_sightings_reporter_idx
  on public.hermes_object_sightings (reported_by);

alter table public.hermes_objects enable row level security;
alter table public.hermes_object_sightings enable row level security;
revoke all on public.hermes_objects from anon, authenticated;
revoke all on public.hermes_object_sightings from anon, authenticated;

create or replace function public.hermes_object_require_adult(
  p_household_id uuid,
  p_member_id uuid
) returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.household_members m
    where m.id = p_member_id
      and m.household_id = p_household_id
      and m.role in ('admin', 'superadmin')
  ) then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.hermes_object_remember(
  p_household_id uuid,
  p_member_id uuid,
  p_name text,
  p_normalized_name text,
  p_place text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_object public.hermes_objects;
  v_last public.hermes_object_sightings;
begin
  perform public.hermes_object_require_adult(p_household_id, p_member_id);

  -- The no-op update locks an existing row, so two reports of one object run in turn.
  insert into public.hermes_objects as o (household_id, name, normalized_name)
  values (p_household_id, p_name, p_normalized_name)
  on conflict (household_id, normalized_name) do update set name = o.name
  returning * into v_object;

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

  return jsonb_build_object('name', v_object.name, 'previousPlace', v_last.place);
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
        'reportedBy', m.name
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
  where id = p_object_id and household_id = p_household_id;
  return found;
end;
$$;

revoke execute on function public.hermes_object_require_adult(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.hermes_object_remember(uuid, uuid, text, text, text) from public, anon, authenticated;
revoke execute on function public.hermes_object_list(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.hermes_object_forget(uuid, uuid, uuid) from public, anon, authenticated;

do $grants$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.hermes_object_remember(uuid, uuid, text, text, text) to service_role';
    execute 'grant execute on function public.hermes_object_list(uuid, uuid) to service_role';
    execute 'grant execute on function public.hermes_object_forget(uuid, uuid, uuid) to service_role';
  end if;
end
$grants$;
