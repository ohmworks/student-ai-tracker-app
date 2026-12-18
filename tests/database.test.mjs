import { verifyPublication } from './publication-checks.mjs';
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';

test('migration and isolation suite on local PostgreSQL with simulated Supabase identity schema', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon nologin;
      create role authenticated nologin;
      create schema auth;
      create table auth.users(id uuid primary key);
      create table auth.sessions(id uuid primary key, user_id uuid references auth.users(id) on delete cascade, not_after timestamptz);
      create function auth.jwt() returns jsonb language sql stable as
      $$ select nullif(current_setting('request.jwt.claims',true),'')::jsonb $$;
      create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth, public to anon, authenticated;
      grant execute on function auth.uid() to anon, authenticated;
    `);
    await db.exec(await readFile(new URL('../supabase/migrations/202611160001_foundation.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('../supabase/migrations/202611160002_accounts.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('../supabase/migrations/202611160003_onboarding_foundation.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('../supabase/migrations/202611160004_onboarding_publication.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('../supabase/migrations/202611160005_publication_integrity.sql', import.meta.url), 'utf8'));
    const tables = await db.query("select relname,relrowsecurity from pg_class join pg_namespace n on n.oid=relnamespace where n.nspname='public' and relkind='r'");
    assert.equal(tables.rows.length, 12);
    assert.ok(tables.rows.every(row => row.relrowsecurity));
    await db.exec(await readFile(new URL('./database-isolation.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('./database-accounts.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('./database-onboarding.sql', import.meta.url), 'utf8'));
    await verifyPublication(db);
    assert.equal((await db.query('select count(*)::int as n from public.student_profiles')).rows[0].n, 0);
  } finally { await db.close(); }
});




