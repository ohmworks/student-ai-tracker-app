import { onboardingFixtures } from './fixtures/onboarding.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { setTimeout } from 'node:timers/promises';

const owner = '10000000-0000-4000-8000-000000000001';
const other = '10000000-0000-4000-8000-000000000002';
const key = '80000000-0000-4000-8000-000000000001';
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');

test('account HTTP authorization and request validation with a local Auth stub', { timeout: 30000 }, async () => {
  let live = true;
  let writes = 0;
  let savedDraft = null;
  const admin = [];
  let proofOwner = other;
  const now = new Date().toISOString();
  const supabase = createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    const path = new URL(req.url, 'http://localhost').pathname;
    const student = { id: owner, email: 'student@example.test', email_confirmed_at: now };
    if (path === '/auth/v1/user') return res.end(JSON.stringify(student));
    if (path === '/rest/v1/rpc/account_session_live') return res.end(JSON.stringify(live));
    if (path === '/rest/v1/onboarding_drafts') return res.end(JSON.stringify(savedDraft ? [savedDraft] : []));
    if (path === '/rest/v1/rpc/onboarding_save') {
      let input=''; req.on('data',chunk=>{input+=chunk;}); req.on('end',()=>{
        const {body}=JSON.parse(input);
        if(body.expected_version!==(savedDraft?.version??0)) return res.end('{"status":409}');
        savedDraft={id:body.id,semester_id:body.semester_id,step:body.step,payload:body.payload,version:body.expected_version+1,status:'draft',updated_at:now};
        res.end(JSON.stringify({status:200,data:savedDraft}));
      }); return;
    }
    if (path === '/rest/v1/rpc/account_rate') return res.end('true');
    if (path === '/rest/v1/rpc/account_write') { writes++; return res.end('{"status":404}'); }
    if (path === '/auth/v1/verify') {
      return res.end(JSON.stringify({ access_token: 'stub-verified', refresh_token: 'stub-confirmed',
        expires_in: 300, user: { ...student, id: proofOwner } }));
    }
    if (path === '/auth/v1/logout') { res.statusCode = 204; return res.end(); }
    if (path.startsWith('/auth/v1/admin/')) {
      admin.push([req.method, path]);
      if (req.method === 'GET') return res.end(JSON.stringify(student));
      live = false;
      return res.end('{}');
    }
    res.statusCode = 500;
    res.end('{}');
  });
  await new Promise(resolve => supabase.listen(0, '127.0.0.1', resolve));
  const port = 3418;
  const origin = 'http://localhost:' + port;
  const env = { ...process.env, APP_URL: origin, NEXT_TELEMETRY_DISABLED: '1', SUPABASE_ACCOUNT_ADMIN_KEY: 'unused-local-stub', TRACKER_ACCOUNT_DELETION_ENABLED: 'true', TRACKER_OPEN_AUTH: 'true',
    NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:' + supabase.address().port, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'local-stub' };
  const child = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--port', String(port)], { env, stdio: 'ignore', windowsHide: true });
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const access = [encode({ alg: 'HS256' }), encode({ sub: owner, exp: expires }), 'stub'].join('.');
  const cookie = 'sb-127-auth-token=base64-' + encode({ access_token: access, refresh_token: 'stub-refresh', expires_at: expires });
  const mutate = (path, method, body, requestOrigin = origin, requestCookie = cookie) => fetch(origin + '/api/v1/' + path, {
    method, headers: { Origin: requestOrigin, Cookie: requestCookie, 'Content-Type': 'application/json', 'Idempotency-Key': key },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

  try {
    let ready = false;
    for (let attempt = 0; attempt < 60; attempt++) {
      try { ready = (await fetch(origin, { signal: AbortSignal.timeout(1000) })).ok; } catch { /* Startup may still be in progress. */ }
      if (ready) break;
      if (child.exitCode !== null) break;
      await setTimeout(250);
    }
    assert.ok(ready);
    const blocked = await fetch(origin + '/app/settings?tab=semesters', { redirect: 'manual' });
    assert.equal(blocked.status, 307);
    assert.equal(new URL(blocked.headers.get('location'), origin).searchParams.get('next'), '/app/settings?tab=semesters');
    for (const path of ['profile', 'semesters', 'account/export', 'onboarding']) {
      const response = await fetch(origin + '/api/v1/' + path);
      assert.equal(response.status, 401);
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
    }
    assert.equal((await mutate('profile', 'PATCH', { college: 'College' }, 'https://example.test')).status, 403);
    assert.equal((await mutate('profile', 'PATCH', { id: other, college: 'College' })).status, 422);
    assert.equal((await mutate('profile', 'PATCH', '{')).status, 400);
    assert.equal((await mutate('profile', 'PATCH', ' '.repeat(65537))).status, 413);
    assert.equal((await mutate('account/deletion', 'DELETE', { user_id: other, confirmation: 'DELETE', code: '123456' })).status, 422);
    assert.equal((await mutate('account/deletion', 'DELETE', { confirmation: 'DELETE', code: '123456' })).status, 403);
    assert.equal((await mutate('onboarding', 'PUT', { owner_id: other })).status, 422);
    assert.equal((await mutate('onboarding', 'PUT', {}, 'https://example.test')).status, 403);
    assert.equal(writes, 0);
    assert.equal(admin.length, 0);
    assert.equal((await mutate('semesters/active', 'PUT', { semester_id: other })).status, 404);
    assert.equal(writes, 1);
    const draftBody={id:'50000000-0000-4000-8000-000000000001',semester_id:null,step:6,payload:onboardingFixtures().midsemester,expected_version:0};
    const draftSaved=await mutate('onboarding','PUT',draftBody);
    assert.equal(draftSaved.status,200);
    assert.equal((await draftSaved.json()).data.version,1);
    const resumed=await fetch(origin+'/api/v1/onboarding',{headers:{Cookie:cookie}});
    assert.equal(resumed.status,200);
    assert.deepEqual((await resumed.json()).data.payload,draftBody.payload);
    assert.equal((await mutate('onboarding','PUT',draftBody)).status,409);
    live = false;
    assert.equal((await fetch(origin + '/api/v1/account/export', { headers: { Cookie: cookie } })).status, 401);
    assert.equal((await mutate('profile', 'PATCH', { college: 'College' })).status, 401);
    assert.equal(writes, 1);
    assert.equal((await fetch(origin + '/api/v1/onboarding', { headers: { Cookie: cookie } })).status, 401);
    live = true;
    const challenge = cookie + '; tracker-erasure=' + owner;
    const deletionBody = { confirmation: 'DELETE', code: '123456' };
    assert.equal((await mutate('account/deletion', 'DELETE', deletionBody, origin, challenge)).status, 403);
    assert.equal(admin.length, 0);
    proofOwner = owner;
    const deleted = await mutate('account/deletion', 'DELETE', deletionBody, origin, challenge);
    assert.equal(deleted.status, 200);
    assert.equal((await deleted.json()).data.deleted, true);
    assert.deepEqual(admin, [
      ['GET', '/auth/v1/admin/users/' + owner],
      ['DELETE', '/auth/v1/admin/users/' + owner],
    ]);
    assert.equal((await mutate('account/deletion', 'DELETE', deletionBody, origin, challenge)).status, 401);
    assert.equal(admin.length, 2);
  } finally {
    child.kill();
    await new Promise(resolve => supabase.close(resolve));
  }
});

test('production homepage and unconfigured protected API fail closed', { timeout: 30000 }, async () => {
  const port = 3417;
  const env = { ...process.env, APP_URL: '', TRACKER_OPEN_AUTH: 'true', NEXT_PUBLIC_SUPABASE_URL: '', NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: '', NEXT_TELEMETRY_DISABLED: '1' };
  const child = spawn(process.execPath, ['node_modules/next/dist/bin/next','start','--port',String(port)], { env, stdio: 'ignore', windowsHide: true });
  try {
    let response;
    for(let attempt=0;attempt<60;attempt++) {
      if(child.exitCode !== null) throw new Error('Server exited before readiness');
      try { response=await fetch(`http://localhost:${port}`,{signal:AbortSignal.timeout(1000)}); break; } catch { await setTimeout(250); }
    }
    assert.ok(response, 'Server became ready');
    assert.equal(response.status,200);
    // The cover page renders without any configuration and leads to the sign-in form.
    const cover=await response.text();
    assert.match(cover,/<a[^>]*href="\/auth\/login"[^>]*>/);
    const login=await fetch(`http://localhost:${port}/auth/login`);
    assert.equal(login.status,200);
    const html=await login.text();
    assert.match(html,/<h1[^>]*>Sign in<\/h1>/);
    assert.match(html,/Create an account/);
    const api=await fetch(`http://localhost:${port}/api/v1/profile`);
    assert.equal(api.status,503);
    assert.equal(api.headers.get('cache-control'),'private, no-store');
    const body=await api.json();
    assert.equal(body.error.code,'EXTERNAL_SERVICE_UNAVAILABLE');
    assert.equal(body.error.details,null);
    assert.ok(body.meta.requestId);
    const callback = await fetch(`http://localhost:${port}/auth/callback?error=access_denied&next=https://example.com`, { redirect: 'manual' });
    assert.equal(callback.status, 303);
    assert.equal(callback.headers.get('location'), '/auth/login?notice=callback');
    assert.equal(callback.headers.get('cache-control'), 'private, no-store');
    const reset = await fetch(`http://localhost:${port}/auth/reset`);
    assert.match(await reset.text(), /This link is invalid or has expired/);
  } finally { child.kill(); }
});


