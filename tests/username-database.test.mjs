import test from 'node:test';
import assert from 'node:assert/strict';
import { createDatabase, identity, migrate, other, owner } from './fixtures/schedule-db.mjs';

const register = (db, id, email, meta) => db.query(
  'insert into auth.users(id,email,raw_user_meta_data) values ($1,$2,$3::jsonb)', [id, email, meta && JSON.stringify(meta)]);

test('usernames are unique, resolve only on the server and cannot be edited by students', async () => {
  const db = await createDatabase();
  try {
    await db.exec('create role service_role nologin');
    await migrate(db, 12);
    await register(db, owner, 'first@example.test', { username: ' Avery.S ' });
    // Dashboard and Google accounts carry no username and still work.
    await register(db, other, 'second@other.test', null);
    const { rows } = await db.query('select id,username,display_name from public.student_profiles');
    assert.deepEqual(rows, [{ id: owner, username: 'avery.s', display_name: 'avery.s' }]);

    const spare = '16000000-0000-4000-8000-000000000003';
    await assert.rejects(() => register(db, spare, 'third@example.test', { username: 'AVERY.S' }), { code: '23505' });
    for (const username of ['ab', 'a@b.test', 'has space', '']) {
      await assert.rejects(() => register(db, spare, 'third@example.test', { username }), { code: '23514' });
    }
    assert.equal((await db.query('select count(*)::int as n from auth.users')).rows[0].n, 2);

    const find = name => db.query('select public.account_sign_in_email($1) as email', [name]);
    await db.exec('set role service_role');
    assert.equal((await find('Avery.S')).rows[0].email, 'first@example.test');
    assert.equal((await find('nobody')).rows[0].email, null);
    await db.exec('reset role; set role anon');
    await assert.rejects(() => find('avery.s'), { code: '42501' });
    await db.exec('reset role');
    await identity(db, owner);
    await assert.rejects(() => find('avery.s'), { code: '42501' });
    await assert.rejects(() => db.query("update public.student_profiles set username='taken'"), { code: '42501' });
    await db.exec('reset role');

    await db.query('delete from auth.users where id=$1', [owner]);
    await register(db, spare, 'third@example.test', { username: 'avery.s' });
  } finally { await db.close(); }
});
