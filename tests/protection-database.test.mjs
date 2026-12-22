import test from 'node:test';
import assert from 'node:assert/strict';
import { createDatabase, identity, migrate, owner } from './fixtures/schedule-db.mjs';

const person = n => '17000000-0000-4000-8000-' + String(n).padStart(12, '0');
const add = (db, n, email) => db.query('insert into auth.users(id,email) values ($1,$2)', [person(n), email]);
const rows = async (db, sql) => (await db.query(sql)).rows;

test('every table is closed to visitors even with Supabase default grants', async () => {
  const db = await createDatabase();
  try {
    // Hosted Supabase grants new public objects to these roles, so each migration has to take that back.
    await db.exec(`create role service_role nologin;
      alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
      alter default privileges in schema public grant all on functions to anon,authenticated,service_role;`);
    await migrate(db, 99);
    const inPublic = "relnamespace='public'::regnamespace and relkind in ('r','v')";
    assert.deepEqual(await rows(db, `select relname from pg_class where ${inPublic} and relkind='r' and not relrowsecurity`), []);
    assert.deepEqual(await rows(db, `select relname from pg_class where ${inPublic} and has_table_privilege('anon',oid,'select,insert,update,delete')`), []);
    assert.deepEqual(await rows(db, "select proname from pg_proc where pronamespace='public'::regnamespace and has_function_privilege('anon',oid,'execute')"), []);
    assert.deepEqual(await rows(db, `select proname from pg_proc where pronamespace='public'::regnamespace and has_function_privilege('authenticated',oid,'execute')
      and proname in ('account_attempt','account_email_taken','account_sign_in_email')`), []);
    assert.deepEqual(await rows(db, "select has_schema_privilege('anon','private','usage') as a, has_schema_privilege('authenticated','private','usage') as b"), [{ a: false, b: false }]);
    // Passwords stay in Supabase Auth, which stores only a hash.
    assert.deepEqual(await rows(db, "select table_name from information_schema.columns where table_schema in ('public','private') and column_name ilike '%password%'"), []);
  } finally { await db.close(); }
});

test('one mailbox holds one account, and repeated attempts are cut off', async () => {
  const db = await createDatabase();
  try {
    await db.exec('create role service_role nologin');
    await migrate(db, 12);
    // Two aliases registered before this rule keep working.
    await add(db, 1, 'old@example.test');
    await add(db, 2, 'old+two@example.test');
    await migrateLast(db);
    await db.query("update auth.users set raw_user_meta_data='{}' where id=$1", [person(2)]);

    await add(db, 3, 'Om.Singh@gmail.com');
    for (const alias of ['omsingh@gmail.com', 'om.singh+2@gmail.com', 'o.m.singh@googlemail.com', 'old+3@example.test']) {
      await assert.rejects(() => add(db, 4, alias), { code: '23505' }, alias);
    }
    // Dots matter outside Gmail, and the same name elsewhere is another mailbox.
    await add(db, 4, 'om.singh@outlook.test');
    await add(db, 5, 'omsingh@outlook.test');
    await assert.rejects(() => db.query("update auth.users set email='omsingh+x@outlook.test' where id=$1", [person(4)]), { code: '23505' });
    await db.query("update auth.users set email='moved@outlook.test' where id=$1", [person(4)]);
    await add(db, 6, 'om.singh@outlook.test');

    await db.exec('set role service_role');
    const taken = async email => (await db.query('select public.account_email_taken($1) as t', [email])).rows[0].t;
    assert.equal(await taken('OMSINGH+news@gmail.com'), true);
    assert.equal(await taken('someone@gmail.com'), false);
    const attempt = async (kind, key, done = false) =>
      (await db.query('select public.account_attempt($1,$2,$3) as ok', [kind, key.repeat(64), done])).rows[0].ok;
    for (let n = 0; n < 10; n++) assert.equal(await attempt('sign_in', 'a'), true);
    assert.equal(await attempt('sign_in', 'a'), false);
    assert.equal(await attempt('sign_in', 'b'), true);
    await attempt('sign_in', 'a', true);
    assert.equal(await attempt('sign_in', 'a'), true);
    for (let n = 0; n < 30; n++) assert.equal(await attempt('sign_up_network', 'a'), true);
    assert.equal(await attempt('sign_up_network', 'a'), false);
    await db.exec('reset role');
    await db.exec("update private.account_attempts set started_at=now()-interval '61 minutes'");
    await db.exec('set role service_role');
    assert.equal(await attempt('sign_up_network', 'a'), true);
    await assert.rejects(() => attempt('other', 'a'), { code: '22023' });
    await db.exec('reset role');
    await identity(db, owner);
    await assert.rejects(() => attempt('sign_in', 'c'), { code: '42501' });
  } finally { await db.close(); }
});

async function migrateLast(db) {
  const { readFile } = await import('node:fs/promises');
  await db.exec(await readFile(new URL('../supabase/migrations/202612220013_account_protection.sql', import.meta.url), 'utf8'));
}
