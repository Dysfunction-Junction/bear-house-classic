import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';

const migration = (file: string) => readFileSync(resolve(import.meta.dirname, '../supabase/migrations', file), 'utf8');
const sharedSql = migration('20261224150000_hermes_objects.sql');
const privateSql = migration('20261224160000_hermes_private_objects.sql');
const childSql = migration('20261224170000_hermes_objects_children.sql');
const historySql = migration('20261224180000_hermes_object_history.sql');
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const SAM = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ALEX = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const KID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const PET = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const OUTSIDER = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

let db: PGlite;
let upgraded: Row[];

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
  await db.exec(sharedSql);
  // Rows saved before private objects existed must survive the change and stay shared.
  await db.exec(`
    insert into public.households values ('${A}');
    insert into public.household_members values ('${SAM}', '${A}', 'Sam', 'admin');
    select public.hermes_object_remember('${A}', '${SAM}', 'old keys', 'old keys', 'hook');
  `);
  await db.exec(privateSql);
  await db.exec(childSql);
  await db.exec(historySql);
  upgraded = await list();
}, 60_000);

afterAll(async () => { await db?.close(); });

beforeEach(async () => {
  await db.exec(`
    reset role;
    delete from public.households;
    insert into public.households values ('${A}'), ('${B}');
    insert into public.household_members values
      ('${SAM}', '${A}', 'Sam', 'admin'), ('${ALEX}', '${A}', 'Alex', 'superadmin'),
      ('${KID}', '${A}', 'Kid', 'child'), ('${PET}', '${A}', 'Rex', 'pet'), ('${OUTSIDER}', '${B}', 'Out', 'admin');
  `);
});

