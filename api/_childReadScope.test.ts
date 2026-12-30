import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { ADULT_TASKS_KEY, CHILD_READABLE_KEYS, CHILD_WRITABLE_KEYS } from '../src/lib/childKeys';

const read = (file: string) => readFileSync(resolve(import.meta.dirname, '../supabase/migrations', file), 'utf8');
const MIGRATION = '20261230000000_child_read_scope.sql';

const HOUSE_A = '11111111-1111-4111-8111-111111111111';
const HOUSE_B = '22222222-2222-4222-8222-222222222222';
const SUPER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ADMIN = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const CHILD = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const PET = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const OUTSIDER = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
// One login: a child in house A, an admin in house B.
const BOTH = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const BOTH_IN_B = '99999999-9999-4999-8999-999999999999';

const CHILD_PRIVATE = `household_tasks:owner:${CHILD}`;
const ADMIN_PRIVATE = `household_tasks:owner:${ADMIN}`;
const ADULT_KEYS = [ADULT_TASKS_KEY, 'familyos_bills', 'familyos_budget', 'emotion_logs', 'familyos_custody_schedule', 'familyos_messages'];

const prelude = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  grant authenticated to current_user;
  grant service_role to current_user;
  create schema if not exists auth;
  create or replace function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
  $$;
  grant usage on schema auth to authenticated;
  create table public.households (id uuid primary key, name text not null);
  create table public.household_members (
    id uuid primary key,
    household_id uuid not null references public.households(id),
    auth_user_id uuid,
    role text not null check (role in ('superadmin', 'admin', 'child', 'pet'))
  );
  create table public.family_data (
    key text not null,
    value jsonb,
    household_id uuid not null references public.households(id),
    owner_member_id uuid references public.household_members(id),
    updated_at timestamptz not null default now(),
    primary key (key, household_id)
  );
  alter table public.family_data enable row level security;
`;

let db: PGlite;
let billsReadableBefore: boolean;

async function asUser<T>(userId: string, sql: string): Promise<T[]> {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${userId}', false);`);
  try {
    return (await db.query<T>(sql)).rows;
  } finally {
    await db.exec('reset role');
  }
}

async function keysFor(userId: string, household = HOUSE_A): Promise<string[]> {
  const rows = await asUser<{ key: string }>(userId, `select key from public.family_data where household_id = '${household}'`);
  return rows.map((row) => row.key).sort((a, b) => a.localeCompare(b));
}

const sorted = (keys: Iterable<string>) => [...keys].sort((a, b) => a.localeCompare(b));
const allSharedKeys = [...CHILD_READABLE_KEYS, ...ADULT_KEYS];

beforeAll(async () => {
  db = new PGlite();
  await db.exec(prelude);
  await db.exec(read('20261208140000_hermes_owner_family_data_rls.sql'));
  await db.exec(read('20260804000000_add_household_memory.sql'));
  await db.exec(read('20260806000000_add_household_activity.sql'));
  await db.exec(`
    grant select on all tables in schema public to authenticated, service_role;
    insert into public.households values ('${HOUSE_A}', 'A'), ('${HOUSE_B}', 'B');
    insert into public.household_members (id, household_id, auth_user_id, role) values
      ('${SUPER}', '${HOUSE_A}', '${SUPER}', 'superadmin'),
      ('${ADMIN}', '${HOUSE_A}', '${ADMIN}', 'admin'),
      ('${CHILD}', '${HOUSE_A}', '${CHILD}', 'child'),
      ('${PET}', '${HOUSE_A}', '${PET}', 'pet'),
      ('${BOTH}', '${HOUSE_A}', '${BOTH}', 'child'),
      ('${BOTH_IN_B}', '${HOUSE_B}', '${BOTH}', 'admin'),
      ('${OUTSIDER}', '${HOUSE_B}', '${OUTSIDER}', 'superadmin');
    insert into public.family_data (key, value, household_id, owner_member_id) values
      ${allSharedKeys.map((key) => `('${key}', '[]', '${HOUSE_A}', null)`).join(',')},
      ('${CHILD_PRIVATE}', '[]', '${HOUSE_A}', '${CHILD}'),
      ('${ADMIN_PRIVATE}', '[]', '${HOUSE_A}', '${ADMIN}'),
      ('familyos_bills', '[]', '${HOUSE_B}', null);
    insert into public.household_activity (household_id, actor_name, text) values ('${HOUSE_A}', 'Parent', 'marked "Rent" as paid');
    insert into public.household_memory (household_id, text) values ('${HOUSE_A}', 'a fact');
  `);
  billsReadableBefore = (await keysFor(CHILD)).includes('familyos_bills');
  await db.exec(read(MIGRATION));
}, 60_000);

afterAll(async () => { await db?.close(); });

describe('child read scope', () => {
  it('starts from a database where a child can read bills', () => {
    expect(billsReadableBefore).toBe(true);
  });

  it('gives a child the child lists and their own private rows, nothing else', async () => {
    expect(await keysFor(CHILD)).toEqual(sorted([...CHILD_READABLE_KEYS, CHILD_PRIVATE]));
  });

  it('gives a pet login the child lists only', async () => {
    expect(await keysFor(PET)).toEqual(sorted(CHILD_READABLE_KEYS));
  });

  it('leaves what an adult reads unchanged', async () => {
    expect(await keysFor(ADMIN)).toEqual(sorted([...allSharedKeys, ADMIN_PRIVATE]));
    expect(await keysFor(SUPER)).toEqual(sorted(allSharedKeys));
  });

  it('uses the role in the household that owns the row', async () => {
    expect(await keysFor(BOTH, HOUSE_A)).toEqual(sorted(CHILD_READABLE_KEYS));
    expect(await keysFor(BOTH, HOUSE_B)).toEqual(['familyos_bills']);
  });

  it('still shows nothing to another household', async () => {
    expect(await keysFor(OUTSIDER, HOUSE_A)).toEqual([]);
  });

  it.each(['household_activity', 'household_memory'])('shows %s to adults only', async (table) => {
    const count = `select count(*)::int as n from public.${table}`;
    expect(await asUser(ADMIN, count)).toEqual([{ n: 1 }]);
    expect(await asUser(CHILD, count)).toEqual([{ n: 0 }]);
    expect(await asUser(OUTSIDER, count)).toEqual([{ n: 0 }]);
  });

  it('does not limit the service role, which the api routes use', async () => {
    await db.exec('set role service_role');
    try {
      const { rows } = await db.query<{ n: number }>('select count(*)::int as n from public.family_data');
      expect(rows[0].n).toBe(allSharedKeys.length + 3);
    } finally {
      await db.exec('reset role');
    }
  });

  it('can run twice', async () => {
    await expect(db.exec(read(MIGRATION))).resolves.toBeDefined();
  });

  it('lists the same keys as the app', () => {
    const list = /key in \(([^)]*)\)/.exec(read(MIGRATION))![1];
    expect(sorted([...list.matchAll(/'([^']+)'/g)].map((m) => m[1]))).toEqual(sorted(CHILD_READABLE_KEYS));
  });

  it('lets a child read every list a child can save', () => {
    expect([...CHILD_WRITABLE_KEYS].filter((key) => !CHILD_READABLE_KEYS.has(key))).toEqual([]);
  });
});
