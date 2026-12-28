import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';

const migration = readFileSync(
  resolve(import.meta.dirname, '../supabase/migrations/20261214120000_hermes_model_tier_opus.sql'),
  'utf8',
);

const prelude = `
  create table public.households (
    id uuid primary key default gen_random_uuid(),
    name text not null,
    hermes_model_tier text not null default 'haiku'
      check (hermes_model_tier in ('haiku', 'sonnet', 'gemini-flash', 'gemini-pro'))
  );
`;

describe('hermes_model_tier_opus migration', () => {
  it('allows opus and can be applied twice', async () => {
    const db = new PGlite();
    await db.exec(prelude);
    await db.exec(migration);
    await db.exec(migration);

    const inserted = await db.query<{ hermes_model_tier: string }>(
      `insert into public.households (name, hermes_model_tier)
       values ('TEST Household', 'opus')
       returning hermes_model_tier`,
    );
    expect(inserted.rows[0].hermes_model_tier).toBe('opus');

    await expect(
      db.query(
        `insert into public.households (name, hermes_model_tier) values ('TEST Bad', 'gpt')`,
      ),
    ).rejects.toThrow(/households_hermes_model_tier_check/);

    await db.close();
  }, 30_000);

  it('names the production constraint and the five allowed tiers', () => {
    expect(migration).toContain('households_hermes_model_tier_check');
    expect(migration).toContain("'haiku', 'sonnet', 'gemini-flash', 'gemini-pro', 'opus'");
  });
});