type Row = { sightingId: number; otherNames: string[]; reportedByMe: boolean; id: string; name: string; place: string; reportedBy: string | null; private: boolean };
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
const keep = (member: string, place: string, name = 'spare keys') =>
  rpc<{ private: boolean; sharedCopy: boolean; previousPlace: string | null }>(
    `hermes_object_remember('${A}', '${member}', '${name}', '${name}', '${place}', true)`);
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

  it('refuses pets and members of another household, and writes nothing', async () => {
    await expect(remember(PET, 'garage')).rejects.toThrow(/not_authorized/);
    await expect(remember(OUTSIDER, 'garage')).rejects.toThrow(/not_authorized/);
    await expect(list(PET)).rejects.toThrow(/not_authorized/);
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

  it('keeps objects saved before private objects existed', () => {
    expect(upgraded).toMatchObject([{ name: 'old keys', place: 'hook', private: false }]);
  });

  it('shows a private object only to its owner, whoever else uses the name', async () => {
    expect(await keep(SAM, 'safe')).toMatchObject({ private: true, sharedCopy: false });
    expect(await list(ALEX)).toEqual([]);
    expect(await remember(ALEX, 'hook')).toMatchObject({ previousPlace: null, private: false, sharedCopy: false });
    expect(await keep(ALEX, 'purse')).toMatchObject({ previousPlace: null, sharedCopy: true });
    expect((await list(SAM)).map((o) => o.place).sort()).toEqual(['hook', 'safe']);
    expect((await list(ALEX)).map((o) => o.place).sort()).toEqual(['hook', 'purse']);
  });

  it('keeps a private object private when a later report leaves out the word', async () => {
    await keep(SAM, 'safe');
    expect(await remember(SAM, 'desk')).toMatchObject({ previousPlace: 'safe', private: true });
    expect(await list(ALEX)).toEqual([]);
    expect(await count('hermes_objects')).toBe(1);
  });

  it('saves a shared one next to a private one only when told that it is shared', async () => {
    await keep(SAM, 'safe');
    const shared = await rpc(`hermes_object_remember('${A}', '${SAM}', 'spare keys', 'spare keys', 'hook', false)`);
    expect(shared).toMatchObject({ previousPlace: null, private: false });
    expect((await list(ALEX)).map((o) => o.place)).toEqual(['hook']);
  });

  it('keeps private saves working after the owner moves to another household', async () => {
    await keep(SAM, 'safe');
    await db.exec(`update public.household_members set household_id = '${B}' where id = '${SAM}'`);
    const saved = await rpc(`hermes_object_remember('${B}', '${SAM}', 'spare keys', 'spare keys', 'new desk', true)`);
    expect(saved).toMatchObject({ previousPlace: null, private: true });
    expect(await list(SAM, B)).toMatchObject([{ place: 'new desk', private: true }]);
    expect(await list(OUTSIDER, B)).toEqual([]);
  });

  it('refuses to let another adult forget a private object, even by ID', async () => {
    await keep(SAM, 'safe');
    const [{ id }] = await list(SAM);
    expect(await rpc(`hermes_object_forget('${A}', '${ALEX}', '${id}')`)).toBe(false);
    expect(await rpc(`hermes_object_forget('${A}', '${SAM}', '${id}')`)).toBe(true);
    expect(await count('hermes_object_sightings')).toBe(0);
  });

  it('lets a child save and find shared objects only', async () => {
    await keep(SAM, 'safe');
    expect(await remember(KID, 'hook')).toEqual({ name: 'spare keys', previousPlace: null, private: false, sharedCopy: false });
    expect(await list(KID)).toMatchObject([{ place: 'hook', reportedBy: 'Kid', private: false }]);
    await expect(keep(KID, 'bin')).rejects.toThrow(/not_authorized/);
    const [{ id }] = await list(KID);
    await expect(rpc(`hermes_object_forget('${A}', '${KID}', '${id}')`)).rejects.toThrow(/not_authorized/);
    expect(await count('hermes_objects')).toBe(2);
  });

  it('ignores private objects left over from when a child account was an adult', async () => {
    await keep(ALEX, 'purse');
    await db.exec(`update public.household_members set role = 'child' where id = '${ALEX}'`);
    expect(await list(ALEX)).toEqual([]);
    expect(await remember(ALEX, 'hook')).toMatchObject({ previousPlace: null, private: false });
  });

  it('deletes private objects when their owner leaves', async () => {
    await keep(ALEX, 'purse');
    await db.exec(`delete from public.household_members where id = '${ALEX}'`);
    expect(await count('hermes_objects')).toBe(0);
  });

  const undo = (member: string, o: Row, house = A) => rpc<{ status: string; place?: string }>(`hermes_object_undo('${house}', '${member}', '${o.id}', ${o.sightingId})`);
  const history = (member: string, id: string, house = A) => rpc<{ place: string }[]>(`hermes_object_history('${house}', '${member}', '${id}')`);
  const alsoCall = (member: string, id: string, name: string, remove = false, house = A) =>
    rpc<string>(`hermes_object_other_name('${house}', '${member}', '${id}', '${name}', ${remove})`);

  it('undoes only the report the caller was looking at, and never the last one', async () => {
    await remember(SAM, 'garage');
    await remember(ALEX, 'desk');
    const [seen] = await list();
    expect(seen).toMatchObject({ reportedByMe: false, otherNames: [] });
    expect(await undo(SAM, seen)).toMatchObject({ status: 'undone', place: 'garage', reportedBy: 'Sam' });
    expect(await undo(SAM, seen)).toEqual({ status: 'changed' });
    const [last] = await list();
    expect(last).toMatchObject({ place: 'garage', reportedByMe: true });
    expect(await undo(SAM, last)).toEqual({ status: 'only' });
    expect(await count('hermes_object_sightings')).toBe(1);
  });

  it('shows the last ten places, newest first', async () => {
    for (let i = 1; i <= 12; i++) await remember(SAM, `shelf ${i}`);
    const past = await history(SAM, (await list())[0].id);
    expect(past).toHaveLength(10);
    expect([past[0].place, past[9].place]).toEqual(['shelf 12', 'shelf 3']);
  });

  it('keeps a private object out of history, undo and naming for everyone else', async () => {
    await keep(SAM, 'safe');
    await keep(SAM, 'desk');
    const [mine] = await list(SAM);
    for (const [member, house] of [[ALEX, A], [OUTSIDER, B]] as const) {
      expect(await history(member, mine.id, house)).toEqual([]);
      expect(await undo(member, mine, house)).toEqual({ status: 'changed' });
      expect(await alsoCall(member, mine.id, 'fob', false, house)).toBe('missing');
    }
    await expect(history(KID, mine.id)).rejects.toThrow(/not_authorized/);
    await expect(undo(KID, mine)).rejects.toThrow(/not_authorized/);
    await expect(alsoCall(KID, mine.id, 'fob')).rejects.toThrow(/not_authorized/);
    expect(await count('hermes_object_sightings')).toBe(2);
  });

  it('adds up to five second names, each on one object only', async () => {
    await remember(SAM, 'hook');
    await remember(SAM, 'shelf', A, 'remote');
    const [remote, keys] = await list();
    expect(await alsoCall(SAM, keys.id, 'fob')).toBe('added');
    expect(await alsoCall(SAM, keys.id, 'fob')).toBe('exists');
    expect(await alsoCall(SAM, remote.id, 'fob')).toBe('taken');
    expect(await alsoCall(SAM, remote.id, 'spare keys')).toBe('taken');
    for (const n of ['a', 'b', 'c', 'd']) expect(await alsoCall(SAM, keys.id, n)).toBe('added');
    expect(await alsoCall(SAM, keys.id, 'e')).toBe('full');
    expect(await alsoCall(SAM, keys.id, 'a', true)).toBe('removed');
    expect(await alsoCall(SAM, keys.id, 'a', true)).toBe('missing');
    expect((await list(KID)).find((o) => o.id === keys.id)?.otherNames).toEqual(['fob', 'b', 'c', 'd']);
  });

  it('does not reveal that a name is taken by a private object', async () => {
    await keep(SAM, 'safe', 'ring');
    await remember(ALEX, 'hook');
    const [keys] = await list(ALEX);
    expect(await alsoCall(ALEX, keys.id, 'ring')).toBe('added');
    expect(await alsoCall(SAM, keys.id, 'ring')).toBe('exists');
  });

  it('leaves one save function, so the server version before the deploy still works', async () => {
    const { rows } = await db.query<{ n: number }>(`select count(*)::int as n from pg_proc where proname = 'hermes_object_remember'`);
    expect(rows[0].n).toBe(1);
  });

  it('gives signed-in browsers no access to the tables or functions', async () => {
    for (const statement of [
      'select * from public.hermes_objects',
      'select * from public.hermes_object_sightings',
      `select public.hermes_object_list('${A}', '${SAM}')`,
      `select public.hermes_object_remember('${A}', '${SAM}', 'x', 'x', 'y')`,
      `select public.hermes_object_remember('${A}', '${SAM}', 'x', 'x', 'y', true)`,
      `select public.hermes_object_forget('${A}', '${SAM}', '${A}')`,
      `select public.hermes_object_member_role('${A}', '${SAM}')`,
      `select public.hermes_object_history('${A}', '${SAM}', '${A}')`,
      `select public.hermes_object_undo('${A}', '${SAM}', '${A}', 1)`,
      `select public.hermes_object_other_name('${A}', '${SAM}', '${A}', 'x')`,
    ]) {
      await db.exec('set role authenticated');
      await expect(db.query(statement)).rejects.toThrow(/permission denied/);
      await db.exec('reset role');
    }
  });
});
