import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';

const root = resolve(import.meta.dirname, '../..');
const phase1 = readFileSync(resolve(root, 'supabase/migrations/20261208120000_hermes_pickups_phase1.sql'), 'utf8');
const inbound = readFileSync(resolve(root, 'supabase/migrations/20261214130000_hermes_inbound.sql'), 'utf8');

const prelude = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  grant anon to current_user;
  grant authenticated to current_user;
  grant service_role to current_user;
  create schema if not exists auth;
  create or replace function auth.uid() returns uuid
  language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
  $$;
  create table public.households (
    id uuid primary key default gen_random_uuid(),
    name text not null,
    created_at timestamptz not null default now()
  );
  create table public.household_members (
    id uuid primary key default gen_random_uuid(),
    household_id uuid not null references public.households(id) on delete cascade,
    auth_user_id uuid,
    name text not null,
    email text,
    role text not null check (role in ('superadmin', 'admin', 'child', 'pet')),
    color text not null default 'slate',
    pin_hash text,
    created_at timestamptz not null default now()
  );
  create table public.family_data (
    key text not null,
    value jsonb,
    household_id uuid not null references public.households(id) on delete cascade,
    owner_member_id uuid references public.household_members(id) on delete set null,
    updated_at timestamptz not null default now(),
    primary key (key, household_id)
  );
`;

describe('hermes inbound migration', () => {
  it('turns on forced RLS and only grants select', () => {
    expect(inbound).toContain('enable row level security');
    expect(inbound).toContain('force row level security');
    expect(inbound).not.toMatch(/for insert/i);
    expect(inbound).not.toMatch(/for update/i);
    expect(inbound).not.toMatch(/for delete/i);
  });

  it('creates the inbox and pending tables with forced RLS', async () => {
    const db = new PGlite();
    await db.exec(prelude);
    await db.exec(phase1);
    await db.exec(inbound);
    const flags = await db.query<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `select relname, relrowsecurity, relforcerowsecurity
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and relname in ('hermes_inboxes', 'hermes_pending')
       order by relname`,
    );
    expect(flags.rows).toEqual([
      { relname: 'hermes_inboxes', relrowsecurity: true, relforcerowsecurity: true },
      { relname: 'hermes_pending', relrowsecurity: true, relforcerowsecurity: true },
    ]);
    await db.close();
  }, 30_000);
});
