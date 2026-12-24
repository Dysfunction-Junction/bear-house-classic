import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';

const sql = readFileSync(resolve(import.meta.dirname, '../supabase/migrations/20261224150000_hermes_objects.sql'), 'utf8');
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const SAM = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ALEX = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const KID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const OUTSIDER = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create table public.households (id uuid primary key);
    create table public.household_members (
      id uuid primary key,
      household_id uuid not null references public.households(id) on delete cascade,
      name text not null,
      role text not null
    );
  `);
  await db.exec(sql);
}, 60_000);

afterAll(async () => { await db?.close(); });

beforeEach(async () => {
  await db.exec(`
    reset role;
    delete from public.households;
    insert into public.households values ('${A}'), ('${B}');
    insert into public.household_members values
      ('${SAM}', '${A}', 'Sam', 'admin'), ('${ALEX}', '${A}', 'Alex', 'superadmin'),
      ('${KID}', '${A}', 'Kid', 'child'), ('${OUTSIDER}', '${B}', 'Out', 'admin');
  `);
});

type Row = { id: string; name: string; place: string; reportedBy: string | null };
async function rpc<T>(call: string): Promise<T> {
  await db.exec('set role service_role');
  try {
    return (await db.query<{ r: T }>(`select public.${call} as r`)).rows[0].r;
  } finally {
    await db.exec('reset role');
  }
}
const remember = (member: string, place: string, house = A, name = 'spare keys') =>
  rpc<{ name: string; previousPlace: string | null }>(`hermes_object_remember('${house}', '${member}', '${name}', '${name}', '${place}')`);
const list = (member = SAM, house = A) => rpc<Row[]>(`hermes_object_list('${house}', '${member}')`);
const count = async (table: string) =>
  (await db.query<{ n: number }>(`select count(*)::int as n from public.${table}`)).rows[0].n;

describe('Hermes objects migration', () => {
  it('returns the newest sighting and keeps the older one', async () => {
    expect((await remember(SAM, 'garage')).previousPlace).toBeNull();
    expect((await remember(ALEX, 'junk drawer')).previousPlace).toBe('garage');
    expect(await list()).toMatchObject([{ name: 'spare keys', place: 'junk drawer', reportedBy: 'Alex' }]);
    expect(await count('hermes_object_sightings')).toBe(2);
  });

  it('breaks a tie on time by the later insert', async () => {
    await remember(SAM, 'garage');
    await remember(SAM, 'desk');
    await db.exec(`update public.hermes_object_sightings set seen_at = '2026-12-01T00:00:00Z'`);
    expect((await list())[0].place).toBe('desk');
  });

  it('does not add a second sighting when a request is retried', async () => {
    await remember(SAM, 'garage');
    await remember(SAM, 'Garage');
    expect(await count('hermes_object_sightings')).toBe(1);
  });

  it('records the same place again once the retry window has passed', async () => {
    await remember(SAM, 'garage');
    await db.exec(`update public.hermes_object_sightings set seen_at = now() - interval '1 hour'`);
    await remember(SAM, 'garage');
    expect(await count('hermes_object_sightings')).toBe(2);
  });

  it('refuses children and members of another household, and writes nothing', async () => {
    await expect(remember(KID, 'garage')).rejects.toThrow(/not_authorized/);
    await expect(remember(OUTSIDER, 'garage')).rejects.toThrow(/not_authorized/);
    await expect(list(KID)).rejects.toThrow(/not_authorized/);
    await expect(list(OUTSIDER)).rejects.toThrow(/not_authorized/);
    expect(await count('hermes_objects')).toBe(0);
  });

  it('keeps households apart, including when forgetting by ID', async () => {
    await remember(SAM, 'garage');
    const [{ id }] = await list();
    expect(await list(OUTSIDER, B)).toEqual([]);
    expect(await rpc(`hermes_object_forget('${B}', '${OUTSIDER}', '${id}')`)).toBe(false);
    expect(await count('hermes_objects')).toBe(1);
  });

  it('forgets the object and every sighting', async () => {
    await remember(SAM, 'garage');
    await remember(SAM, 'desk');
    const [{ id }] = await list();
    await expect(rpc(`hermes_object_forget('${A}', '${KID}', '${id}')`)).rejects.toThrow(/not_authorized/);
    expect(await rpc(`hermes_object_forget('${A}', '${SAM}', '${id}')`)).toBe(true);
    expect(await count('hermes_objects')).toBe(0);
    expect(await count('hermes_object_sightings')).toBe(0);
  });

  it('keeps a shared sighting when its reporter leaves the household', async () => {
    await remember(ALEX, 'garage');
    await db.exec(`delete from public.household_members where id = '${ALEX}'`);
    expect(await list()).toMatchObject([{ place: 'garage', reportedBy: null }]);
  });

  it('gives signed-in browsers no access to the tables or functions', async () => {
    for (const statement of [
      'select * from public.hermes_objects',
      'select * from public.hermes_object_sightings',
      `select public.hermes_object_list('${A}', '${SAM}')`,
      `select public.hermes_object_remember('${A}', '${SAM}', 'x', 'x', 'y')`,
      `select public.hermes_object_forget('${A}', '${SAM}', '${A}')`,
    ]) {
      await db.exec('set role authenticated');
      await expect(db.query(statement)).rejects.toThrow(/permission denied/);
      await db.exec('reset role');
    }
  });
});
