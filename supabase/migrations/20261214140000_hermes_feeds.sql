-- Calendar links, school-closure feeds, trash weekdays, and the weather-home point.
-- The weather point is the home you type in for alerts. It is not live phone location.
-- Authenticated admins may select. They cannot write. service_role is the writer.

create table if not exists public.hermes_feeds (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  owner_member_id uuid not null references public.household_members(id) on delete cascade,
  kind text not null check (kind in ('ics', 'closure', 'trash_ics')),
  label text not null,
  url text not null,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  constraint hermes_feeds_url_https check (url ~* '^https://')
);

create table if not exists public.hermes_schedules (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  owner_member_id uuid not null references public.household_members(id) on delete cascade,
  source_key text not null default 'trash' check (source_key in ('trash', 'medication', 'maintenance', 'payday')),
  title text not null,
  weekday smallint not null check (weekday between 0 and 6),
  interval_weeks integer not null default 1 check (interval_weeks between 1 and 12),
  anchor_date date not null,
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.hermes_places (
  household_id uuid primary key references public.households(id) on delete cascade,
  lat numeric(8, 5) not null check (lat between -90 and 90),
  lon numeric(8, 5) not null check (lon between -180 and 180),
  label text,
  updated_at timestamptz not null default now()
);

alter table public.hermes_feeds enable row level security;
alter table public.hermes_schedules enable row level security;
alter table public.hermes_places enable row level security;
alter table public.hermes_feeds force row level security;
alter table public.hermes_schedules force row level security;
alter table public.hermes_places force row level security;

drop policy if exists hermes_feeds_select on public.hermes_feeds;
create policy hermes_feeds_select on public.hermes_feeds
  for select to authenticated
  using (
    exists (
      select 1 from public.household_members me
      where me.auth_user_id = (select auth.uid())
        and me.household_id = hermes_feeds.household_id
        and me.role in ('admin', 'superadmin')
    )
  );

drop policy if exists hermes_schedules_select on public.hermes_schedules;
create policy hermes_schedules_select on public.hermes_schedules
  for select to authenticated
  using (
    exists (
      select 1 from public.household_members me
      where me.auth_user_id = (select auth.uid())
        and me.household_id = hermes_schedules.household_id
        and me.role in ('admin', 'superadmin')
    )
  );

drop policy if exists hermes_places_select on public.hermes_places;
create policy hermes_places_select on public.hermes_places
  for select to authenticated
  using (
    exists (
      select 1 from public.household_members me
      where me.auth_user_id = (select auth.uid())
        and me.household_id = hermes_places.household_id
        and me.role in ('admin', 'superadmin')
    )
  );

revoke all on public.hermes_feeds from anon, authenticated;
revoke all on public.hermes_schedules from anon, authenticated;
revoke all on public.hermes_places from anon, authenticated;
grant select on public.hermes_feeds to authenticated;
grant select on public.hermes_schedules to authenticated;
grant select on public.hermes_places to authenticated;
