import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { isAdultReminder } from '../src/lib/childKeys';

const sql = readFileSync(resolve(import.meta.dirname, '../supabase/migrations/20261230120000_adult_tasks.sql'), 'utf8');

const TASKS = [
  { id: 'a', text: 'Feed the dog' },
  { id: 'b', text: 'Pay Electric', source: 'daily-brain' },
  { id: 'c', text: 'Email', source: 'daily-brain-gmail', completed: true },
  { id: 'd', text: 'For parents', source: 'hermes', visibility: 'parents' },
  { id: 'e', text: 'For everyone', source: 'hermes', visibility: 'household' },
  'not an object',
  { id: 'f', text: 'No source', source: null },
];
const OLD = '2020-01-01T00:00:00Z';

let db: PGlite;
const rows = async (house: string) => {
  const result = await db.query<{ key: string; value: any; changed: boolean }>(
    `select key, value, updated_at <> '${OLD}' as changed from public.family_data where household_id = $1 order by key`, [house]);
  return Object.fromEntries(result.rows.map((row) => [row.key, row]));
};

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create table public.family_data (
    key text not null, value jsonb, household_id text not null, owner_member_id uuid,
    updated_at timestamptz not null default now(), primary key (key, household_id));`);
  const add = (key: string, house: string, value: unknown) => db.query(
    `insert into public.family_data (key, household_id, value, updated_at) values ($1, $2, $3::jsonb, '${OLD}')`,
    [key, house, JSON.stringify(value)]);
  await add('household_tasks', 'mixed', TASKS);
  await add('familyos_bills', 'mixed', [{ id: 'x', source: 'daily-brain' }]);
  await add('household_tasks', 'plain', [TASKS[0]]);
  await add('household_tasks', 'partly', TASKS);
  await add('household_adult_tasks', 'partly', [{ id: 'b', text: 'Pay Electric', completed: true }]);
  await add('household_tasks', 'only', [TASKS[1]]);
  await add('household_tasks', 'odd', { not: 'a list' });
  await db.exec(sql);
}, 60_000);

afterAll(async () => { await db?.close(); });

it('moves exactly the chores that isAdultReminder names, in order', async () => {
  const { household_tasks: shared, household_adult_tasks: adult, familyos_bills: bills } = await rows('mixed');
  expect(adult.value).toEqual(TASKS.filter(isAdultReminder));
  expect(adult.value).toHaveLength(3);
  expect(shared.value).toEqual(TASKS.filter((task) => !isAdultReminder(task)));
  expect([shared.changed, adult.changed, bills.changed]).toEqual([true, true, false]);
});

it('keeps what the adults list already says', async () => {
  const { household_adult_tasks: adult } = await rows('partly');
  expect(adult.value.map((task: any) => [task.id, !!task.completed])).toEqual([['b', true], ['c', true], ['d', false]]);
});

it('leaves an empty list, not null, when every chore moved', async () => {
  expect((await rows('only')).household_tasks.value).toEqual([]);
});

it.each(['plain', 'odd'])('does not touch a household with nothing to move (%s)', async (house) => {
  const all = await rows(house);
  expect(Object.keys(all)).toEqual(['household_tasks']);
  expect(all.household_tasks.changed).toBe(false);
});

it('changes nothing when it runs again', async () => {
  const before = await rows('mixed');
  await db.exec(sql);
  expect(await rows('mixed')).toEqual(before);
});
