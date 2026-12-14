-- Read-only calendar connections and daily routines.
-- Refresh tokens are service_role only: no select policy for signed-in users.
-- cadence lets a medication run every day. Weekly rows keep using weekday.

alter table public.hermes_schedules
  add column if not exists cadence text not null default 'weekly'
  check (cadence in ('weekly', 'daily'));

create table if not exists public.hermes_oauth_connections (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  owner_member_id uuid not null references public.household_members(id) on delete cascade,
  provider text not null check (provider in ('google_calendar', 'outlook_calendar')),
  refresh_token text not null,
  account_label text,
  status text not null default 'ok' check (status in ('ok', 'needs_reconnect')),
  updated_at timestamptz not null default now(),
  unique (household_id, owner_member_id, provider)
);

alter table public.hermes_oauth_connections enable row level security;
alter table public.hermes_oauth_connections force row level security;

revoke all on public.hermes_oauth_connections from anon, authenticated;
