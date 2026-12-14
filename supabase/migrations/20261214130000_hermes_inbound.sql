-- Forwarding inbox and the queue the nightly pass reads.
-- Raw email is never stored. extract_hint is a server-built classifier result.
-- Authenticated role can select. It cannot insert, update, or delete.
-- service_role bypasses RLS and is the only writer.

alter table public.hermes_observations
  add column if not exists extract_hint jsonb;

create or replace function public.hermes_purge_raw(p_observation_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.hermes_observations
  set body = null,
      title = null,
      extract_hint = null,
      raw_purged_at = coalesce(raw_purged_at, now())
  where id = p_observation_id;
end;
$$;

create table if not exists public.hermes_inboxes (
  household_id uuid primary key references public.households(id) on delete cascade,
  owner_member_id uuid not null references public.household_members(id) on delete cascade,
  local_part text not null,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  constraint hermes_inboxes_local_part_key unique (local_part),
  constraint hermes_inboxes_local_part_shape check (local_part ~ '^[a-z0-9][a-z0-9._-]{7,63}$')
);

create table if not exists public.hermes_pending (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  owner_member_id uuid not null references public.household_members(id) on delete cascade,
  source_key text not null,
  external_id text not null,
  title text,
  body text,
  link text,
  visibility text not null default 'owner' check (visibility in ('owner', 'household', 'parents')),
  extract_hint jsonb,
  observed_at timestamptz not null default now(),
  consumed_at timestamptz,
  unique (household_id, source_key, external_id)
);

create index if not exists hermes_pending_unconsumed_idx
  on public.hermes_pending (household_id, source_key, observed_at)
  where consumed_at is null;

alter table public.hermes_inboxes enable row level security;
alter table public.hermes_pending enable row level security;
alter table public.hermes_inboxes force row level security;
alter table public.hermes_pending force row level security;

drop policy if exists hermes_inboxes_select on public.hermes_inboxes;
create policy hermes_inboxes_select on public.hermes_inboxes
  for select to authenticated
  using (
    exists (
      select 1 from public.household_members me
      where me.auth_user_id = (select auth.uid())
        and me.household_id = hermes_inboxes.household_id
        and me.role in ('admin', 'superadmin')
    )
  );

drop policy if exists hermes_pending_select on public.hermes_pending;
create policy hermes_pending_select on public.hermes_pending
  for select to authenticated
  using (public.hermes_can_see(household_id, owner_member_id, visibility));

revoke all on public.hermes_inboxes from anon, authenticated;
revoke all on public.hermes_pending from anon, authenticated;
grant select on public.hermes_inboxes to authenticated;
grant select on public.hermes_pending to authenticated;
